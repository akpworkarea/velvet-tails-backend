import mongoose from 'mongoose';
import Review from '../models/Review.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import { clearCache } from './cache.js';

/** Recomputes a product's average, count and star distribution from its APPROVED reviews. */
export const recalcProductRating = async (productId) => {
  const id = new mongoose.Types.ObjectId(String(productId));
  const rows = await Review.aggregate([
    { $match: { productId: id, status: 'approved' } },
    { $group: { _id: '$rating', n: { $sum: 1 } } }
  ]);
  const counts = [0, 0, 0, 0, 0];
  for (const r of rows) counts[r._id - 1] = r.n;
  const total = counts.reduce((a, b) => a + b, 0);
  const sum = counts.reduce((a, n, i) => a + n * (i + 1), 0);
  const rating = total ? Math.round((sum / total) * 10) / 10 : 0;
  await Product.updateOne({ _id: id }, { $set: { rating, reviewCount: total, ratingCounts: counts } });
  clearCache('products:');
  return { rating, reviewCount: total, ratingCounts: counts };
};

/** "Elena Martinez" -> { name: "Elena M.", initials: "EM" } (never expose full names or emails) */
export const publicName = (fullName = '') => {
  const parts = String(fullName).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { name: 'Verified Buyer', initials: 'VB' };
  if (parts.length === 1) return { name: parts[0], initials: parts[0][0].toUpperCase() };
  const last = parts[parts.length - 1];
  return { name: `${parts[0]} ${last[0].toUpperCase()}.`, initials: (parts[0][0] + last[0]).toUpperCase() };
};

/** The customer's most recent delivered + paid order containing the product (what makes a review "verified"). */
export const findPurchase = async (userId, productId) => {
  const order = await Order.findOne({
    userId, status: 'delivered', 'payment.status': 'paid', 'items.productId': productId
  }).sort({ createdAt: -1 }).lean();
  if (!order) return null;
  const item = order.items.find((i) => String(i.productId) === String(productId));
  return { order, item };
};
