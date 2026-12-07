import express from 'express';
import mongoose from 'mongoose';
import Wishlist from '../models/Wishlist.js';
import Product from '../models/Product.js';
import { authenticate } from '../middleware/auth.js';
import { formatProduct } from '../utils/productFormat.js';

const router = express.Router();
router.use(authenticate);

const MAX_ITEMS = 200;
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const POP = [{ path: 'petType', select: 'name slug' }, { path: 'category', select: 'name slug' }, { path: 'subcategory', select: 'name slug' }];
const VISIBLE = { isActive: { $ne: false }, category: { $type: 'objectId' } };

const fail = (res, err, msg) => { console.error(msg, err); res.status(500).json({ error: msg }); };

// idempotent add; a first-time upsert can race with itself (unique userId), so retry once
const addIds = async (userId, ids) => {
  for (let i = 0; i < 2; i++) {
    try {
      await Wishlist.updateOne({ userId }, { $addToSet: { productIds: { $each: ids } } }, { upsert: true });
      return;
    } catch (e) { if (e.code !== 11000 || i) throw e; }
  }
};

// GET /api/wishlist  -> products, most recently added first
router.get('/', async (req, res) => {
  try {
    const wl = await Wishlist.findOne({ userId: req.user._id }).lean();
    const ids = [...(wl?.productIds || [])].reverse();
    const products = ids.length ? await Product.find({ ...VISIBLE, _id: { $in: ids } }).populate(POP).lean() : [];
    const pos = new Map(ids.map((id, i) => [String(id), i]));
    products.sort((a, b) => pos.get(String(a._id)) - pos.get(String(b._id)));
    res.json({ count: products.length, items: products.map(formatProduct) });
  } catch (err) { fail(res, err, 'Failed to load wishlist'); }
});

// GET /api/wishlist/ids  -> lightweight, for filling in the heart icons on every product card
router.get('/ids', async (req, res) => {
  try {
    const wl = await Wishlist.findOne({ userId: req.user._id }).select('productIds').lean();
    res.json({ ids: (wl?.productIds || []).map(String) });
  } catch (err) { fail(res, err, 'Failed to load wishlist'); }
});

// POST /api/wishlist/merge  { productIds: [...] }  (guest favourites -> account, after login)
router.post('/merge', async (req, res) => {
  try {
    const submitted = [...new Set((Array.isArray(req.body.productIds) ? req.body.productIds : []).map(String))].slice(0, MAX_ITEMS);
    const wanted = submitted.filter(isId);
    const valid = wanted.length ? (await Product.find({ ...VISIBLE, _id: { $in: wanted } }).select('_id').lean()).map((p) => p._id) : [];
    const current = await Wishlist.findOne({ userId: req.user._id }).select('productIds').lean();
    const room = Math.max(0, MAX_ITEMS - (current?.productIds?.length || 0));
    if (valid.length) await addIds(req.user._id, valid.slice(0, room));
    const wl = await Wishlist.findOne({ userId: req.user._id }).select('productIds').lean();
    res.json({ ids: (wl?.productIds || []).map(String), skipped: submitted.length - Math.min(valid.length, room) });
  } catch (err) { fail(res, err, 'Failed to merge wishlist'); }
});

// POST /api/wishlist/:productId   (idempotent)
router.post('/:productId', async (req, res) => {
  try {
    const { productId } = req.params;
    if (!isId(productId)) return res.status(400).json({ error: 'Invalid product ID' });
    if (!(await Product.exists({ ...VISIBLE, _id: productId }))) return res.status(404).json({ error: 'Product not found' });

    const already = await Wishlist.exists({ userId: req.user._id, productIds: new mongoose.Types.ObjectId(productId) });
    if (!already) {
      if (await Wishlist.exists({ userId: req.user._id, [`productIds.${MAX_ITEMS - 1}`]: { $exists: true } })) {
        return res.status(400).json({ error: `Your wishlist is full (${MAX_ITEMS} items)` });
      }
      await addIds(req.user._id, [productId]);
    }
    const wl = await Wishlist.findOne({ userId: req.user._id }).select('productIds').lean();
    res.status(already ? 200 : 201).json({ ok: true, wishlisted: true, count: wl.productIds.length });
  } catch (err) { fail(res, err, 'Failed to add to wishlist'); }
});

// DELETE /api/wishlist/:productId   (idempotent)
router.delete('/:productId', async (req, res) => {
  try {
    if (!isId(req.params.productId)) return res.status(400).json({ error: 'Invalid product ID' });
    await Wishlist.updateOne({ userId: req.user._id }, { $pull: { productIds: new mongoose.Types.ObjectId(req.params.productId) } });
    const wl = await Wishlist.findOne({ userId: req.user._id }).select('productIds').lean();
    res.json({ ok: true, wishlisted: false, count: wl?.productIds?.length || 0 });
  } catch (err) { fail(res, err, 'Failed to remove from wishlist'); }
});

export default router;
