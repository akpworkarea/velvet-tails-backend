import express from 'express';
import mongoose from 'mongoose';
import Banner, { PLACEMENTS } from '../models/Banner.js';
import cloudinary from '../config/cloudinary.js';
import { uploadBanner } from '../middleware/upload.js';
import { clearCache } from '../utils/cache.js';

/** Admin banners / homepage content blocks. Mounted at /api/admin/banners behind authenticate + requireAdmin. */
const router = express.Router();

const isId = (v) => mongoose.Types.ObjectId.isValid(v) && String(v).length === 24;
const bool = (v, d) => (v === undefined ? d : v === true || v === 'true' || v === '1' || v === 1);
const afterChange = () => clearCache('content:');

const date = (v, field) => {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw Object.assign(new Error(`${field} is not a valid date`), { input: true });
  return d;
};
const destroyImage = async (img) => {
  if (!img?.publicId) return;
  try { await cloudinary.uploader.destroy(img.publicId); } catch (e) { console.error('Cloudinary cleanup failed:', e.message); }
};
const fail = (res, err, fallback) => {
  if (err.input) return res.status(400).json({ error: err.message });
  if (err.name === 'ValidationError') return res.status(400).json({ error: `Validation failed: ${Object.values(err.errors).map((e) => e.message).join(', ')}` });
  if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid ID format' });
  console.error(fallback, err);
  return res.status(500).json({ error: fallback });
};

const apply = (doc, b) => {
  if (b.placement !== undefined) doc.placement = b.placement;
  for (const f of ['eyebrow', 'title', 'titleAccent', 'subtitle', 'body', 'ctaLabel', 'ctaUrl', 'imageAlt']) if (b[f] !== undefined) doc[f] = String(b[f]).trim();
  if (b.sortOrder !== undefined) doc.sortOrder = Number(b.sortOrder) || 0;
  if (b.isActive !== undefined) doc.isActive = bool(b.isActive, doc.isActive);
  const s = date(b.startsAt, 'startsAt'); if (s !== undefined) doc.startsAt = s;
  const e = date(b.endsAt, 'endsAt'); if (e !== undefined) doc.endsAt = e;
  if (doc.startsAt && doc.endsAt && doc.startsAt >= doc.endsAt) throw Object.assign(new Error('endsAt must be after startsAt'), { input: true });
};

// GET /?placement=hero
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.placement) {
      if (!PLACEMENTS.includes(req.query.placement)) return res.status(400).json({ error: `placement must be one of: ${PLACEMENTS.join(', ')}` });
      filter.placement = req.query.placement;
    }
    res.json({ banners: await Banner.find(filter).sort({ placement: 1, sortOrder: 1, createdAt: -1 }).lean(), placements: PLACEMENTS });
  } catch (err) { fail(res, err, 'Failed to fetch banners'); }
});

router.post('/', uploadBanner.single('image'), async (req, res) => {
  try {
    const doc = new Banner({});
    apply(doc, req.body);
    if (req.file) doc.image = { url: req.file.path, publicId: req.file.filename };
    await doc.save();
    afterChange();
    res.status(201).json({ banner: doc });
  } catch (err) {
    if (req.file) await destroyImage({ publicId: req.file.filename });
    fail(res, err, 'Failed to create banner');
  }
});

router.put('/:id', uploadBanner.single('image'), async (req, res) => {
  let saved = false;
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    const doc = await Banner.findById(req.params.id);
    if (!doc) {
      if (req.file) await destroyImage({ publicId: req.file.filename });
      return res.status(404).json({ error: 'Banner not found' });
    }
    apply(doc, req.body);
    // copy the values: doc.image is a live reference that changes when reassigned
    const old = doc.image ? { url: doc.image.url, publicId: doc.image.publicId } : null;
    if (req.file) doc.image = { url: req.file.path, publicId: req.file.filename };
    else if (bool(req.body.removeImage, false)) doc.image = undefined;
    await doc.save();
    saved = true;
    if (req.file || bool(req.body.removeImage, false)) await destroyImage(old);
    afterChange();
    res.json({ banner: doc });
  } catch (err) {
    if (req.file && !saved) await destroyImage({ publicId: req.file.filename });
    fail(res, err, 'Failed to update banner');
  }
});

router.delete('/:id', async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    const doc = await Banner.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Banner not found' });
    await destroyImage(doc.image);
    afterChange();
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'Failed to delete banner'); }
});

router.post('/reorder', async (req, res) => {
  try {
    const items = req.body.items;
    if (!Array.isArray(items) || !items.every((i) => isId(i.id) && Number.isFinite(Number(i.sortOrder)))) return res.status(400).json({ error: 'items must be [{ id, sortOrder }]' });
    await Banner.bulkWrite(items.map((i) => ({ updateOne: { filter: { _id: i.id }, update: { $set: { sortOrder: Number(i.sortOrder) } } } })));
    afterChange();
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'Failed to reorder'); }
});

export default router;
