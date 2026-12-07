import express from 'express';
import crypto from 'crypto';
import mongoose from 'mongoose';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import { authenticate } from '../middleware/auth.js';
import { sendOrderConfirmationEmail } from '../services/emailService.js';
import Cart from '../models/Cart.js';
import { voidOrderHolds } from '../utils/inventory.js';

const router = express.Router();

// PayU posts its callbacks as urlencoded form data
router.use(express.urlencoded({ extended: true }));

const PAYU_CONFIG = {
  merchantKey: process.env.PAYU_MERCHANT_KEY,
  merchantSalt: process.env.PAYU_MERCHANT_SALT,
  baseUrl: process.env.NODE_ENV === 'production'
    ? 'https://secure.payu.in/_payment'
    : 'https://test.payu.in/_payment'
};

const frontend = () => process.env.FRONTEND_URL || 'http://localhost:5173';
const failureRedirect = (res, params) =>
  res.redirect(`${frontend()}/payment/failure?${new URLSearchParams(params).toString()}`);
const successRedirect = (res, orderId) =>
  res.redirect(`${frontend()}/payment/success?orderId=${orderId}&status=success`);

/** Request hash sent to PayU (SHA512) */
const generatePayUHash = (data, salt) => {
  const { key, txnid, amount, productinfo, firstname, email, udf1 = '', udf2 = '', udf3 = '', udf4 = '', udf5 = '' } = data;
  const hashString = `${key}|${txnid}|${amount}|${productinfo}|${firstname}|${email}|${udf1}|${udf2}|${udf3}|${udf4}|${udf5}||||||${salt}`;
  return crypto.createHash('sha512').update(hashString).digest('hex');
};

/** Verify the reverse hash PayU sends back (constant-time compare) */
const verifyPayUHash = (data, salt) => {
  const head = data.additionalCharges
    ? `${data.additionalCharges}|${salt}|${data.status}`
    : `${salt}|${data.status}`;

  const tail = [
    data.udf10, data.udf9, data.udf8, data.udf7, data.udf6,
    data.udf5, data.udf4, data.udf3, data.udf2, data.udf1,
    data.email, data.firstname, data.productinfo, data.amount, data.txnid, data.key
  ].map(v => v || '').join('|');

  const expected = crypto.createHash('sha512').update(`${head}|${tail}`).digest('hex');
  const received = String(data.hash || '');
  if (expected.length !== received.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received));
};

const paidAmountPaise = (resp) => Math.round(Number(resp.amount || 0) * 100);

const pushAttempt = (order, resp, status) => {
  order.payment.attempts.push({
    txnid: resp.txnid,
    mihpayid: resp.mihpayid,
    amountPaise: paidAmountPaise(resp),
    status,
    rawResponse: resp
  });
};


/** After a successful payment, take the bought lines (and the used promo code) out of the customer's cart. */
const clearPurchasedFromCart = async (order) => {
  const cart = await Cart.findOne({ userId: order.userId });
  if (!cart) return;
  const bought = order.items.map((i) => `${i.productId}|${i.variantId || ''}|${(i.personalization?.lines || []).join('\u0001')}`);
  cart.items = cart.items.filter((c) => c.savedForLater || !bought.includes(`${c.productId}|${c.variantId || ''}|${(c.personalization?.lines || []).join('\u0001')}`));
  if (order.discountCode && cart.discountCode === order.discountCode) cart.discountCode = undefined;
  await cart.save();
};

// --- POST /api/payments/:orderId/initiate ---
router.post('/:orderId/initiate', authenticate, async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ error: 'Invalid order ID format' });
    }
    if (!PAYU_CONFIG.merchantKey || !PAYU_CONFIG.merchantSalt) {
      return res.status(500).json({ error: 'Payment gateway not configured' });
    }

    const order = await Order.findOne({ _id: orderId, userId: req.user._id }).lean();
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (order.payment?.status === 'paid') return res.status(400).json({ error: 'Order is already paid' });
    if (order.status === 'cancelled') return res.status(400).json({ error: 'Cannot pay for a cancelled order' });
    if (order.status !== 'pending') return res.status(400).json({ error: `Cannot initiate payment in '${order.status}' state` });

    const txnid = `TXN_${order._id}_${Date.now()}`;
    await Order.updateOne({ _id: order._id }, { $set: { 'payment.payuTransactionId': txnid } });

    const payuData = {
      key: PAYU_CONFIG.merchantKey,
      txnid,
      amount: (order.amount / 100).toFixed(2),
      productinfo: `Order ${order.orderNumber}`,
      firstname: order.shippingAddress.name.split(' ')[0],
      email: req.user.email,
      phone: order.shippingAddress.phone,
      surl: `${process.env.BACKEND_URL}/api/payments/success`,
      furl: `${process.env.BACKEND_URL}/api/payments/failure`,
      udf1: order._id.toString(),
      udf2: order.orderNumber,
      udf3: order.userId.toString(),
      udf4: '',
      udf5: ''
    };

    res.json({
      success: true,
      paymentData: { ...payuData, hash: generatePayUHash(payuData, PAYU_CONFIG.merchantSalt), payuUrl: PAYU_CONFIG.baseUrl }
    });
  } catch (error) {
    console.error('PayU payment initiation error:', error);
    res.status(500).json({ error: 'Failed to initiate payment' });
  }
});

