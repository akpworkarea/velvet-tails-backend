import express from 'express';
import mongoose from 'mongoose';
import Product from '../models/Product.js';
import Review from '../models/Review.js';
import Settings from '../models/Settings.js';
import { authenticate } from '../middleware/auth.js';
import { ratingSummary } from '../utils/productFormat.js';
import { recalcProductRating, publicName, findPurchase } from '../utils/reviews.js';

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));

const presentReview = (r, user) => ({
  id: r._id,
  ...publicName(user?.name),
  petName: r.petName || null,
  petBreed: r.petBreed || null,
  rating: r.rating,
  title: r.title || null,
  body: r.body,
  verified: r.verified,
  variantLabel: r.variantLabel || null,
  createdAt: r.createdAt
});

const cleanInput = (b) => {
  const rating = Number(b.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'rating must be a whole number from 1 to 5' };
  const body = String(b.body ?? '').trim();
  if (body.length < 10) return { error: 'Please write at least 10 characters' };
  if (body.length > 2000) return { error: 'Review is too long (max 2000 characters)' };
  return {
    value: {
      rating, body,
      title: String(b.title ?? '').trim().slice(0, 100),
      petName: String(b.petName ?? '').trim().slice(0, 40),
      petBreed: String(b.petBreed ?? '').trim().slice(0, 60)
    }
  };
};

const productByKey = (key) =>
  Product.findOne(isId(key) ? { _id: key } : { slug: key }).select('_id title slug isActive rating reviewCount ratingCounts');

/* =============== product-scoped: mounted at /api/products (before the products router) =============== */
export const productReviewRoutes = express.Router();

// GET /api/products/:idOrSlug/reviews?page=&limit=&sort=newest|highest|lowest&rating=5
productReviewRoutes.get('/:idOrSlug/reviews', async (req, res) => {
  try {
    const product = await productByKey(req.params.idOrSlug);
    if (!product || product.isActive === false) return res.status(404).json({ error: 'Product not found' });

    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 50);
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const filter = { productId: product._id, status: 'approved' };
    const star = parseInt(req.query.rating);
    if (star >= 1 && star <= 5) filter.rating = star;

    const sort = { highest: { rating: -1, createdAt: -1 }, lowest: { rating: 1, createdAt: -1 } }[req.query.sort] || { createdAt: -1 };
    const [rows, total] = await Promise.all([
      Review.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).populate('userId', 'name').lean(),
      Review.countDocuments(filter)
    ]);
    const totalPages = Math.max(Math.ceil(total / limit), 1);

    res.json({
      summary: ratingSummary(product.toObject()),
      items: rows.map((r) => presentReview(r, r.userId)),
      total, page, limit, totalPages, hasMore: page < totalPages
    });
  } catch (err) {
    console.error('List reviews error:', err);
    res.status(500).json({ error: 'Failed to fetch reviews' });
  }
});

// GET /api/products/:idOrSlug/reviews/eligibility  -> drives the "Write a Review" button
productReviewRoutes.get('/:idOrSlug/reviews/eligibility', authenticate, async (req, res) => {
  try {
    const product = await productByKey(req.params.idOrSlug);
    if (!product || product.isActive === false) return res.status(404).json({ error: 'Product not found' });

    const [settings, existing, purchase] = await Promise.all([
      Settings.get(),
      Review.findOne({ productId: product._id, userId: req.user._id }).select('_id status').lean(),
      findPurchase(req.user._id, product._id)
    ]);
    if (existing) return res.json({ canReview: false, reason: 'already_reviewed', reviewId: existing._id, status: existing.status });
    if (settings.reviewsRequirePurchase && !purchase) return res.json({ canReview: false, reason: 'not_purchased' });
    res.json({ canReview: true, verified: !!purchase });
  } catch (err) {
    console.error('Review eligibility error:', err);
    res.status(500).json({ error: 'Failed to check review eligibility' });
  }
});

// POST /api/products/:idOrSlug/reviews  { rating, body, title?, petName?, petBreed? }
productReviewRoutes.post('/:idOrSlug/reviews', authenticate, async (req, res) => {
  try {
    const product = await productByKey(req.params.idOrSlug);
    if (!product || product.isActive === false) return res.status(404).json({ error: 'Product not found' });

    const { value, error } = cleanInput(req.body);
    if (error) return res.status(400).json({ error });

    const [settings, purchase] = await Promise.all([Settings.get(), findPurchase(req.user._id, product._id)]);
    if (settings.reviewsRequirePurchase && !purchase) {
      return res.status(403).json({ error: 'Only customers who have received this product can review it' });
    }

    const review = await Review.create({
      ...value,
      productId: product._id,
      userId: req.user._id,
      orderId: purchase?.order._id,
      verified: !!purchase,
      variantLabel: purchase?.item?.variantLabel || [purchase?.item?.color, purchase?.item?.size].filter(Boolean).join(' / '),
      status: settings.reviewsAutoApprove ? 'approved' : 'pending'
    });
    if (review.status === 'approved') await recalcProductRating(product._id);

    res.status(201).json({
      review: presentReview(review, req.user),
      status: review.status,
      message: review.status === 'pending' ? 'Thank you! Your review will appear once it has been approved.' : 'Thank you for your review!'
    });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'You have already reviewed this product. You can edit your review instead.' });
    console.error('Create review error:', err);
    res.status(500).json({ error: 'Failed to submit review' });
  }
});

/* =============== the customer's own reviews: mounted at /api/reviews =============== */
export const myReviewRoutes = express.Router();
myReviewRoutes.use(authenticate);

myReviewRoutes.get('/mine', async (req, res) => {
  try {
    const rows = await Review.find({ userId: req.user._id }).sort({ createdAt: -1 })
      .populate('productId', 'title slug images').lean();
    res.json({
      reviews: rows.map((r) => ({
        ...presentReview(r, req.user),
        status: r.status,
        product: r.productId ? { id: r.productId._id, title: r.productId.title, slug: r.productId.slug, image: r.productId.images?.[0]?.url || null } : null
      }))
    });
  } catch (err) {
    console.error('My reviews error:', err);
    res.status(500).json({ error: 'Failed to fetch your reviews' });
  }
});

myReviewRoutes.put('/:id', async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid review ID' });
    const review = await Review.findOne({ _id: req.params.id, userId: req.user._id });
    if (!review) return res.status(404).json({ error: 'Review not found' });

    const { value, error } = cleanInput({ ...review.toObject(), ...req.body });
    if (error) return res.status(400).json({ error });
    const settings = await Settings.get();
    Object.assign(review, value);
    if (!settings.reviewsAutoApprove) review.status = 'pending';       // edits go back to moderation
    else if (review.status === 'pending' || review.status === 'approved') review.status = 'approved';
    await review.save();
    await recalcProductRating(review.productId);
    res.json({ review: presentReview(review, req.user), status: review.status });
  } catch (err) {
    console.error('Edit review error:', err);
    res.status(500).json({ error: 'Failed to update review' });
  }
});

myReviewRoutes.delete('/:id', async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid review ID' });
    const review = await Review.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    if (!review) return res.status(404).json({ error: 'Review not found' });
    await recalcProductRating(review.productId);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete review error:', err);
    res.status(500).json({ error: 'Failed to delete review' });
  }
});
