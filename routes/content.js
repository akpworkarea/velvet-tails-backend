import express from 'express';
import Banner, { PLACEMENTS } from '../models/Banner.js';
import Collection from '../models/Collection.js';
import Review from '../models/Review.js';
import Product from '../models/Product.js';
import Settings from '../models/Settings.js';
import { runProductQuery } from '../utils/productQuery.js';
import { collectionProductCount } from '../utils/collectionQuery.js';
import { liveFilter, presentBanner, presentCollection } from '../utils/content.js';
import { publicName } from '../utils/reviews.js';
import { memo } from '../utils/cache.js';

/** Storefront content. Mounted at /api/content. */
const router = express.Router();

const liveBanners = (settings, placements) =>
  Banner.find({ ...liveFilter(), placement: { $in: placements } }).sort({ sortOrder: 1, createdAt: -1 }).lean()
    .then((rows) => rows.map((b) => presentBanner(b, settings)));

const pickBestsellers = async (n) => {
  const flagged = await runProductQuery({ badge: 'bestseller', sort: 'bestselling', limit: n });
  if (flagged.items.length >= n) return flagged.items;
  const more = await runProductQuery({ sort: 'bestselling', limit: n + flagged.items.length });
  const have = new Set(flagged.items.map((i) => String(i._id)));
  return flagged.items.concat(more.items.filter((i) => !have.has(String(i._id)))).slice(0, n);
};

const pickNewArrivals = async (n) => {
  const fresh = await runProductQuery({ badge: 'new', sort: 'newest', limit: n });
  return fresh.items.length ? fresh.items : (await runProductQuery({ sort: 'newest', limit: n })).items;
};

const pickTestimonials = async (n) => {
  const settings = await Settings.get();
  const filter = { status: 'approved', rating: { $gte: 4 }, body: { $regex: /^[\s\S]{40,400}$/ } };
  if (settings.reviewsRequirePurchase) filter.verified = true;
  const rows = await Review.find(filter).sort({ createdAt: -1 }).limit(n)
    .populate('userId', 'name').populate('productId', 'title slug').lean();
  return rows.map((r) => ({
    ...publicName(r.userId?.name), rating: r.rating, body: r.body,
    petName: r.petName || null, petBreed: r.petBreed || null, verified: r.verified,
    product: r.productId ? { title: r.productId.title, slug: r.productId.slug } : null
  }));
};

/**
 * GET /api/content/home – everything the homepage needs in one call (cached 60s):
 * announcement bar, hero, promo slider, mega-menu promo card, category tiles, banner strips,
 * featured collections, bestsellers, new arrivals and testimonials.
 */
router.get('/home', async (req, res) => {
  try {
    const body = await memo('content:home', 60_000, async () => {
      const settings = (await Settings.get()).toObject();
      const [banners, cols, bestsellers, newArrivals, testimonials] = await Promise.all([
        liveBanners(settings, PLACEMENTS),
        Collection.find({ ...liveFilter(), showOnHome: true }).sort({ sortOrder: 1, name: 1 }).lean(),
        pickBestsellers(8),
        pickNewArrivals(8),
        pickTestimonials(3)
      ]);
      const counts = await Promise.all(cols.map(collectionProductCount));
      const by = (p) => banners.filter((b) => b.placement === p);
      return {
        announcements: by('announcement'),
        hero: by('hero')[0] || null,
        promoCarousel: by('promo_carousel'),
        menuPromo: by('menu_promo')[0] || null,
        categoryTiles: by('category_tile'),
        homeBanners: by('home_banner'),
        collections: cols.map((c, i) => presentCollection(c, counts[i])),
        bestsellers, newArrivals, testimonials
      };
    });
    res.json(body);
  } catch (err) {
    console.error('Home content error:', err);
    res.status(500).json({ error: 'Failed to load homepage content' });
  }
});

// GET /api/content/banners?placement=menu_promo,announcement
router.get('/banners', async (req, res) => {
  try {
    const wanted = String(req.query.placement || '').split(',').map((s) => s.trim()).filter((p) => PLACEMENTS.includes(p));
    if (!wanted.length) return res.status(400).json({ error: `placement must be one of: ${PLACEMENTS.join(', ')}` });
    const settings = (await Settings.get()).toObject();
    res.json({ banners: await liveBanners(settings, wanted) });
  } catch (err) {
    console.error('Banners error:', err);
    res.status(500).json({ error: 'Failed to load banners' });
  }
});

export default router;
