import express from 'express';
import Product from '../models/Product.js';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import Collection from '../models/Collection.js';
import SearchLog from '../models/SearchLog.js';
import Settings from '../models/Settings.js';
import { MIGRATED } from '../utils/productQuery.js';
import { formatProduct } from '../utils/productFormat.js';
import { liveFilter } from '../utils/content.js';
import { normalizeTerm, escapeRegex } from '../utils/searchText.js';
import { memo } from '../utils/cache.js';

/** Search helpers for the header search box. Mounted at /api/search. */
const router = express.Router();

/** Top searches: admin-pinned terms first, then what shoppers actually search for (only terms that found something). */
export const getPopular = (limit = 8) => memo(`search:popular:${limit}`, 300_000, async () => {
  const settings = await Settings.get();
  const pinned = (settings.popularSearches || []).map((t) => t.trim()).filter(Boolean);
  const since = new Date(Date.now() - 30 * 86400000);
  const logged = await SearchLog.find({ results: { $gt: 0 }, lastAt: { $gte: since } }).sort({ count: -1, lastAt: -1 }).limit(limit * 2).lean();

  const seen = new Set();
  const terms = [];
  for (const t of [...pinned, ...logged.map((l) => l.term)]) {
    const k = t.toLowerCase();
    if (!seen.has(k)) { seen.add(k); terms.push(t); }
  }
  return terms.slice(0, limit);
});

// GET /api/search/popular?limit=8  -> { terms: ["Cat Collars", "Dog Toys", …] }
router.get('/popular', async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 8, 1), 20);
    res.json({ terms: await getPopular(limit) });
  } catch (err) {
    console.error('Popular searches error:', err);
    res.status(500).json({ error: 'Failed to load popular searches' });
  }
});

/**
 * GET /api/search/suggest?q=col&limit=5
 * Type-ahead: product matches (title/tag words starting with q) + matching animals, categories and collections.
 * With no/too-short q it returns just the popular searches (what to show when the box is focused but empty).
 */
router.get('/suggest', async (req, res) => {
  try {
    const q = normalizeTerm(req.query.q);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 5, 1), 10);
    if (!q) return res.json({ query: String(req.query.q || ''), products: [], matches: [], popular: await getPopular(8) });

    const rx = new RegExp('\\b' + escapeRegex(q).replace(/\s+/g, '\\s+'), 'i');
    const [products, pets, cats, cols] = await Promise.all([
      Product.find({ isActive: { $ne: false }, ...MIGRATED, $or: [{ title: rx }, { tags: rx }, { searchText: rx }] })
        .select('title slug images price originalPrice inventory petType category subcategory createdAt isBestseller')
        .sort({ soldCount: -1, rating: -1 }).limit(limit)
        .populate([{ path: 'petType', select: 'name slug' }, { path: 'category', select: 'name slug' }]).lean(),
      PetType.find({ isActive: true, name: rx }).select('name slug').limit(3).lean(),
      Category.find({ isActive: true, name: rx }).select('name slug parent petType').populate('petType', 'name slug').limit(6).lean(),
      Collection.find({ ...liveFilter(), name: rx }).select('name slug').limit(3).lean()
    ]);

    const matches = [
      ...pets.map((p) => ({ type: 'pet', name: p.name, slug: p.slug, pet: p.slug, label: p.name })),
      ...cats.map((c) => ({
        type: c.parent ? 'subcategory' : 'category', name: c.name, slug: c.slug, pet: c.petType?.slug || null,
        label: `${c.petType?.name || ''} › ${c.name}`.replace(/^ › /, '')
      })),
      ...cols.map((c) => ({ type: 'collection', name: c.name, slug: c.slug, pet: null, label: c.name }))
    ].slice(0, 6);

    res.json({
      query: q,
      products: products.map((p) => {
        const f = formatProduct(p);
        return {
          _id: f._id, title: f.title, slug: f.slug, image: f.images?.[0]?.url || null,
          price: f.price, priceRupees: f.priceRupees, originalPrice: f.originalPrice || null, discountPercent: f.discountPercent,
          inStock: f.inStock, petType: f.petType, category: f.category
        };
      }),
      matches
    });
  } catch (err) {
    console.error('Search suggest error:', err);
    res.status(500).json({ error: 'Search is unavailable right now' });
  }
});

export default router;
