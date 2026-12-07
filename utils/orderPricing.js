import mongoose from 'mongoose';
import Product from '../models/Product.js';
import Discount from '../models/Discount.js';
import TaxConfig from '../models/TaxConfig.js';
import Settings from '../models/Settings.js';
import Order from '../models/Order.js';
import { OrderError } from './errors.js';
import { normalizePersonalization } from './personalization.js';

export { OrderError };

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));

/** Two lines are "the same" when product, option and engraving text all match. */
export const lineKey = (l) =>
  `${l.productId}|${l.variantId || ''}|${(l.personalization?.lines || []).join('\u0001')}`;

export const variantLabelOf = (v) => {
  if (!v) return '';
  const size = v.size?.label ? `${v.size.label}${v.size.range ? ` (${v.size.range})` : ''}` : '';
  return [v.color?.name, size].filter(Boolean).join(' / ');
};

/**
 * Turns raw {productId, variantId?, quantity, personalization?} lines into fully-resolved lines
 * (live price, stock, labels, image) and checks them.
 *
 *  strict=true   -> throws OrderError on the first problem (checkout / quote)
 *  strict=false  -> never throws; problems are listed in line.issues and line.blocking=true (cart view)
 *  merge=true    -> identical lines are combined (checkout). merge=false keeps each cart line separate.
 *
 * Never trusts a price from the client.
 */
