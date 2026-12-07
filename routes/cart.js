import express from 'express';
import Cart from '../models/Cart.js';
import Product from '../models/Product.js';
import Settings from '../models/Settings.js';
import { authenticate } from '../middleware/auth.js';
import { resolveLines, priceLines, lineKey, OrderError } from '../utils/orderPricing.js';
import { personalizationText } from '../utils/personalization.js';
import { formatProduct } from '../utils/productFormat.js';

const router = express.Router();
router.use(authenticate);

const rupees = (p) => (p / 100).toFixed(2);
const itemKey = (i) => lineKey({ productId: i.productId, variantId: i.variantId, personalization: i.personalization });
const POP = [{ path: 'petType', select: 'name slug' }, { path: 'category', select: 'name slug' }, { path: 'subcategory', select: 'name slug' }];

const handleError = (res, err, fallback) => {
  if (err instanceof OrderError) return res.status(err.statusCode).json({ error: err.message });
  if (err.name === 'ValidationError') return res.status(400).json({ error: Object.values(err.errors).map((e) => e.message).join(', ') });
  if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid ID format' });
  console.error(fallback, err);
  return res.status(500).json({ error: fallback });
};

/** Load -> change -> save, retrying if two requests edited the cart at the same moment. */
const mutate = async (userId, fn) => {
  for (let attempt = 0; ; attempt++) {
    try {
      const cart = (await Cart.findOne({ userId })) || new Cart({ userId, items: [] });
      const result = await fn(cart);
      await cart.save();
      return { cart, result };
    } catch (e) {
      if (attempt < 2 && (e.name === 'VersionError' || e.code === 11000)) continue;
      throw e;
    }
  }
};

const fmtLine = (l, saved) => {
  const pers = l.personalization;
  const p = l.product;
  const badges = [...(p?.badges || [])];
  if (p?.isBestseller && !badges.some((b) => /bestseller/i.test(b))) badges.push('Bestseller');
  return {
    id: l.lineId,
    productId: l.productId,
    variantId: l.variantId,
    slug: l.slug || null,
    title: l.title || 'Unavailable item',
    eyebrow: p?.brandLine || '',
    image: l.image || null,
    color: l.color || null,
    size: l.size || null,
    sizeRange: l.sizeRange || null,
    variantLabel: l.variantLabel || '',
    sku: l.sku || null,
    highlights: (p?.highlights || []).slice(0, 2).map((h) => h.label),
    badges,
    personalization: pers ? { lines: pers.lines, text: personalizationText(pers), fee: l.personalizationFee, feeRupees: rupees(l.personalizationFee) } : null,
    qty: l.qty,
    available: l.available ?? 0,
    unitPrice: l.unitPrice ?? 0,
    unitPriceRupees: rupees(l.unitPrice ?? 0),
    originalUnitPrice: l.originalUnitPrice || null,
    lineTotal: l.lineTotal ?? 0,
    lineTotalRupees: rupees(l.lineTotal ?? 0),
    issues: l.issues,
    canCheckout: !l.blocking,
    savedForLater: saved
  };
};

/** Live view of the cart: current prices, stock problems, totals, promo, free-shipping progress. */
const buildView = async (cart, userId) => {
  const settings = await Settings.get();
  const items = cart?.items || [];
  const toRaw = (i) => ({ lineId: String(i._id), productId: i.productId, variantId: i.variantId, quantity: i.qty, personalization: i.personalization });

  const activeRaw = items.filter((i) => !i.savedForLater).map(toRaw);
  const savedRaw = items.filter((i) => i.savedForLater).map(toRaw);
  const [active, saved] = await Promise.all([
    resolveLines(activeRaw, { strict: false, merge: false, settings }),
    resolveLines(savedRaw, { strict: false, merge: false, settings })
  ]);
  const priced = await priceLines(active.lines, { discountCode: cart?.discountCode, userId, strict: false, settings });

  return {
    items: active.lines.map((l) => fmtLine(l, false)),
    saved: saved.lines.map((l) => fmtLine(l, true)),
    summary: priced.breakdown,
    promo: priced.promo,
    canCheckout: active.lines.length > 0 && active.lines.every((l) => !l.blocking),
    itemCount: priced.itemCount,
    savedCount: saved.lines.length
  };
};

/**
 * Add `input.quantity` of a product/variant/engraving combination to the cart.
 * Identical lines are merged. clamp=true (guest-cart merge) trims to available stock instead of failing.
 */
