import express from 'express';
import mongoose from 'mongoose';
import slugify from 'slugify';
import Collection, { ALLOWED_RULE_KEYS } from '../models/Collection.js';
import Product from '../models/Product.js';
import cloudinary from '../config/cloudinary.js';
import { uploadBanner } from '../middleware/upload.js';
import { clearCache } from '../utils/cache.js';
import { collectionProductCount } from '../utils/collectionQuery.js';
import { presentCollection } from '../utils/content.js';

/** Admin collections. Mounted at /api/admin/collections behind authenticate + requireAdmin. */
const router = express.Router();

const isId = (v) => mongoose.Types.ObjectId.isValid(v) && String(v).length === 24;
const bool = (v, d) => (v === undefined ? d : v === true || v === 'true' || v === '1' || v === 1);
const toSlug = (s) => slugify(String(s), { lower: true, strict: true });
const afterChange = () => { clearCache('collections:'); clearCache('content:'); };

class InputError extends Error {}

const json = (v, field) => {
  if (typeof v !== 'string') return v;
  if (!v.trim()) return undefined;
  try { return JSON.parse(v); } catch { throw new InputError(`${field} must be valid JSON`); }
};

/** Only whitelisted filter names, simple values, max 100 chars each. Arrays become comma lists. */
const cleanRules = (raw) => {
  const rules = json(raw, 'rules') || {};
  if (typeof rules !== 'object' || Array.isArray(rules)) throw new InputError('rules must be an object like { "badge": "sale" }');
  const out = {};
  for (const [k, v] of Object.entries(rules)) {
    if (!ALLOWED_RULE_KEYS.includes(k)) throw new InputError(`Unknown rule "${k}". Allowed: ${ALLOWED_RULE_KEYS.join(', ')}`);
    const val = Array.isArray(v) ? v.join(',') : v;
    if (val === '' || val === null || val === undefined) continue;
    if (!['string', 'number', 'boolean'].includes(typeof val) || String(val).length > 100) throw new InputError(`Rule "${k}" has an invalid value`);
    out[k] = val;
  }
  return out;
};

const cleanProductIds = async (raw) => {
  const ids = [...new Set((json(raw, 'productIds') || []).map(String))];
  if (ids.length > 200) throw new InputError('A manual collection can hold at most 200 products');
  if (ids.some((i) => !isId(i))) throw new InputError('productIds contains an invalid id');
  if (ids.length && (await Product.countDocuments({ _id: { $in: ids } })) !== ids.length) throw new InputError('productIds contains a product that does not exist');
  return ids;
};

const date = (v, field) => {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new InputError(`${field} is not a valid date`);
  return d;
};

const destroyImage = async (img) => {
  if (!img?.publicId) return;
  try { await cloudinary.uploader.destroy(img.publicId); } catch (e) { console.error('Cloudinary cleanup failed:', e.message); }
};

const fail = (res, err, fallback) => {
  if (err instanceof InputError) return res.status(400).json({ error: err.message });
  if (err.code === 11000) return res.status(409).json({ error: 'A collection with that name/slug already exists' });
  if (err.name === 'ValidationError') return res.status(400).json({ error: `Validation failed: ${Object.values(err.errors).map((e) => e.message).join(', ')}` });
  if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid ID format' });
  console.error(fallback, err);
  return res.status(500).json({ error: fallback });
};

const apply = async (doc, b) => {
  if (b.name !== undefined) doc.name = String(b.name).trim();
  if (b.slug) doc.slug = toSlug(b.slug);
  for (const f of ['description', 'eyebrow', 'badgeLabel']) if (b[f] !== undefined) doc[f] = String(b[f]).trim();
  if (b.type !== undefined) {
    if (!['rule', 'manual'].includes(b.type)) throw new InputError("type must be 'rule' or 'manual'");
    doc.type = b.type;
  }
  if (b.rules !== undefined) doc.rules = cleanRules(b.rules);
  if (b.productIds !== undefined) doc.productIds = await cleanProductIds(b.productIds);
  if (b.sortOrder !== undefined) doc.sortOrder = Number(b.sortOrder) || 0;
  for (const f of ['showInMenu', 'showOnHome', 'isActive']) if (b[f] !== undefined) doc[f] = bool(b[f], doc[f]);
  const s = date(b.startsAt, 'startsAt'); if (s !== undefined) doc.startsAt = s;
  const e = date(b.endsAt, 'endsAt'); if (e !== undefined) doc.endsAt = e;
  if (doc.startsAt && doc.endsAt && doc.startsAt >= doc.endsAt) throw new InputError('endsAt must be after startsAt');
};

