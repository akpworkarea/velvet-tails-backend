// backend/scripts/cleanSeedContent.js
//
// Removes the starter content created by seedContent.js (and nothing else):
//   - the 8 collections (matched by the same slugs seedContent.js generates)
//   - the 12 banners (matched by placement + title, the same key seedContent.js uses)
//   - Settings.popularSearches, only if it still equals the seeded default list
// It does NOT touch products, categories, demo- collections or anything from seedDemoCatalog.js / seedDemoBanners.js.
//
// Usage (run from /backend):
//   node scripts/cleanSeedContent.js           dry run, shows what would be deleted
//   node scripts/cleanSeedContent.js --apply   delete

import dns from 'node:dns';
import 'dotenv/config';
import mongoose from 'mongoose';
import Collection from '../models/Collection.js';
import Banner from '../models/Banner.js';
import Settings from '../models/Settings.js';

const APPLY = process.argv.includes('--apply');
if (APPLY && process.env.NODE_ENV === 'production' && !process.argv.includes('--i-know-this-is-prod')) {
  console.error('Refusing to delete in production without --i-know-this-is-prod');
  process.exit(1);
}

const COLLECTION_SLUGS = [
  'new-arrivals', 'bestsellers', 'sale-offers', 'atelier-gift-sets',
  'organic-botanical-care', 'play-adventure', 'comfort-rest', 'everyday-essentials'
];

const BANNERS = [
  ['announcement', 'Free shipping on orders over {freeShipping}'],
  ['announcement', 'Loved by 50,000+ happy pet parents ★★★★★'],
  ['hero', 'Everything They Love.'],
  ['promo_carousel', 'UP TO 30% OFF'],
  ['menu_promo', 'Made for Pets. Chosen with Love.'],
  ['category_tile', 'Toys'],
  ['category_tile', 'Treats'],
  ['category_tile', 'Accessories'],
  ['category_tile', 'Grooming'],
  ['category_tile', 'For Cats'],
  ['category_tile', 'Gift Hampers'],
  ['home_banner', 'Pamper Your Pet With Our New Arrivals']
];

const POPULAR = ['Cat Collars', 'Dog Toys', 'Cat Beds', 'Whisker Bowls', 'Grooming', 'Scratching Posts', 'Organic Treats'];

dns.setServers(['8.8.8.8', '1.1.1.1']);
if (!process.env.MONGO_URI) {
  console.error('MONGO_URI is not set. Run this from the backend folder (where your .env lives).');
  process.exit(1);
}
try {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 8000 });
} catch (err) {
  console.error(`\nCould not connect to MongoDB: ${err.message}`);
  process.exit(1);
}

const say = (...m) => console.log(APPLY ? '' : '[dry-run]', ...m);
const gone = { collections: 0, banners: 0, popular: false };

for (const slug of COLLECTION_SLUGS) {
  const doc = await Collection.findOne({ slug });
  if (!doc) continue;
  say(`- collection "${doc.name}" (${slug})`);
  gone.collections++;
  if (APPLY) await Collection.deleteOne({ _id: doc._id });
}

for (const [placement, title] of BANNERS) {
  const docs = await Banner.find({ placement, title });
  for (const doc of docs) {
    say(`- banner [${placement}] "${title}"`);
    gone.banners++;
    if (APPLY) await Banner.deleteOne({ _id: doc._id });
  }
}

const settings = await Settings.get();
const current = settings.popularSearches || [];
if (current.length === POPULAR.length && current.every((v, i) => v === POPULAR[i])) {
  say('- popular searches (still the seeded default list)');
  gone.popular = true;
  if (APPLY) await Settings.updateOne({ _id: settings._id }, { $set: { popularSearches: [] } });
} else if (current.length) {
  console.log('  (popular searches were changed since seeding, so they are left alone)');
}

console.log(`\n${APPLY ? 'Deleted' : 'Would delete'}: ${gone.collections} collections, ${gone.banners} banners${gone.popular ? ', popular searches' : ''}.${APPLY ? '' : '\nDry run only. Re-run with --apply to delete.'}`);
await mongoose.disconnect();
