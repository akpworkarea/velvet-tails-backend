import express from 'express';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import { formatProduct, formatProductDetail } from '../utils/productFormat.js';
import { getSettingsCached } from '../utils/settingsCache.js';
import { memo } from '../utils/cache.js';
import { runProductQuery, POP, MIGRATED } from '../utils/productQuery.js';
import SearchLog from '../models/SearchLog.js';
import { normalizeTerm, didYouMean } from '../utils/searchText.js';

const router = express.Router();
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(v);

/* ------------------------------------------------------------------- routes */
/**
 * GET /api/products
 *
 * Filters (all optional, lists are comma-separated):
 *   pet=dogs,cats   category=cat-accessories   subcategory=cat-collars   group=toys
 *   q=text          lifeStage=adult            material=Organic Cotton    size=Small  color=Black
 *   tag=gift-sets   badge=bestseller,new,sale  availability=in_stock      featured=true
 *   minPrice / maxPrice (paise)
 * Paging/sort:  page=1  limit=20 (max 100)  sort=featured|newest|price_asc|price_desc|bestselling|rating|relevance
 * Facet counts: facets=all  or  facets=category,material,price   (omit for none)
 *
 * -> { items, total, page, limit, totalPages, hasMore, facets? }
 */
router.get('/', async (req, res) => {
  try {
    const key = 'products:' + JSON.stringify(Object.entries(req.query).sort());
    const payload = await memo(key, 10_000, () => runProductQuery(req.query));

    // Search extras (first page of a text search only)
    const term = req.query.q && (parseInt(req.query.page) || 1) === 1 ? normalizeTerm(req.query.q) : null;
    if (term) {
      // feeds "Popular searches"; never blocks or fails the request
      SearchLog.updateOne({ term }, { $inc: { count: 1 }, $set: { results: payload.total, lastAt: new Date() } }, { upsert: true })
        .catch((e) => console.error('Search log failed (non-critical):', e.message));

      if (payload.total === 0) {
        // "colar" -> "collar": only suggested when the corrected search really finds products
        const corrected = await didYouMean(req.query.q);
        if (corrected && (await Product.countDocuments({ $text: { $search: corrected }, isActive: { $ne: false }, ...MIGRATED })) > 0) {
          return res.json({ ...payload, didYouMean: corrected });
        }
      }
    }
    res.json(payload);
  } catch (err) {
    console.error('Get products error:', err);
    res.status(500).json({ error: 'Failed to fetch products. Please try again.' });
  }
});

// Back-compat: flat list of top-level category names. New clients should use GET /api/catalog/menu.
router.get('/categories', async (req, res) => {
  try {
    const cats = await Category.find({ parent: null, isActive: true })
      .select('name slug petType').populate('petType', 'name slug').sort({ sortOrder: 1, name: 1 }).lean();
    res.json({
      categories: [...new Set(cats.map((c) => c.name))],
      items: cats.map((c) => ({ id: c._id, name: c.name, slug: c.slug, petType: c.petType }))
    });
  } catch (err) {
    console.error('Get categories error:', err);
    res.status(500).json({ error: 'Failed to fetch categories. Please try again.' });
  }
});

const findByIdOrSlug = (key) =>
  Product.findOne({ ...(isId(key) ? { _id: key } : { slug: key }), ...MIGRATED }).populate(POP).lean();

// GET /api/products/:idOrSlug
router.get('/:idOrSlug', async (req, res) => {
  try {
    const p = await findByIdOrSlug(req.params.idOrSlug);
    if (!p || p.isActive === false) return res.status(404).json({ error: 'Product not found' });

    // Breadcrumb: Home > Cats > Cat Accessories > Cat Collars > <product>
    const breadcrumb = [
      p.petType && { type: 'pet', label: p.petType.name, pet: p.petType.slug },
      p.category && { type: 'category', label: p.category.name, pet: p.petType?.slug, category: p.category.slug },
      p.subcategory && { type: 'subcategory', label: p.subcategory.name, pet: p.petType?.slug, category: p.subcategory.slug }
    ].filter(Boolean);

    const settings = await getSettingsCached();
    res.json({ product: formatProductDetail(p, settings), breadcrumb });
  } catch (err) {
    console.error('Get product error:', err);
    res.status(500).json({ error: 'Failed to fetch product. Please try again.' });
  }
});

// GET /api/products/:idOrSlug/related?limit=8  -> "Complete the look" / "You may also like" fallback
router.get('/:idOrSlug/related', async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 8, 1), 24);
    const p = await findByIdOrSlug(req.params.idOrSlug);
    if (!p || p.isActive === false) return res.status(404).json({ error: 'Product not found' });

    const base = { isActive: { $ne: false }, ...MIGRATED };
    const order = { soldCount: -1, rating: -1, _id: -1 };
    let items = [];

    // 1. hand-picked "Complete the look" products, in the admin's order
    if (p.relatedProducts?.length) {
      const picked = await Product.find({ ...base, _id: { $in: p.relatedProducts } }).populate(POP).lean();
      const pos = new Map(p.relatedProducts.map((id, i) => [String(id), i]));
      items = picked.sort((a, b) => pos.get(String(a._id)) - pos.get(String(b._id))).slice(0, limit);
    }
    // 2. same subcategory, 3. same category – best sellers first
    const fill = async (extra) => {
      if (items.length >= limit) return;
      const have = [p._id, ...items.map((i) => i._id)];
      const more = await Product.find({ ...base, ...extra, _id: { $nin: have } }).sort(order).limit(limit - items.length).populate(POP).lean();
      items = items.concat(more);
    };
    if (p.subcategory) await fill({ subcategory: p.subcategory._id });
    if (p.category) await fill({ category: p.category._id });
    res.json({ items: items.map(formatProduct) });
  } catch (err) {
    console.error('Related products error:', err);
    res.status(500).json({ error: 'Failed to fetch related products.' });
  }
});

export default router;
