import express from 'express';
import mongoose from 'mongoose';
import Waitlist from '../models/Waitlist.js';
import Product from '../models/Product.js';
import { authenticate, optionalAuthenticate } from '../middleware/auth.js';
import { verifyId } from '../utils/signedToken.js';

/** "Notify me when it's back". Mounted at /api/waitlist. */
const router = express.Router();

const MAX_PER_EMAIL = 20;
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const EMAIL = /^\S+@\S+\.\S+$/;
const fail = (res, err, msg) => { console.error(msg, err); res.status(500).json({ error: msg }); };

const variantLabel = (v) => [v?.color?.name, v?.size?.label].filter(Boolean).join(' / ');

/**
 * POST /api/waitlist  { productId, variantId?, email? }   (login optional; guests must give an email)
 * Only for items that are actually out of stock. Idempotent; joining again re-arms an entry that was already notified.
 */
router.post('/', optionalAuthenticate, async (req, res) => {
  try {
    const { productId, variantId } = req.body;
    if (!isId(productId)) return res.status(400).json({ error: 'A valid productId is required' });

    const email = String(req.user?.email || req.body.email || '').trim().toLowerCase();
    if (!EMAIL.test(email)) return res.status(400).json({ error: 'Enter an email address to be notified at' });

    const product = await Product.findOne({ _id: productId, isActive: { $ne: false }, category: { $type: 'objectId' } }).lean();
    if (!product) return res.status(404).json({ error: 'Product not found' });

    const active = (product.variants || []).filter((v) => v.isActive !== false);
    let variant = null;
    if (active.length) {
      if (!variantId) return res.status(400).json({ error: 'Please choose the option (colour/size) you want to be notified about' });
      variant = active.find((v) => String(v._id) === String(variantId));
      if (!variant) return res.status(400).json({ error: 'That option is not available' });
    } else if (variantId) {
      return res.status(400).json({ error: 'That option is not available' });
    }

    const stock = variant ? variant.inventory : product.inventory;
    if (stock > 0) return res.status(409).json({ error: 'Good news: this item is in stock right now.', inStock: true });

    const key = { productId: product._id, variantId: variant ? variant._id : null, email };
    const existing = await Waitlist.findOne(key);
    if (existing) {
      if (existing.notifiedAt) { existing.notifiedAt = null; await existing.save(); }
      return res.json({ ok: true, joined: true, alreadyOnList: true, id: existing._id });
    }
    if ((await Waitlist.countDocuments({ email, notifiedAt: null })) >= MAX_PER_EMAIL) {
      return res.status(400).json({ error: `You can wait for up to ${MAX_PER_EMAIL} items at a time` });
    }
    try {
      const entry = await Waitlist.create({ ...key, userId: req.user?._id || null });
      res.status(201).json({ ok: true, joined: true, alreadyOnList: false, id: entry._id });
    } catch (e) {
      if (e.code === 11000) return res.json({ ok: true, joined: true, alreadyOnList: true }); // double-click race
      throw e;
    }
  } catch (err) { fail(res, err, 'Failed to join the waitlist'); }
});

// GET /api/waitlist  (login)  -> my pending entries
router.get('/', authenticate, async (req, res) => {
  try {
    const rows = await Waitlist.find({ $or: [{ userId: req.user._id }, { email: req.user.email }], notifiedAt: null }).sort({ createdAt: -1 }).lean();
    const products = rows.length ? await Product.find({ _id: { $in: rows.map((r) => r.productId) } }).select('title slug images inventory variants isActive').lean() : [];
    const byId = new Map(products.map((p) => [String(p._id), p]));
    res.json({
      items: rows.map((r) => {
        const p = byId.get(String(r.productId));
        const v = r.variantId ? p?.variants?.find((x) => String(x._id) === String(r.variantId)) : null;
        const stock = v ? v.inventory : p?.inventory;
        return {
          id: r._id, joinedAt: r.createdAt, variantId: r.variantId, variantLabel: variantLabel(v) || null,
          product: p ? { id: p._id, title: p.title, slug: p.slug, image: p.images?.[0]?.url || null } : null,
          inStockNow: !!p && p.isActive !== false && stock > 0
        };
      })
    });
  } catch (err) { fail(res, err, 'Failed to load your waitlist'); }
});

// DELETE /api/waitlist/:id  (login, owner)
router.delete('/:id', authenticate, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
    const r = await Waitlist.deleteOne({ _id: req.params.id, $or: [{ userId: req.user._id }, { email: req.user.email }] });
    if (!r.deletedCount) return res.status(404).json({ error: 'Waitlist entry not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'Failed to leave the waitlist'); }
});

// POST /api/waitlist/unsubscribe  { id, token }   (the link inside the "back in stock" email; no login needed)
router.post('/unsubscribe', async (req, res) => {
  try {
    const { id, token } = req.body;
    if (!isId(id) || !verifyId(id, token)) return res.status(400).json({ error: 'This link is not valid.' });
    await Waitlist.deleteOne({ _id: new mongoose.Types.ObjectId(id) });
    res.json({ ok: true, message: "You won't be notified about this item." });
  } catch (err) { fail(res, err, 'Failed to unsubscribe'); }
});

export default router;
