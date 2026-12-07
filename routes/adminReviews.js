import express from 'express';
import Review from '../models/Review.js';
import { recalcProductRating } from '../utils/reviews.js';

/** Review moderation. Mounted at /api/admin/reviews behind authenticate + requireAdmin. */
const router = express.Router();
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));

// GET /?status=pending|approved|rejected&productId=&page=&limit=
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (['pending', 'approved', 'rejected'].includes(req.query.status)) filter.status = req.query.status;
    if (req.query.productId) {
      if (!isId(req.query.productId)) return res.status(400).json({ error: 'Invalid productId' });
      filter.productId = req.query.productId;
    }
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    const page = Math.max(parseInt(req.query.page) || 1, 1);

    const [rows, total, pending] = await Promise.all([
      Review.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
        .populate('userId', 'name email').populate('productId', 'title slug').lean(),
      Review.countDocuments(filter),
      Review.countDocuments({ status: 'pending' })
    ]);
    res.json({
      reviews: rows.map((r) => ({
        id: r._id, rating: r.rating, title: r.title, body: r.body, status: r.status, verified: r.verified,
        petName: r.petName, petBreed: r.petBreed, variantLabel: r.variantLabel, createdAt: r.createdAt,
        user: r.userId ? { id: r.userId._id, name: r.userId.name, email: r.userId.email } : null,
        product: r.productId ? { id: r.productId._id, title: r.productId.title, slug: r.productId.slug } : null
      })),
      total, page, limit, totalPages: Math.max(Math.ceil(total / limit), 1), pendingCount: pending
    });
  } catch (err) {
    console.error('Admin list reviews error:', err);
    res.status(500).json({ error: 'Failed to fetch reviews' });
  }
});

// PATCH /:id  { status: 'approved' | 'rejected' | 'pending' }
router.patch('/:id', async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid review ID' });
    if (!['approved', 'rejected', 'pending'].includes(req.body.status)) {
      return res.status(400).json({ error: "status must be 'approved', 'rejected' or 'pending'" });
    }
    const review = await Review.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true });
    if (!review) return res.status(404).json({ error: 'Review not found' });
    const stats = await recalcProductRating(review.productId);
    res.json({ review, productRating: stats });
  } catch (err) {
    console.error('Moderate review error:', err);
    res.status(500).json({ error: 'Failed to update review' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid review ID' });
    const review = await Review.findByIdAndDelete(req.params.id);
    if (!review) return res.status(404).json({ error: 'Review not found' });
    await recalcProductRating(review.productId);
    res.json({ ok: true });
  } catch (err) {
    console.error('Admin delete review error:', err);
    res.status(500).json({ error: 'Failed to delete review' });
  }
});

export default router;