const addItem = async (cart, input, settings, { clamp = false } = {}) => {
  const qty = Number(input.quantity ?? 1);
  if (!Number.isInteger(qty) || qty < 1) throw new OrderError('quantity must be a whole number of 1 or more');

  // validates product / option / engraving / "is it in stock at all"; also gives us the normalised line
  const first = (await resolveLines([{ ...input, quantity: 1 }], { strict: true, settings })).lines[0];
  const key = lineKey(first);
  const existing = cart.items.find((i) => itemKey(i) === key);

  let total = (existing?.qty || 0) + qty;
  if (clamp) total = Math.min(total, first.available);
  else await resolveLines([{ ...input, personalization: first.personalization, quantity: total }], { strict: true, settings });

  if (!existing && cart.items.length >= settings.maxCartLines) throw new OrderError('Your cart is full. Remove something before adding more.');

  if (existing) {
    existing.qty = total;
    existing.savedForLater = false;
  } else {
    cart.items.push({
      productId: first.product._id,
      variantId: first.variant?._id || null,
      qty: total,
      personalization: first.personalization ? { lines: first.personalization.lines } : undefined
    });
  }
};

// GET /api/cart
router.get('/', async (req, res) => {
  try {
    const cart = await Cart.findOne({ userId: req.user._id }).lean();
    res.json(await buildView(cart, req.user._id));
  } catch (err) { handleError(res, err, 'Failed to load cart'); }
});

// POST /api/cart/items  { productId, variantId?, quantity?, personalization?: { lines: [...] } | { text } }
router.post('/items', async (req, res) => {
  try {
    const settings = await Settings.get();
    const { cart } = await mutate(req.user._id, (c) => addItem(c, req.body, settings));
    res.status(201).json(await buildView(cart.toObject(), req.user._id));
  } catch (err) { handleError(res, err, 'Failed to add to cart'); }
});

// PATCH /api/cart/items/:lineId  { quantity?, personalization? }   (quantity 0 removes the line)
router.patch('/items/:lineId', async (req, res) => {
  try {
    const settings = await Settings.get();
    const { cart } = await mutate(req.user._id, async (c) => {
      const line = c.items.id(req.params.lineId);
      if (!line) throw new OrderError('Cart item not found', 404);

      if (req.body.quantity !== undefined) {
        const q = Number(req.body.quantity);
        if (!Number.isInteger(q) || q < 0) throw new OrderError('quantity must be a whole number of 0 or more');
        if (q === 0) { c.items.pull({ _id: line._id }); return; }
        line.qty = q;
      }
      const probe = {
        productId: line.productId, variantId: line.variantId, quantity: line.qty,
        personalization: req.body.personalization !== undefined ? req.body.personalization : line.personalization
      };
      const resolved = (await resolveLines([probe], { strict: true, settings })).lines[0];
      line.personalization = resolved.personalization ? { lines: resolved.personalization.lines } : undefined;

      // changing engraving/option may now equal another line -> merge them
      const dup = c.items.find((i) => String(i._id) !== String(line._id) && itemKey(i) === itemKey(line));
      if (dup) {
        const mergedQty = dup.qty + line.qty;
        await resolveLines([{ ...probe, personalization: resolved.personalization, quantity: mergedQty }], { strict: true, settings });
        dup.qty = mergedQty;
        c.items.pull({ _id: line._id });
      }
    });
    res.json(await buildView(cart.toObject(), req.user._id));
  } catch (err) { handleError(res, err, 'Failed to update cart'); }
});

// DELETE /api/cart/items/:lineId
router.delete('/items/:lineId', async (req, res) => {
  try {
    const { cart } = await mutate(req.user._id, (c) => {
      if (!c.items.id(req.params.lineId)) throw new OrderError('Cart item not found', 404);
      c.items.pull({ _id: req.params.lineId });
    });
    res.json(await buildView(cart.toObject(), req.user._id));
  } catch (err) { handleError(res, err, 'Failed to remove item'); }
});

// POST /api/cart/items/:lineId/save-for-later  |  /move-to-cart
router.post('/items/:lineId/save-for-later', async (req, res) => {
  try {
    const { cart } = await mutate(req.user._id, (c) => {
      const line = c.items.id(req.params.lineId);
      if (!line) throw new OrderError('Cart item not found', 404);
      line.savedForLater = true;
    });
    res.json(await buildView(cart.toObject(), req.user._id));
  } catch (err) { handleError(res, err, 'Failed to save item'); }
});

router.post('/items/:lineId/move-to-cart', async (req, res) => {
  try {
    const settings = await Settings.get();
    const { cart } = await mutate(req.user._id, async (c) => {
      const line = c.items.id(req.params.lineId);
      if (!line) throw new OrderError('Cart item not found', 404);
      await resolveLines([{ productId: line.productId, variantId: line.variantId, quantity: line.qty, personalization: line.personalization }], { strict: true, settings });
      line.savedForLater = false;
    });
    res.json(await buildView(cart.toObject(), req.user._id));
  } catch (err) { handleError(res, err, 'Failed to move item'); }
});

