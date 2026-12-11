// backend/scripts/seedContent.js
//
// Creates the starter storefront content taken from the Figma: collections (New Arrivals, Sale / Offers, Gift Sets, …),
// homepage banners (announcement bar, hero, promo slider, menu promo card, category tiles, "new arrivals" strip)
// and the default "Popular searches". Only creates what is missing, never edits or deletes: safe to re-run.
// Images are not included: upload them in the admin panel. Links are site paths: adjust them to your frontend's routes.
//
// Usage:
//   node scripts/seedContent.js           dry run
//   node scripts/seedContent.js --apply   write

import dns from 'node:dns';
import 'dotenv/config';
import mongoose from 'mongoose';
import Collection from '../models/Collection.js';
import Banner from '../models/Banner.js';
import Settings from '../models/Settings.js';

const APPLY = process.argv.includes('--apply');
if (APPLY && process.env.NODE_ENV === 'production' && !process.argv.includes('--i-know-this-is-prod')) {
  console.error('Refusing to write in production without --i-know-this-is-prod');
  process.exit(1);
}

const COLLECTIONS = [
  { name: 'New Arrivals', rules: { badge: 'new' }, badgeLabel: 'NEW', showInMenu: true, showOnHome: true, description: 'Explore our latest range of premium beds, handcrafted toys & accessories.' },
  { name: 'Bestsellers', rules: { badge: 'bestseller' }, showInMenu: true, showOnHome: true, description: 'Loved by pets. Trusted by their people. (Flag products as Bestseller in the product form.)' },
  { name: 'Sale / Offers', slug: 'sale-offers', rules: { badge: 'sale' }, badgeLabel: 'Up to 30%', showInMenu: true, showOnHome: true, description: 'Selected essentials & artisanal treats at special prices.' },
  { name: 'Atelier Gift Sets', rules: { tag: 'gift-sets' }, showInMenu: true, description: 'Curated hampers and sets, ready to give. (Tag products with "gift-sets".)' },
  { name: 'Organic Botanical Care', rules: { tag: 'botanical' }, showInMenu: true, description: 'Calming sprays, balms and grooming elixirs made with organic botanicals. (Tag products with "botanical".)' },
  { name: 'Play & Adventure', rules: { group: 'toys' }, eyebrow: 'COLLECTION 01', description: 'Toys, interactive tugs and essentials for the curious.' },
  { name: 'Comfort & Rest', rules: { group: 'beds' }, eyebrow: 'COLLECTION 02', description: 'Plush ergonomic beds, memory-foam and cosy blankets for deep sleep.' },
  { name: 'Everyday Essentials', rules: { group: 'feeding,grooming' }, eyebrow: 'COLLECTION 03', description: 'Thoughtfully selected ceramic dishes, grooming and daily care.' }
];

const BANNERS = [
  { placement: 'announcement', title: 'Free shipping on orders over {freeShipping}', sortOrder: 1 },
  { placement: 'announcement', title: 'Loved by 50,000+ happy pet parents ★★★★★', sortOrder: 2 },
  { placement: 'hero', eyebrow: 'PREMIUM ESSENTIALS', title: 'Everything They Love.', titleAccent: 'Everything They Need.', body: 'Thoughtfully selected essentials, artisanal toys, nutrient-rich treats, and plush ergonomic lounging for the companion who makes your house feel like home.', ctaLabel: 'Shop Now', ctaUrl: '/shop' },
  { placement: 'promo_carousel', eyebrow: 'SPECIAL OFFER', title: 'UP TO 30% OFF', body: 'On selected pet essentials & artisanal treats. Handpicked nutrition and organic playthings.', ctaLabel: 'Shop Now', ctaUrl: '/collections/sale-offers' },
  { placement: 'menu_promo', eyebrow: 'ATELIER SELECTION', title: 'Made for Pets. Chosen with Love.', body: 'Discover thoughtfully selected essentials for everyday pet moments.', ctaLabel: 'Explore Collection', ctaUrl: '/shop' },
  { placement: 'category_tile', title: 'Toys', ctaLabel: 'Explore now', ctaUrl: '/shop?group=toys', sortOrder: 1 },
  { placement: 'category_tile', title: 'Treats', ctaLabel: 'Explore now', ctaUrl: '/shop?group=treats-food', sortOrder: 2 },
  { placement: 'category_tile', title: 'Accessories', ctaLabel: 'Explore now', ctaUrl: '/shop?group=accessories', sortOrder: 3 },
  { placement: 'category_tile', title: 'Grooming', ctaLabel: 'Explore now', ctaUrl: '/shop?group=grooming', sortOrder: 4 },
  { placement: 'category_tile', title: 'For Cats', ctaLabel: 'Explore now', ctaUrl: '/cats', sortOrder: 5 },
  { placement: 'category_tile', title: 'Gift Hampers', ctaLabel: 'Explore now', ctaUrl: '/collections/atelier-gift-sets', sortOrder: 6 },
  { placement: 'home_banner', eyebrow: 'NEW COLLECTION', title: 'Pamper Your Pet With Our New Arrivals', body: 'Explore our latest range of premium beds, handcrafted toys & accessories.', ctaLabel: 'Shop New Arrivals', ctaUrl: '/collections/new-arrivals' }
];

const POPULAR = ['Cat Collars', 'Dog Toys', 'Cat Beds', 'Whisker Bowls', 'Grooming', 'Scratching Posts', 'Organic Treats'];

// Same DNS workaround as server.js: some networks refuse the SRV lookup that mongodb+srv:// needs
// (error "querySrv ECONNREFUSED").
dns.setServers(['8.8.8.8', '1.1.1.1']);
if (!process.env.MONGO_URI) {
  console.error('MONGO_URI is not set. Run this from the backend folder (where your .env lives).');
  process.exit(1);
}
try {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 8000 });
} catch (err) {
  console.error(`\nCould not connect to MongoDB: ${err.message}`);
  console.error('Check: internet / VPN, and that your IP is allowed in Atlas -> Network Access.');
  process.exit(1);
}
const made = { collections: 0, banners: 0, popular: false };
const say = (...m) => console.log(APPLY ? '' : '[dry-run]', ...m);

for (const [i, c] of COLLECTIONS.entries()) {
  const slug = c.slug || c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (await Collection.exists({ slug })) continue;
  say(`+ collection "${c.name}"`);
  made.collections++;
  if (APPLY) await Collection.create({ ...c, slug, type: 'rule', sortOrder: i + 1 });
}

for (const b of BANNERS) {
  if (await Banner.exists({ placement: b.placement, title: b.title })) continue;
  say(`+ banner [${b.placement}] "${b.title}"`);
  made.banners++;
  if (APPLY) await Banner.create(b);
}

const settings = await Settings.get();
if (!settings.popularSearches?.length) {
  say(`+ popular searches: ${POPULAR.join(', ')}`);
  made.popular = true;
  if (APPLY) await Settings.updateOne({ _id: settings._id }, { $set: { popularSearches: POPULAR } });
}

console.log(`\n${APPLY ? 'Created' : 'Would create'}: ${made.collections} collections, ${made.banners} banners${made.popular ? ', default popular searches' : ''}.${APPLY ? '' : '\nDry run only. Re-run with --apply to write.'}`);
await mongoose.disconnect();
