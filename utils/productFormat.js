import { NEW_ARRIVAL_DAYS } from '../models/Product.js';
import { stockStatus, computeShipping } from './availability.js';
import { variantLabelOf } from './orderPricing.js';

const rupees = (paise) => (paise / 100).toFixed(2);
const discountPct = (orig, price) => (orig > price ? Math.round(((orig - price) / orig) * 100) : 0);

/**
 * Card-sized product for lists (grids, search, wishlist, recommendations).
 * Adds the computed fields the storefront needs to a plain (.lean()) object, which has no Mongoose virtuals,
 * and drops the heavy page-only fields (sections, full variants, …).
 */
export const formatProduct = (p) => {
  if (!p) return p;
  const {
    searchText, legacyCategory, __v, variants, sections, highlights, relatedProducts,
    ratingCounts, personalization, ...rest
  } = p;

  const active = (variants || []).filter((v) => v.isActive !== false);
  const prices = active.map((v) => v.price ?? p.price);
  const minPrice = prices.length ? Math.min(...prices) : p.price;
  const onSale = p.originalPrice > p.price;
  const swatches = [];
  for (const v of active) {
    if (v.color?.name && !swatches.some((s) => s.name === v.color.name)) swatches.push({ name: v.color.name, hex: v.color.hex || null });
  }

  return {
    ...rest,
    colors: p.colors?.length ? p.colors : p.color ? [p.color] : [],
    sizes: p.sizes?.length ? p.sizes : p.size ? [p.size] : [],
    priceRupees: rupees(p.price),
    originalPriceRupees: p.originalPrice ? rupees(p.originalPrice) : null,
    hasVariants: active.length > 0,
    variantCount: active.length,
    swatches,                                         // for colour dots on cards
    priceFrom: minPrice < p.price ? minPrice : null,  // "From ₹X" when an option is cheaper than the headline price
    personalizable: !!personalization?.enabled,
    inStock: p.inventory > 0,
    lowStock: p.inventory > 0 && p.inventory <= 5,
    discountPercent: discountPct(p.originalPrice, p.price),
    saveAmount: onSale ? p.originalPrice - p.price : 0,
    isNewArrival: !!p.createdAt && Date.now() - new Date(p.createdAt).getTime() < NEW_ARRIVAL_DAYS * 86400000
  };
};

export const formatVariant = (v, p, settings) => {
  const price = v.price ?? p.price;
  const orig = v.originalPrice ?? p.originalPrice ?? 0;
  const st = stockStatus(v.inventory);
  const image = (v.imagePublicId && p.images?.find((i) => i.publicId === v.imagePublicId)?.url) || null;
  return {
    id: v._id,
    sku: v.sku,
    label: variantLabelOf(v),
    color: v.color?.name ? { name: v.color.name, hex: v.color.hex || null } : null,
    size: v.size?.label ? { label: v.size.label, range: v.size.range || null } : null,
    price,
    priceRupees: rupees(price),
    originalPrice: orig > price ? orig : null,
    discountPercent: discountPct(orig, price),
    saveAmount: orig > price ? orig - price : 0,
    inventory: v.inventory,
    available: Math.max(0, Math.min(v.inventory, settings.maxQtyPerItem)),
    inStock: v.inventory > 0,
    canJoinWaitlist: !(v.inventory > 0),      // out of stock -> show "Notify me" (POST /api/waitlist)
    lowStock: st.status === 'low_stock',
    stockStatus: st.status,
    stockMessage: st.message,
    imagePublicId: v.imagePublicId || null,
    image
  };
};

export const ratingSummary = (p) => {
  const counts = p.ratingCounts?.length === 5 ? p.ratingCounts : [0, 0, 0, 0, 0];
  const total = counts.reduce((a, b) => a + b, 0);
  const breakdown = {};
  for (let star = 5; star >= 1; star--) {
    const count = counts[star - 1];
    breakdown[star] = { count, percent: total ? Math.round((count / total) * 100) : 0 };
  }
  return { average: p.rating || 0, count: p.reviewCount || 0, breakdown };
};

/**
 * Everything the product page needs: card fields + variants, options (swatches/size chips),
 * content sections, engraving rules, rating summary and dispatch/stock messaging.
 */
export const formatProductDetail = (p, settings, now = new Date()) => {
  const base = formatProduct(p);
  const active = (p.variants || []).filter((v) => v.isActive !== false);
  const variants = active.map((v) => formatVariant(v, p, settings));
  const def = variants.find((v) => v.inStock) || variants[0] || null;

  const colors = [];
  const sizes = [];
  for (const v of variants) {
    if (v.color && !colors.some((c) => c.name === v.color.name)) colors.push({ ...v.color, image: v.image });
    if (v.size && !sizes.some((s) => s.label === v.size.label)) sizes.push(v.size);
  }

  const pc = p.personalization || {};
  const st = stockStatus(def ? def.inventory : p.inventory);

  return {
    ...base,
    brandLine: p.brandLine || '',
    shortDescription: p.shortDescription || '',
    highlights: p.highlights || [],
    sections: p.sections || [],
    variants,
    options: { colors, sizes },
    defaultVariantId: def?.id || null,
    personalization: pc.enabled
      ? {
          enabled: true, label: pc.label, maxLines: pc.maxLines, maxCharsPerLine: pc.maxCharsPerLine,
          required: !!pc.required, instructions: pc.instructions || '',
          fee: pc.fee || 0, feeRupees: rupees(pc.fee || 0)
        }
      : { enabled: false },
    ratingSummary: ratingSummary(p),   // { average, count, breakdown: { 5: { count, percent }, … } }  (`rating` stays the plain number, as on cards)
    availability: { status: st.status, message: st.message },
    canJoinWaitlist: !variants.length && !(p.inventory > 0),   // simple products; variant products use each variant's flag
    shipping: computeShipping(settings, now)
  };
};
