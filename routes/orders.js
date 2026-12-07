import express from 'express';
import mongoose from 'mongoose';
import Order from '../models/Order.js';
import TaxConfig from '../models/TaxConfig.js';
import Discount from '../models/Discount.js';
import Cart from '../models/Cart.js';
import { validateAddress } from '../utils/address.js';
import { reserveStock, releaseStock, voidOrderHolds, claimDiscountUse } from '../utils/inventory.js';
import { priceOrder, OrderError } from '../utils/orderPricing.js';
import { sendOrderCancellationEmail } from '../services/emailService.js';
import { generateInvoicePDF, generateInvoiceNumber } from '../services/invoiceService.js';
import { authenticate } from '../middleware/auth.js';

const router = express.Router();

// All order routes require a logged-in customer
router.use(authenticate);

const handleError = (res, err, fallback) => {
  if (err instanceof OrderError) return res.status(err.statusCode).json({ error: err.message });
  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map(e => e.message);
    return res.status(400).json({ error: `Validation failed: ${messages.join(', ')}` });
  }
  if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid order ID format' });
  console.error(fallback, err);
  return res.status(500).json({ error: fallback });
};


// Checkout can use the saved cart: { fromCart: true } -> active (not "saved for later") lines + the cart's promo code
const itemsFor = async (req) => {
  const { items, discountCode, fromCart } = req.body;
  if (!fromCart) return { items, discountCode };

  const cart = await Cart.findOne({ userId: req.user._id }).lean();
  const lines = (cart?.items || []).filter((i) => !i.savedForLater);
  if (!lines.length) throw new OrderError('Your cart is empty');
  return {
    items: lines.map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.qty, personalization: i.personalization })),
    discountCode: discountCode || cart.discountCode
  };
};

// Loads an order and makes sure it belongs to the logged-in user.
// Responds with 404 for both "missing" and "someone else's" so IDs can't be probed.
const loadOwnOrder = async (req, res, { lean = false } = {}) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400).json({ error: 'Invalid order ID format' });
    return null;
  }
  const q = Order.findOne({ _id: req.params.id, userId: req.user._id });
  const order = await (lean ? q.lean() : q);
  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return null;
  }
  return order;
};

// --- POST /api/orders/quote ---  (no side effects: price preview for cart/checkout)
router.post('/quote', async (req, res) => {
  try {
    const { items, discountCode } = await itemsFor(req);
    const priced = await priceOrder({ items, discountCode, userId: req.user._id });
    res.json({ breakdown: priced.breakdown, discountCode: priced.discountDoc?.code || null });
  } catch (err) {
    handleError(res, err, 'Failed to calculate order total');
  }
});

// --- POST /api/orders ---
router.post('/', async (req, res) => {
  let reservedItems = null;
  let discountClaimed = null;
  let order = null;

  try {
    // NOTE: any client-sent price/shipping is ignored. Address: a saved one (addressId) or a full object.
    let addressInput = req.body.shippingAddress;
    if (req.body.addressId) {
      const saved = req.user.addresses.id(req.body.addressId);
      if (!saved) return res.status(404).json({ error: 'Saved address not found' });
      addressInput = saved.toObject();
    }
    const { value: shippingAddress, error: addressError } = validateAddress(addressInput);
    if (addressError) return res.status(400).json({ error: addressError });

    const { items, discountCode } = await itemsFor(req);
    const priced = await priceOrder({ items, discountCode, userId: req.user._id });

    // 1. Atomically reserve stock (all-or-nothing)
    const stock = await reserveStock(priced.orderItems);
    if (!stock.ok) {
      return res.status(400).json({ error: `Insufficient stock for '${stock.title}'. Please refresh your cart.` });
    }
    reservedItems = priced.orderItems;

    // 2. Atomically claim a discount use (respects usageLimit under concurrency)
    if (priced.discountDoc) {
      discountClaimed = await claimDiscountUse(priced.discountDoc._id, req.user._id);
      if (!discountClaimed) {
        throw new OrderError('Discount usage limit reached');
      }
    }

    // 3. Create the order
    order = await Order.create({
      userId: req.user._id,
      items: priced.orderItems,
      subtotal: priced.subtotal,
      discount: priced.discount,
      discountId: priced.discountDoc?._id,
      discountCode: priced.discountDoc?.code,
      tax: priced.tax,
      shippingCost: priced.shippingCost,
      amount: priced.amount,
      shippingAddress,
      payment: { method: 'payu', status: 'pending' },
      status: 'pending'
    });

    res.status(201).json({ order, breakdown: priced.breakdown });
  } catch (err) {
    // Compensate: give back anything we took if the order was never created
    if (!order) {
      try {
        if (reservedItems) await releaseStock(reservedItems);
        if (discountClaimed) {
          await Discount.updateOne({ _id: discountClaimed._id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
        }
      } catch (rollbackErr) {
        console.error('Order rollback failed:', rollbackErr);
      }
    }
    handleError(res, err, 'Failed to create order. Please try again.');
  }
});

// --- GET /api/orders --- (the logged-in user's orders)
router.get('/', async (req, res) => {
  try {
    const { status } = req.query;
    const query = { userId: req.user._id };

    if (status) {
      const validStatuses = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: 'Invalid order status filter' });
      }
      query.status = status;
    }

    const orders = await Order.find(query)
      .sort({ createdAt: -1 })
      .select('-__v -payment.attempts')
      .lean();

    res.json({ count: orders.length, orders });
  } catch (err) {
    handleError(res, err, 'Failed to fetch orders');
  }
});

