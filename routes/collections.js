import express from 'express';
import Collection from '../models/Collection.js';
import { runProductQuery } from '../utils/productQuery.js';
import { collectionScope, collectionProductCount } from '../utils/collectionQuery.js';
import { liveFilter, presentCollection } from '../utils/content.js';
import { memo } from '../utils/cache.js';

/** Public collections. Mounted at /api/collections. */
const router = express.Router();

// GET /api/collections?menu=true&home=true
router.get('/', async (req, res) => {
  try {
    const key = `collections:list:${req.query.menu || ''}:${req.query.home || ''}`;
    const body = await memo(key, 60_000, async () => {
      const filter = liveFilter();
      if (req.query.menu === 'true') filter.showInMenu = true;
      if (req.query.home === 'true') filter.showOnHome = true;
      const cols = await Collection.find(filter).sort({ sortOrder: 1, name: 1 }).lean();
      const counts = await Promise.all(cols.map(collectionProductCount));
      return { collections: cols.map((c, i) => presentCollection(c, counts[i])) };
    });
    res.json(body);
  } catch (err) {
    console.error('List collections error:', err);
    res.status(500).json({ error: 'Failed to load collections' });
  }
});

/**
 * GET /api/collections/:slug  – header + products. Takes the same query string as /api/products
 * (filters, sort, page, limit, facets) applied INSIDE the collection.
 * Manual collections default to the admin's order (sort=manual).
 */
router.get('/:slug', async (req, res) => {
  try {
    const key = `collections:page:${req.params.slug}:` + JSON.stringify(Object.entries(req.query).sort());
    const body = await memo(key, 10_000, async () => {
      const col = await Collection.findOne({ ...liveFilter(), slug: req.params.slug.toLowerCase() }).lean();
      if (!col) return null;
      const scope = await collectionScope(col);
      const listing = await runProductQuery(req.query, { ...scope, defaultSort: col.type === 'manual' ? 'manual' : 'featured' });
      return { collection: presentCollection(col, listing.total), ...listing };
    });
    if (!body) return res.status(404).json({ error: 'Collection not found' });
    res.json(body);
  } catch (err) {
    console.error('Get collection error:', err);
    res.status(500).json({ error: 'Failed to load collection' });
  }
});

export default router;