// --- POST /api/payments/success --- (PayU browser redirect + callback)
router.post('/success', async (req, res) => {
  try {
    const resp = req.body;
    const orderId = resp.udf1;

    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      return failureRedirect(res, { error_Message: 'Order ID missing' });
    }

    const order = await Order.findById(orderId);
    if (!order) return failureRedirect(res, { error_Message: 'Order not found' });

    // Idempotent: PayU may call this more than once
    if (order.payment.status === 'paid') return successRedirect(res, orderId);

    // 1. Signature must be valid
    if (!verifyPayUHash(resp, PAYU_CONFIG.merchantSalt)) {
      order.payment.status = 'verification_failed';
      pushAttempt(order, resp, 'failed');
      await order.save();
      return failureRedirect(res, { orderId, error_Message: 'Payment verification failed' });
    }

    // 2. Amount paid must match the order total (guards against tampered/mismatched payments)
    if (paidAmountPaise(resp) !== order.amount) {
      order.payment.status = 'verification_failed';
      pushAttempt(order, resp, 'failed');
      await order.save();
      console.error(`Payment amount mismatch for ${order.orderNumber}: paid ${paidAmountPaise(resp)}, expected ${order.amount}`);
      return failureRedirect(res, { orderId, error_Message: 'Payment amount mismatch' });
    }

    pushAttempt(order, resp, resp.status === 'success' ? 'success' : 'failed');

    // 3. Money was taken but the order was already cancelled/expired -> keep the payment, queue a refund
    if (resp.status === 'success' && order.status === 'cancelled') {
      order.payment.status = 'paid';
      order.payment.paidAt = new Date();
      order.payment.payuTransactionId = resp.txnid;
      order.payment.payuPaymentId = resp.mihpayid;
      order.refundRequested = true;
      order.refundRequestedAt = new Date();
      order.refundReason = 'Payment received after order was cancelled/expired';
      order.refundStatus = 'requested';
      await order.save();
      return failureRedirect(res, { orderId, error_Message: 'Your order had expired. The amount will be refunded.' });
    }

    // 4. Normal success
    if (resp.status === 'success') {
      order.payment.status = 'paid';
      order.payment.paidAt = new Date();
      order.payment.payuTransactionId = resp.txnid;
      order.payment.payuPaymentId = resp.mihpayid;
      order.status = 'confirmed';
      await order.save();

      // Housekeeping that must never fail the payment (awaited so results are in place when the customer lands on the success page)
      try {
        await clearPurchasedFromCart(order);
        await Product.bulkWrite(order.items.map(i => ({
          updateOne: { filter: { _id: i.productId }, update: { $inc: { soldCount: i.qty } } }   // bestseller counter
        })));
      } catch (err) {
        console.error('Post-payment housekeeping failed (non-critical):', err);
      }

      User.findById(order.userId)
        .then(user => { if (user) return sendOrderConfirmationEmail(order, user); })
        .catch(err => console.error('Email failed (non-critical):', err));

      return successRedirect(res, orderId);
    }

    // 5. Gateway reported failure
    order.payment.status = 'failed';
    order.status = 'cancelled';
    order.cancelledBy = 'system';
    order.cancellationReason = 'Payment failed during checkout';
    order.cancelledAt = new Date();
    await voidOrderHolds(order);
    await order.save();
    return failureRedirect(res, { orderId, error_Message: 'Payment failed' });

  } catch (error) {
    console.error('PayU success callback error:', error);
    return failureRedirect(res, { error_Message: 'Error processing payment' });
  }
});

// --- POST /api/payments/failure ---
router.post('/failure', async (req, res) => {
  try {
    const resp = req.body;
    const orderId = resp.udf1;

    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      return failureRedirect(res, { error_Message: 'Order ID missing' });
    }

    const order = await Order.findById(orderId);
    if (!order) return failureRedirect(res, { error_Message: 'Order not found' });

    if (order.payment.status === 'paid') return successRedirect(res, orderId);

    if (!verifyPayUHash(resp, PAYU_CONFIG.merchantSalt)) {
      order.payment.status = 'verification_failed';
      pushAttempt(order, resp, 'failed');
      await order.save();
      return failureRedirect(res, { orderId, error_Message: 'Payment verification failed' });
    }

    pushAttempt(order, resp, 'failed');

    // Already cancelled/expired: just record the attempt
    if (order.status !== 'cancelled') {
      order.payment.status = 'failed';
      order.status = 'cancelled';
      order.cancelledBy = 'system';
      order.cancellationReason = resp.error_Message || 'Payment failed';
      order.cancelledAt = new Date();
      await voidOrderHolds(order);
    }
    await order.save();

    return failureRedirect(res, { orderId, error_Message: resp.error_Message || resp.field9 || 'Payment failed' });
  } catch (error) {
    console.error('PayU failure callback error:', error);
    return failureRedirect(res, { error_Message: 'Error processing payment failure' });
  }
});

// --- GET /api/payments/:orderId/status ---
router.get('/:orderId/status', authenticate, async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ error: 'Invalid order ID format' });
    }

    const order = await Order.findOne({ _id: orderId, userId: req.user._id }).select('payment status').lean();
    if (!order) return res.status(404).json({ error: 'Order not found' });

    res.json({
      success: true,
      payment: {
        status: order.payment.status,
        method: order.payment.method,
        paidAt: order.payment.paidAt,
        transactionId: order.payment.payuTransactionId,
        paymentId: order.payment.payuPaymentId
      },
      orderStatus: order.status
    });
  } catch (error) {
    console.error('Payment status check error:', error);
    res.status(500).json({ error: 'Failed to get payment status' });
  }
});

export default router;
