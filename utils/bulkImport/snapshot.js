import PetType from '../../models/PetType.js';
import Category from '../../models/Category.js';
import Product from '../../models/Product.js';
import { SHEET_KEYS } from './columns.js';
import { splitList } from './text.js';

/** product codes and variant SKUs mentioned in the parsed sheets (so we only load what we need) */
export const extractKeys = (sheets) => {
  const codes = new Set();
  const skus = new Set();
  for (const kind of ['products', 'variants']) {
    for (const { cells } of sheets[kind]?.rows || []) {
      const c = String(cells.product_code || '').trim().toUpperCase();
      if (c) codes.add(c);
      for (const r of splitList(cells.related_codes)) codes.add(r.toUpperCase());
      const s = String(cells.variant_sku || '').trim().toUpperCase();
      if (s) skus.add(s);
    }
  }
  return { codes: [...codes], skus: [...skus] };
};

/**
 * Everything the validator needs to know about what already exists. Read-only.
 * Shape (also used by the unit tests with fake data):
 *   animals[], categories[], productsByCode Map, skuOwner Map(sku -> owner code), titles Map(categoryId -> Map(lowerTitle -> {code,title}))
 */
export async function loadSnapshot(sheets) {
  const { codes, skus } = extractKeys(sheets);
  const [animals, categories] = await Promise.all([PetType.find().lean(), Category.find().lean()]);

  const productsByCode = new Map();
  if (codes.length) {
    for (const p of await Product.find({ productCode: { $in: codes } }).lean()) productsByCode.set(p.productCode, p);
  }

  // codes of the products already linked to the ones in this file, for the before -> after view
  const relatedCodeById = new Map();
  const relatedIds = [...productsByCode.values()].flatMap((p) => p.relatedProducts || []);
  if (relatedIds.length) {
    for (const p of await Product.find({ _id: { $in: relatedIds } }).select('productCode').lean()) relatedCodeById.set(String(p._id), p.productCode || '');
  }

  const skuOwner = new Map();
  if (skus.length) {
    const owners = await Product.find({ 'variants.sku': { $in: skus } }).select('productCode variants.sku').lean();
    for (const p of owners) for (const v of p.variants || []) if (skus.includes(v.sku)) skuOwner.set(v.sku, p.productCode || String(p._id));
  }

  const titles = new Map();
  for (const p of await Product.find({}).select('title productCode category').lean()) {
    const k = String(p.category);
    if (!titles.has(k)) titles.set(k, new Map());
    titles.get(k).set(String(p.title).toLowerCase(), { code: p.productCode || '', title: p.title });
  }
  return { animals, categories, productsByCode, relatedCodeById, skuOwner, titles };
}