const withCount = async (c) => ({ ...presentCollection(c, await collectionProductCount(c)), isActive: c.isActive, sortOrder: c.sortOrder, rules: c.rules, productIds: c.productIds, startsAt: c.startsAt || null, endsAt: c.endsAt || null });

router.get('/', async (req, res) => {
  try {
    const cols = await Collection.find().sort({ sortOrder: 1, name: 1 }).lean();
    res.json({ collections: await Promise.all(cols.map(withCount)) });
  } catch (err) { fail(res, err, 'Failed to fetch collections'); }
});

router.get('/:id', async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    const c = await Collection.findById(req.params.id).lean();
    if (!c) return res.status(404).json({ error: 'Collection not found' });
    res.json({ collection: await withCount(c) });
  } catch (err) { fail(res, err, 'Failed to fetch collection'); }
});

router.post('/', uploadBanner.single('image'), async (req, res) => {
  try {
    if (!req.body.name || String(req.body.name).trim().length < 2) throw new InputError('Name must be at least 2 characters');
    const doc = new Collection({});
    await apply(doc, req.body);
    if (req.file) doc.image = { url: req.file.path, publicId: req.file.filename };
    await doc.save();
    afterChange();
    res.status(201).json({ collection: await withCount(doc.toObject()) });
  } catch (err) {
    if (req.file) await destroyImage({ publicId: req.file.filename });
    fail(res, err, 'Failed to create collection');
  }
});

router.put('/:id', uploadBanner.single('image'), async (req, res) => {
  let saved = false;
  try {
    if (!isId(req.params.id)) throw new InputError('Invalid ID format');
    const doc = await Collection.findById(req.params.id);
    if (!doc) {
      if (req.file) await destroyImage({ publicId: req.file.filename });
      return res.status(404).json({ error: 'Collection not found' });
    }
    await apply(doc, req.body);
    // copy the values: doc.image is a live reference that changes when reassigned
    const old = doc.image ? { url: doc.image.url, publicId: doc.image.publicId } : null;
    if (req.file) doc.image = { url: req.file.path, publicId: req.file.filename };
    else if (bool(req.body.removeImage, false)) doc.image = undefined;
    await doc.save();
    saved = true;
    if (req.file || bool(req.body.removeImage, false)) await destroyImage(old);
    afterChange();
    res.json({ collection: await withCount(doc.toObject()) });
  } catch (err) {
    if (req.file && !saved) await destroyImage({ publicId: req.file.filename });
    fail(res, err, 'Failed to update collection');
  }
});

router.delete('/:id', async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    const doc = await Collection.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Collection not found' });
    await destroyImage(doc.image);
    afterChange();
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'Failed to delete collection'); }
});

// Manual collections: POST /:id/products { productIds } appends; DELETE /:id/products/:productId removes
router.post('/:id/products', async (req, res) => {
  try {
    if (!isId(req.params.id)) throw new InputError('Invalid ID format');
    const doc = await Collection.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Collection not found' });
    if (doc.type !== 'manual') throw new InputError('Only manual collections have a product list. Set type to "manual" first.');
    const add = await cleanProductIds(req.body.productIds);
    const have = new Set(doc.productIds.map(String));
    doc.productIds.push(...add.filter((i) => !have.has(i)));
    if (doc.productIds.length > 200) throw new InputError('A manual collection can hold at most 200 products');
    await doc.save();
    afterChange();
    res.json({ collection: await withCount(doc.toObject()) });
  } catch (err) { fail(res, err, 'Failed to add products'); }
});

router.delete('/:id/products/:productId', async (req, res) => {
  try {
    if (!isId(req.params.id) || !isId(req.params.productId)) throw new InputError('Invalid ID format');
    const doc = await Collection.findByIdAndUpdate(req.params.id, { $pull: { productIds: req.params.productId } }, { new: true });
    if (!doc) return res.status(404).json({ error: 'Collection not found' });
    afterChange();
    res.json({ collection: await withCount(doc.toObject()) });
  } catch (err) { fail(res, err, 'Failed to remove product'); }
});

router.post('/reorder', async (req, res) => {
  try {
    const items = req.body.items;
    if (!Array.isArray(items) || !items.every((i) => isId(i.id) && Number.isFinite(Number(i.sortOrder)))) throw new InputError('items must be [{ id, sortOrder }]');
    await Collection.bulkWrite(items.map((i) => ({ updateOne: { filter: { _id: i.id }, update: { $set: { sortOrder: Number(i.sortOrder) } } } })));
    afterChange();
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'Failed to reorder'); }
});

export default router;