export const resolveLines = async (items, { strict = true, merge = true, settings } = {}) => {
  settings = settings || (await Settings.get());

  if (!Array.isArray(items) || items.length === 0) {
    if (strict) throw new OrderError('Order must contain at least one item');
    return { lines: [], settings };
  }

  // ---- 1. shape ----
  const raws = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {};
    const qty = Number(it.quantity ?? it.qty);
    if (!it.productId || !Number.isInteger(qty) || qty < 1) {
      if (strict) throw new OrderError(`Item ${i + 1}: valid productId and whole-number quantity required`);
      continue;
    }
    if (!isId(it.productId)) {
      if (strict) throw new OrderError(`Item ${i + 1}: invalid product ID format`);
      continue;
    }
    if (it.variantId && !isId(it.variantId)) {
      if (strict) throw new OrderError(`Item ${i + 1}: invalid variant ID format`);
      continue;
    }
    raws.push({
      lineId: it.lineId || it._id || null,
      productId: String(it.productId),
      variantId: it.variantId ? String(it.variantId) : null,
      qty,
      personalization: it.personalization
    });
  }

  const ids = [...new Set(raws.map((r) => r.productId))];
  const products = ids.length ? await Product.find({ _id: { $in: ids } }).lean() : [];
  const byId = new Map(products.map((p) => [String(p._id), p]));

  // ---- 2. resolve each line ----
  let lines = [];
  for (const raw of raws) {
    const line = {
      lineId: raw.lineId, productId: raw.productId, variantId: null, qty: raw.qty,
      personalization: null, issues: [], product: null, variant: null
    };
    const fail = (code, message, status = 400, extra = {}) => {
      if (strict) throw new OrderError(message, status);
      line.issues.push({ code, message, ...extra });
    };

    const product = byId.get(raw.productId);
    if (!product) {
      fail('not_found', 'One or more products were not found', 404);
      lines.push(line);
      continue;
    }
    line.product = product;
    line.title = product.title;
    line.slug = product.slug;

    const migrated = product.category instanceof mongoose.Types.ObjectId;
    if (product.isActive === false || !migrated) fail('unavailable', `'${product.title}' is no longer available`);

    const activeVariants = (product.variants || []).filter((v) => v.isActive !== false);
    if (activeVariants.length) {
      if (!raw.variantId) {
        fail('variant_required', `Please choose options (colour/size) for '${product.title}'`);
      } else {
        const v = (product.variants || []).find((x) => String(x._id) === raw.variantId);
        if (!v || v.isActive === false) fail('variant_unavailable', `That option of '${product.title}' is no longer available`);
        else { line.variant = v; line.variantId = String(v._id); }
      }
    } else if (raw.variantId) {
      // the product has no (active) options, so a variant id can only be stale or wrong
      fail('variant_unavailable', `That option of '${product.title}' is no longer available`);
    }

    try {
      line.personalization = normalizePersonalization(product, raw.personalization);
    } catch (e) {
      if (!(e instanceof OrderError)) throw e;
      fail('personalization', e.message);
    }

    // price / labels (computed even if the line has issues, so the cart can still display it)
    const v = line.variant;
    const base = v?.price ?? product.price;
    const orig = v?.originalPrice ?? product.originalPrice ?? 0;
    const fee = line.personalization ? product.personalization?.fee || 0 : 0;
    line.personalizationFee = fee;
    line.unitPrice = base + fee;
    line.originalUnitPrice = orig > base ? orig + fee : null;
    line.sku = v?.sku || null;
    line.color = v?.color?.name || product.color || null;
    line.size = v?.size?.label || product.size || null;
    line.sizeRange = v?.size?.range || null;
    line.variantLabel = variantLabelOf(v);
    line.image =
      (v?.imagePublicId && product.images?.find((i) => i.publicId === v.imagePublicId)?.url) ||
      product.images?.[0]?.url || null;
    line.dimensions = product.dimensions || { length: 10, breadth: 10, height: 10, weight: 0.5 };
    lines.push(line);
  }

  // ---- 3. merge identical lines (checkout) ----
  if (merge) {
    const merged = new Map();
    for (const l of lines) {
      const k = lineKey(l);
      if (merged.has(k)) merged.get(k).qty += l.qty;
      else merged.set(k, l);
    }
    lines = [...merged.values()];
  }

  // ---- 4. stock: lines of the same product+option share one pool ----
  const need = new Map();
  for (const l of lines) {
    if (!l.product) continue;
    const k = `${l.productId}|${l.variantId || ''}`;
    need.set(k, (need.get(k) || 0) + l.qty);
  }
  for (const l of lines) {
    if (!l.product) continue;
    const stock = l.variant ? l.variant.inventory : l.product.inventory;
    const total = need.get(`${l.productId}|${l.variantId || ''}`);
    l.available = Math.max(0, Math.min(stock, settings.maxQtyPerItem));
    const fail = (code, message, extra) => {
      if (strict) throw new OrderError(message);
      l.issues.push({ code, message, ...extra });
    };
    if (total > settings.maxQtyPerItem) {
      fail('max_qty', `You can order at most ${settings.maxQtyPerItem} of '${l.title}'`, { available: l.available });
    }
    if (stock <= 0) {
      fail('out_of_stock', `'${l.title}' is out of stock.`, { available: 0 });
    } else if (total > stock) {
      fail('insufficient_stock', `Insufficient stock for '${l.title}'. Only ${stock} available.`, { available: stock });
    }
  }

  for (const l of lines) {
    l.blocking = l.issues.length > 0;
    l.lineTotal = (l.unitPrice || 0) * l.qty;
  }
  return { lines, settings };
};

const evaluateDiscount = async (code, subtotal, userId) => {
  const doc = await Discount.findOne({ code: String(code).trim().toUpperCase() });
  if (!doc || !doc.active) throw new OrderError('Invalid or inactive discount code');
  if (!doc.isValid()) throw new OrderError('Discount code is expired or its usage limit has been reached');
  if (doc.minOrderValue && subtotal < doc.minOrderValue) {
    throw new OrderError(`Minimum order value of ₹${(doc.minOrderValue / 100).toFixed(2)} not met for this discount`);
  }
  if (doc.firstTimeOnly) {
    const prior = await Order.exists({ userId, status: { $ne: 'cancelled' } });
    if (prior) throw new OrderError('This discount is only for first-time customers');
  }
  return { doc, amount: doc.calculateDiscount(subtotal) };
};