// POST /api/cart/promo  { code }   |   DELETE /api/cart/promo
router.post('/promo', async (req, res) => {
  try {
    const code = String(req.body.code || '').trim();
    if (!code) return res.status(400).json({ error: 'Enter a promo code' });
    const settings = await Settings.get();
    const { cart } = await mutate(req.user._id, async (c) => {
      const raws = c.items.filter((i) => !i.savedForLater).map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.qty, personalization: i.personalization }));
      const { lines } = await resolveLines(raws, { strict: false, merge: true, settings });
      const priced = await priceLines(lines, { discountCode: code, userId: req.user._id, strict: true, settings }); // throws with the reason if invalid
      c.discountCode = priced.discountDoc.code;
    });
    res.json(await buildView(cart.toObject(), req.user._id));
  } catch (err) { handleError(res, err, 'Failed to apply promo code'); }
});

router.delete('/promo', async (req, res) => {
  try {
    const { cart } = await mutate(req.user._id, (c) => { c.discountCode = undefined; });
    res.json(await buildView(cart.toObject(), req.user._id));
  } catch (err) { handleError(res, err, 'Failed to remove promo code'); }
});

// DELETE /api/cart  (empty everything)
router.delete('/', async (req, res) => {
  try {
    const { cart } = await mutate(req.user._id, (c) => { c.items = []; c.discountCode = undefined; });
    res.json(await buildView(cart.toObject(), req.user._id));
  } catch (err) { handleError(res, err, 'Failed to clear cart'); }
});

// POST /api/cart/merge  { items: [{ productId, variantId?, quantity, personalization? }], discountCode? }
// Call once after login to bring the browser's guest cart into the account. Never fails the whole request:
// lines that can't be added are returned in `skipped`, over-stock quantities are trimmed.
router.post('/merge', async (req, res) => {
  try {
    const incoming = Array.isArray(req.body.items) ? req.body.items.slice(0, 50) : [];
    const settings = await Settings.get();
    const skipped = [];
    const { cart } = await mutate(req.user._id, async (c) => {
      skipped.length = 0;
      for (const it of incoming) {
        try { await addItem(c, it, settings, { clamp: true }); }
        catch (e) {
          if (!(e instanceof OrderError)) throw e;
          skipped.push({ productId: it?.productId, reason: e.message });
        }
      }
      if (req.body.discountCode && !c.discountCode) {
        try {
          const raws = c.items.filter((i) => !i.savedForLater).map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.qty, personalization: i.personalization }));
          const { lines } = await resolveLines(raws, { strict: false, merge: true, settings });
          const priced = await priceLines(lines, { discountCode: req.body.discountCode, userId: req.user._id, strict: true, settings });
          c.discountCode = priced.discountDoc.code;
        } catch (e) { if (!(e instanceof OrderError)) throw e; }
      }
    });
    res.json({ ...(await buildView(cart.toObject(), req.user._id)), skipped });
  } catch (err) { handleError(res, err, 'Failed to merge cart'); }
});

// GET /api/cart/recommendations?limit=4  -> "Complete Your Pet's Set"
router.get('/recommendations', async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 4, 1), 12);
    const cart = await Cart.findOne({ userId: req.user._id }).lean();
    const inCart = [...new Set((cart?.items || []).map((i) => String(i.productId)))];
    const base = { isActive: { $ne: false }, category: { $type: 'objectId' } };

    const owners = inCart.length ? await Product.find({ _id: { $in: inCart } }).select('relatedProducts petType').lean() : [];
    const manual = [...new Set(owners.flatMap((o) => (o.relatedProducts || []).map(String)))].filter((id) => !inCart.includes(id));

    let picks = manual.length
      ? await Product.find({ ...base, _id: { $in: manual } }).populate(POP).limit(limit).lean()
      : [];
    if (picks.length < limit) {
      const exclude = [...inCart, ...picks.map((p) => String(p._id))];
      const pets = [...new Set(owners.map((o) => String(o.petType)))];
      const more = await Product.find({ ...base, _id: { $nin: exclude }, ...(pets.length ? { petType: { $in: pets } } : {}), inventory: { $gt: 0 } })
        .sort({ soldCount: -1, rating: -1, _id: -1 }).limit(limit - picks.length).populate(POP).lean();
      picks = picks.concat(more);
    }
    res.json({ items: picks.map(formatProduct) });
  } catch (err) { handleError(res, err, 'Failed to load recommendations'); }
});

export default router;
