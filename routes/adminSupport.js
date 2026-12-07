import express from 'express';
import ContactMessage from '../models/ContactMessage.js';
import Waitlist from '../models/Waitlist.js';
import Product from '../models/Product.js';
import { notifyBackInStock } from '../jobs/backInStockNotifier.js';

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));

/* ---------------- contact messages: mounted at /api/admin/contact ---------------- */
export const contactAdmin = express.Router();

// GET /?status=new|read|resolved&page=&limit=
contactAdmin.get('/', async (req, res) => {
  try {
    const filter = ['new', 'read', 'resolved'].includes(req.query.status) ? { status: req.query.status } : {};
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const [rows, total, newCount] = await Promise.all([
      ContactMessage.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      ContactMessage.countDocuments(filter),
      ContactMessage.countDocuments({ status: 'new' })
    ]);
    res.json({ messages: rows, total, page, limit, totalPages: Math.max(Math.ceil(total / limit), 1), newCount });
  } catch (err) {
    console.error('Admin contact list error:', err);
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

// PATCH /:id { status?, adminNote? }
contactAdmin.patch('/:id', async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
    const update = {};
    if (req.body.status !== undefined) {
      if (!['new', 'read', 'resolved'].includes(req.body.status)) return res.status(400).json({ error: "status must be 'new', 'read' or 'resolved'" });
      update.status = req.body.status;
    }
    if (req.body.adminNote !== undefined) update.adminNote = String(req.body.adminNote).slice(0, 2000);
    const doc = await ContactMessage.findByIdAndUpdate(req.params.id, update, { new: true });
    if (!doc) return res.status(404).json({ error: 'Message not found' });
    res.json({ message: doc });
  } catch (err) {
    console.error('Admin contact update error:', err);
    res.status(500).json({ error: 'Failed to update message' });
  }
});

contactAdmin.delete('/:id', async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
    const doc = await ContactMessage.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Message not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Admin contact delete error:', err);
    res.status(500).json({ error: 'Failed to delete message' });
  }
});

/* ---------------- waitlist overview: mounted at /api/admin/waitlist ---------------- */
export const waitlistAdmin = express.Router();

// GET /  -> what people are waiting for, most wanted first (for restock planning). Counts only: no email addresses.
waitlistAdmin.get('/', async (req, res) => {
  try {
    const rows = await Waitlist.aggregate([
      { $match: { notifiedAt: null } },
      { $group: { _id: { productId: '$productId', variantId: '$variantId' }, waiting: { $sum: 1 }, since: { $min: '$createdAt' } } },
      { $sort: { waiting: -1 } },
      { $limit: 200 }
    ]);
    const products = await Product.find({ _id: { $in: rows.map((r) => r._id.productId) } }).select('title slug inventory variants').lean();
    const byId = new Map(products.map((p) => [String(p._id), p]));

    res.json({
      items: rows.map((r) => {
        const p = byId.get(String(r._id.productId));
        const v = r._id.variantId ? p?.variants?.find((x) => String(x._id) === String(r._id.variantId)) : null;
        return {
          productId: r._id.productId, variantId: r._id.variantId, waiting: r.waiting, since: r.since,
          product: p ? { title: p.title, slug: p.slug } : null,
          variantLabel: v ? [v.color?.name, v.size?.label].filter(Boolean).join(' / ') : null,
          stock: v ? v.inventory : p?.inventory ?? 0
        };
      }),
      totalWaiting: rows.reduce((n, r) => n + r.waiting, 0)
    });
  } catch (err) {
    console.error('Admin waitlist error:', err);
    res.status(500).json({ error: 'Failed to fetch the waitlist' });
  }
});

// POST /notify -> run the back-in-stock check right now (it also runs every 10 minutes by itself)
waitlistAdmin.post('/notify', async (req, res) => {
  try {
    res.json({ sent: await notifyBackInStock() });
  } catch (err) {
    console.error('Admin notify error:', err);
    res.status(500).json({ error: 'Failed to send notifications' });
  }
});
