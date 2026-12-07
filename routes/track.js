import express from 'express';
import Order from '../models/Order.js';
import User from '../models/User.js';
import Settings from '../models/Settings.js';
import { trackLimiter } from '../middleware/rateLimiter.js';
import { personalizationText } from '../utils/personalization.js';

/** "Track Your Order" without logging in. Mounted at /api/track. */
const router = express.Router();

const NOT_FOUND = { error: "We couldn't find an order matching those details. Check the order number and the email used at checkout." };

const addDays = (date, n) => new Date(new Date(date).getTime() + n * 86400000).toISOString().slice(0, 10);

/**
 * POST /api/track  { orderNumber, email }
 * The email must be the one on the account that placed the order. A wrong number and a wrong email get the SAME
 * answer, so the endpoint can't be used to discover which orders/emails exist. Only non-sensitive details come back
 * (no street, phone or payment data).
 */
router.post('/', trackLimiter, async (req, res) => {
  try {
    const orderNumber = String(req.body.orderNumber || '').trim().toUpperCase();
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!orderNumber || !email) return res.status(400).json({ error: 'Enter your order number and email' });

    const order = await Order.findOne({ orderNumber }).lean();
    const owner = order ? await User.findById(order.userId).select('email').lean() : null;
    if (!order || !owner || owner.email.toLowerCase() !== email) return res.status(404).json(NOT_FOUND);

    const settings = await Settings.get();
    const l = order.logistics || {};
    const cancelled = order.status === 'cancelled';
    const paid = ['paid', 'refunded'].includes(order.payment?.status);
    const past = (...s) => s.includes(order.status);

    const timeline = cancelled
      ? [
          { key: 'placed', label: 'Order placed', done: true, at: order.createdAt },
          { key: 'cancelled', label: 'Order cancelled', done: true, at: order.cancelledAt || null }
        ]
      : [
          { key: 'placed', label: 'Order placed', done: true, at: order.createdAt },
          { key: 'paid', label: 'Payment confirmed', done: paid, at: order.payment?.paidAt || null },
          { key: 'processing', label: 'Being prepared', done: past('processing', 'shipped', 'delivered'), at: null },
          { key: 'shipped', label: 'Shipped', done: past('shipped', 'delivered'), at: l.shippedAt || null },
          { key: 'out_for_delivery', label: 'Out for delivery', done: l.status === 'out_for_delivery' || past('delivered'), at: null },
          { key: 'delivered', label: 'Delivered', done: past('delivered'), at: l.deliveredAt || null }
        ];

    res.json({
      order: {
        orderNumber: order.orderNumber,
        status: order.status,
        placedAt: order.createdAt,
        amount: order.amount,
        amountRupees: (order.amount / 100).toFixed(2),
        items: order.items.map((i) => ({
          title: i.title, variantLabel: i.variantLabel || null, qty: i.qty, image: i.image || null,
          engraving: personalizationText(i.personalization) || null
        })),
        shipTo: { city: order.shippingAddress?.city, state: order.shippingAddress?.state },
        tracking: l.awb ? { courier: l.courierName || null, awb: l.awb, status: l.status || null, shippedAt: l.shippedAt || null, deliveredAt: l.deliveredAt || null } : null,
        estimatedDelivery: l.shippedAt && !past('delivered') && !cancelled
          ? { from: addDays(l.shippedAt, settings.deliveryDaysMin), to: addDays(l.shippedAt, settings.deliveryDaysMax) }
          : null,
        timeline
      }
    });
  } catch (err) {
    console.error('Guest tracking error:', err);
    res.status(500).json({ error: 'Tracking is unavailable right now. Please try again.' });
  }
});

export default router;
