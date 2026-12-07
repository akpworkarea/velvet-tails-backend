import express from 'express';
import mongoose from 'mongoose';
import Product from '../models/Product.js';
import { clearCache } from '../utils/cache.js';

/**
 * Admin variant (colour/size option) management for one product.
 * Mounted at /api/admin/products/:productId/variants behind authenticate + requireAdmin.
 * Money is RUPEES in/out of this API (stored as paise), like the rest of the admin API.
 */
const router = express.Router({ mergeParams: true });

const isId = (v) => mongoose.Types.ObjectId.isValid(v) && String(v).length === 24;
const rupeesToPaise = (v, field) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${field} must be 0 or more (rupees)`);
  return Math.round(n * 100);
};

class InputError extends Error {}

/** Accepts nested (color:{name,hex}, size:{label,range}) or flat (colorName, colorHex, sizeLabel, sizeRange) input */
const readVariant = (b, product, { partial = false } = {}) => {
  const out = {};
  const colorName = b.color?.name ?? b.colorName;
  const colorHex = b.color?.hex ?? b.colorHex;
  const sizeLabel = b.size?.label ?? b.sizeLabel;
  const sizeRange = b.size?.range ?? b.sizeRange;

  if (colorName !== undefined || colorHex !== undefined) out.color = { name: colorName ? String(colorName).trim() : undefined, hex: colorHex || undefined };
  if (sizeLabel !== undefined || sizeRange !== undefined) out.size = { label: sizeLabel ? String(sizeLabel).trim() : undefined, range: sizeRange || undefined };
  if (b.sku !== undefined) out.sku = b.sku ? String(b.sku).trim().toUpperCase() : undefined;
  if (b.price !== undefined) out.price = b.price === null || b.price === '' ? undefined : rupeesToPaise(b.price, 'price');
  if (b.originalPrice !== undefined) out.originalPrice = b.originalPrice === null || b.originalPrice === '' ? undefined : rupeesToPaise(b.originalPrice, 'originalPrice');
  if (b.inventory !== undefined) {
    const n = Number(b.inventory);
    if (!Number.isInteger(n) || n < 0) throw new InputError('inventory must be a whole number of 0 or more');
    out.inventory = n;
  }
  if (b.isActive !== undefined) out.isActive = b.isActive === true || b.isActive === 'true';
  if (b.imagePublicId !== undefined) {
    if (b.imagePublicId && !product.images.some((i) => i.publicId === b.imagePublicId)) {
      throw new InputError('imagePublicId must be one of this product\'s image publicIds');
    }
    out.imagePublicId = b.imagePublicId || undefined;
  }
  if (!partial && !out.color?.name && !out.size?.label) throw new InputError('A variant needs a colour (colorName) and/or a size (sizeLabel)');
  return out;
};

const present = (v) => ({
  id: v._id, sku: v.sku,
  color: v.color?.name ? { name: v.color.name, hex: v.color.hex || null } : null,
  size: v.size?.label ? { label: v.size.label, range: v.size.range || null } : null,
  price: v.price ?? null, priceRupees: v.price != null ? (v.price / 100).toFixed(2) : null,
  originalPrice: v.originalPrice ?? null,
  inventory: v.inventory, imagePublicId: v.imagePublicId || null, isActive: v.isActive !== false
});

const respond = (res, product, status = 200) =>
  res.status(status).json({ variants: product.variants.map(present), productInventory: product.inventory });

const fail = (res, err, fallback) => {
  if (err instanceof InputError) return res.status(400).json({ error: err.message });
  if (err.name === 'ValidationError') return res.status(400).json({ error: `Validation failed: ${Object.values(err.errors).map((e) => e.message).join(', ')}` });
  if (err.code === 11000) return res.status(409).json({ error: 'That SKU is already used by another product' });
  if (/^(Duplicate|Each variant)/.test(err.message)) return res.status(400).json({ error: err.message });
  if (/must be 0 or more/.test(err.message)) return res.status(400).json({ error: err.message });
  console.error(fallback, err);
  return res.status(500).json({ error: fallback });
};

const load = async (req, res) => {
  if (!isId(req.params.productId)) { res.status(400).json({ error: 'Invalid product ID' }); return null; }
  const product = await Product.findById(req.params.productId);
  if (!product) { res.status(404).json({ error: 'Product not found' }); return null; }
  return product;
};

router.get('/', async (req, res) => {
  try {
    const product = await load(req, res);
    if (product) respond(res, product);
  } catch (err) { fail(res, err, 'Failed to fetch variants'); }
});

// POST /  { colorName, colorHex, sizeLabel, sizeRange, price?, originalPrice?, inventory, sku?, imagePublicId? }   or   { variants: [ ... ] }
router.post('/', async (req, res) => {
  try {
    const product = await load(req, res);
    if (!product) return;
    const list = Array.isArray(req.body.variants) ? req.body.variants : [req.body];
    if (!list.length || list.length > 50) return res.status(400).json({ error: 'Send 1-50 variants' });

    for (const b of list) product.variants.push(readVariant(b, product));
    await product.save();
    clearCache('products:');
    respond(res, product, 201);
  } catch (err) { fail(res, err, 'Failed to add variant'); }
});

router.put('/:variantId', async (req, res) => {
  try {
    const product = await load(req, res);
    if (!product) return;
    const v = isId(req.params.variantId) ? product.variants.id(req.params.variantId) : null;
    if (!v) return res.status(404).json({ error: 'Variant not found' });

    const u = readVariant(req.body, product, { partial: true });
    if (u.color) v.color = { ...(v.color?.toObject?.() || {}), ...u.color };
    if (u.size) v.size = { ...(v.size?.toObject?.() || {}), ...u.size };
    for (const k of ['sku', 'price', 'originalPrice', 'inventory', 'isActive', 'imagePublicId']) {
      if (k in u) v[k] = u[k];
    }
    await product.save();
    clearCache('products:');
    respond(res, product);
  } catch (err) { fail(res, err, 'Failed to update variant'); }
});

router.delete('/:variantId', async (req, res) => {
  try {
    const product = await load(req, res);
    if (!product) return;
    const v = isId(req.params.variantId) ? product.variants.id(req.params.variantId) : null;
    if (!v) return res.status(404).json({ error: 'Variant not found' });
    product.variants.pull({ _id: v._id });
    await product.save();
    clearCache('products:');
    respond(res, product);
  } catch (err) { fail(res, err, 'Failed to delete variant'); }
});

export default router;