/**
 * Totals for a set of resolved lines: discount, tax, shipping, savings, free-shipping progress.
 * Lines with issues are left out of the maths. strict=true throws on a bad discount code or empty total;
 * strict=false reports the discount problem in `promo` instead.
 */
export const priceLines = async (lines, { discountCode, userId, strict = true, settings } = {}) => {
  settings = settings || (await Settings.get());
  const valid = lines.filter((l) => !l.blocking);
  const subtotal = valid.reduce((n, l) => n + l.lineTotal, 0);
  const itemCount = valid.reduce((n, l) => n + l.qty, 0);

  let discount = 0;
  let discountDoc = null;
  let promo = discountCode ? { code: String(discountCode).toUpperCase(), applied: false, message: '' } : null;
  if (discountCode && subtotal > 0) {
    try {
      const r = await evaluateDiscount(discountCode, subtotal, userId);
      discountDoc = r.doc;
      discount = r.amount;
      promo = {
        code: r.doc.code, applied: true, discount,
        message: `${r.doc.code} applied${r.doc.description ? ` (${r.doc.description})` : ''}`
      };
    } catch (e) {
      if (!(e instanceof OrderError) || strict) throw e;
      promo.message = e.message;
    }
  } else if (discountCode && subtotal === 0 && strict) {
    throw new OrderError('Invalid or inactive discount code');
  }

  const taxConfig = await TaxConfig.findOne({ isActive: true }).lean();
  const afterDiscount = subtotal - discount;
  const tax = taxConfig ? Math.round((afterDiscount * taxConfig.rate) / 100) : 0;
  const shippingCost = subtotal === 0 ? 0 : afterDiscount >= settings.freeShippingThreshold ? 0 : settings.flatShippingRate;
  const amount = afterDiscount + tax + shippingCost;

  if (strict && amount <= 0) throw new OrderError('Order total must be greater than 0');

  const saleSavings = valid.reduce((n, l) => n + (l.originalUnitPrice ? (l.originalUnitPrice - l.unitPrice) * l.qty : 0), 0);
  const threshold = settings.freeShippingThreshold;

  return {
    subtotal, discount, discountDoc, promo, tax, shippingCost, amount, itemCount,
    savings: discount + saleSavings,
    freeShippingThreshold: threshold,
    breakdown: {
      subtotal,
      discount,
      tax,
      shippingCost,
      total: amount,
      savings: discount + saleSavings,
      itemCount,
      freeShippingThreshold: threshold,
      amountToFreeShipping: Math.max(0, threshold - afterDiscount),
      qualifiesForFreeShipping: subtotal > 0 && afterDiscount >= threshold,
      freeShippingProgress: threshold > 0 ? Math.min(100, Math.round((afterDiscount / threshold) * 100)) : 100,
      subtotalRupees: (subtotal / 100).toFixed(2),
      totalRupees: (amount / 100).toFixed(2)
    }
  };
};

/**
 * Strict pricing for checkout and /quote. Same contract as before, now variant + engraving aware.
 * No side effects (no stock or discount counters are touched).
 */
export const priceOrder = async ({ items, discountCode, userId }) => {
  const settings = await Settings.get();
  const { lines } = await resolveLines(items, { strict: true, merge: true, settings });
  const priced = await priceLines(lines, { discountCode, userId, strict: true, settings });

  const orderItems = lines.map((l) => ({
    productId: l.product._id,
    variantId: l.variant?._id,
    sku: l.sku || undefined,
    variantLabel: l.variantLabel || undefined,
    color: l.color || undefined,
    size: l.size || undefined,
    slug: l.slug,
    image: l.image || undefined,
    title: l.title,
    price: l.unitPrice,
    originalPrice: l.originalUnitPrice || undefined,
    personalizationFee: l.personalizationFee || 0,
    personalization: l.personalization ? { lines: l.personalization.lines } : undefined,
    qty: l.qty,
    dimensions: l.dimensions
  }));

  return { orderItems, lines, ...priced };
};
