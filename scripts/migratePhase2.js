// backend/scripts/migratePhase2.js
//
// One-time (safe to re-run) upgrade of EXISTING products for the Phase 2 schema:
//   - colors / sizes arrays (filters + facets) from the single `color` / `size` fields
//   - ratingCounts distribution array (starts at zeros; the reviews code maintains it from now on)
//   - creates the new indexes (variant SKUs, colors, sizes, reviews, cart, wishlist)
//
// The API still works without it (filters fall back to the single fields), so this is a consistency/performance step.
//
// Usage:
//   node scripts/migratePhase2.js           dry run: shows how many products would change
//   node scripts/migratePhase2.js --apply   write changes + sync indexes

import 'dotenv/config';
import mongoose from 'mongoose';
import Product from '../models/Product.js';
import Review from '../models/Review.js';
import Cart from '../models/Cart.js';
import Wishlist from '../models/Wishlist.js';
import Settings from '../models/Settings.js';

const APPLY = process.argv.includes('--apply');
if (APPLY && process.env.NODE_ENV === 'production' && !process.argv.includes('--i-know-this-is-prod')) {
  console.error('Refusing to write in production without --i-know-this-is-prod');
  process.exit(1);
}

await mongoose.connect(process.env.MONGO_URI);
const col = Product.collection;

const needColors = { colors: { $exists: false } };
const needSizes = { sizes: { $exists: false } };
const needCounts = { ratingCounts: { $exists: false } };
const [c1, c2, c3] = await Promise.all([col.countDocuments(needColors), col.countDocuments(needSizes), col.countDocuments(needCounts)]);
console.log(`${APPLY ? '' : '[dry-run] '}products missing colors: ${c1}, sizes: ${c2}, ratingCounts: ${c3}`);

if (APPLY) {
  const single = (f) => ({ $cond: [{ $and: [{ $ne: [{ $ifNull: [`$${f}`, ''] }, ''] }] }, [`$${f}`], []] });
  await col.updateMany(needColors, [{ $set: { colors: single('color') } }]);
  await col.updateMany(needSizes, [{ $set: { sizes: single('size') } }]);
  await col.updateMany(needCounts, { $set: { ratingCounts: [0, 0, 0, 0, 0] } });
  await col.updateMany({ variants: { $exists: false } }, { $set: { variants: [] } });
  console.log('backfilled products');

  for (const M of [Product, Review, Cart, Wishlist, Settings]) {
    await M.syncIndexes();
  }
  console.log('indexes synced');
} else {
  console.log('\nDry run only. Re-run with --apply to write.');
}
await mongoose.disconnect();