// --- GET /api/orders/:id/track ---
router.get('/:id/track', async (req, res) => {
  try {
    const order = await loadOwnOrder(req, res, { lean: true });
    if (!order) return;
    delete order.payment?.attempts; // raw gateway payloads stay server-side
    res.json({ status: order.status, order });
  } catch (err) {
    handleError(res, err, 'Failed to track order. Please try again.');
  }
});

// --- POST /api/orders/:id/cancel ---
router.post('/:id/cancel', async (req, res) => {
  try {
    const { reason } = req.body;
    const order = await loadOwnOrder(req, res);
    if (!order) return;

    if (!order.canBeCancelled()) {
      return res.status(400).json({
        error: order.logistics?.awb
          ? 'Order has already been shipped and cannot be cancelled'
          : 'Order cannot be cancelled',
        message: `Orders can only be cancelled when status is 'pending' or 'confirmed'. Current status: ${order.status}`
      });
    }

    order.status = 'cancelled';
    order.cancelledAt = new Date();
    order.cancellationReason = reason || 'Cancelled by customer';
    order.cancelledBy = 'user';

    const needsRefund = order.payment.status === 'paid';
    if (needsRefund) {
      order.refundRequested = true;
      order.refundRequestedAt = new Date();
      order.refundReason = reason || 'User cancelled paid order';
      order.refundStatus = 'requested';
    }

    await voidOrderHolds(order);
    await order.save();

    sendOrderCancellationEmail(order, req.user).catch(err =>
      console.error('Email sending failed (non-critical):', err)
    );

    res.json({
      success: true,
      message: 'Order cancelled successfully',
      order,
      needsRefund,
      refundMessage: needsRefund ? 'Refund will be processed within 5-7 business days' : null
    });
  } catch (err) {
    handleError(res, err, 'Failed to cancel order. Please try again.');
  }
});

// --- POST /api/orders/:id/return ---
router.post('/:id/return', async (req, res) => {
  try {
    const { reason } = req.body;
    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: 'Return reason is required' });
    }

    const order = await loadOwnOrder(req, res);
    if (!order) return;

    if (!order.canRequestReturn()) {
      if (order.status !== 'delivered') {
        return res.status(400).json({ error: 'Returns can only be requested for delivered orders' });
      }
      if (order.returnRequest?.requested) {
        return res.status(400).json({ error: 'A return request has already been submitted for this order' });
      }
      const deliveredAt = order.logistics?.deliveredAt;
      if (deliveredAt) {
        const days = Math.floor((Date.now() - new Date(deliveredAt)) / (1000 * 60 * 60 * 24));
        if (days > 15) {
          return res.status(400).json({ error: 'Return window has expired. Returns must be requested within 15 days of delivery.' });
        }
      }
      return res.status(400).json({ error: 'This order is not eligible for return' });
    }

    order.returnRequest = {
      requested: true,
      requestedAt: new Date(),
      reason: reason.trim(),
      status: 'requested'
    };
    await order.save();

    res.json({
      success: true,
      message: 'Return request submitted successfully. Our team will review and process your request.',
      order
    });
  } catch (err) {
    handleError(res, err, 'Failed to submit return request. Please try again.');
  }
});

// --- GET /api/orders/:id/invoice ---
router.get('/:id/invoice', async (req, res) => {
  try {
    const order = await loadOwnOrder(req, res);
    if (!order) return;

    if (order.payment.status !== 'paid') {
      return res.status(400).json({ error: 'Invoice is only available for paid orders' });
    }

    if (!order.invoiceNumber) {
      order.invoiceNumber = await generateInvoiceNumber(Order);
      order.invoiceGeneratedAt = new Date();
      await order.save();
    }

    const taxConfig = await TaxConfig.findOne({ isActive: true }).lean();
    const pdfBuffer = await generateInvoicePDF(order, taxConfig);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=Invoice-${order.invoiceNumber}.pdf`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.send(pdfBuffer);
  } catch (err) {
    handleError(res, err, 'Failed to generate invoice. Please try again.');
  }
});

export default router;
