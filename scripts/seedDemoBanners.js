// backend/scripts/seedDemoBanners.js
//
// Creates DEMO banners for every placement so you can see how each one looks on the storefront,
// each with on-brand artwork (drawn in code: Velvet palette, plum outlines, hard shadows, paw texture).
//
//   announcement    4   (text only: the bar has no image)
//   hero            4
//   promo_carousel  6   (image is uploaded, but the sticker cards do not draw it yet)
//   menu_promo      4
//   category_tile   6
//   home_banner     4
//
// Usage (from /backend):
//   node scripts/seedDemoBanners.js                  dry run: lists what it would create, writes SVG previews to scripts/out/demo-banners/
//   node scripts/seedDemoBanners.js --apply          renders PNGs, uploads them to Cloudinary (folder banners/demo), creates the banners
//   node scripts/seedDemoBanners.js --apply --no-images     banners without images
//   node scripts/seedDemoBanners.js --apply --after-existing  sort demo banners AFTER your current ones (default: BEFORE, so you see them)
//   node scripts/seedDemoBanners.js --clean          dry run of removal;  add --apply to delete the demo banners and their Cloudinary images
//
// Safe to re-run: a banner that already exists (same placement + title) is skipped. Nothing else is touched.
// Needs: MONGO_URI; for images also CLOUDINARY_* and `npm i -D sharp` (SVG -> PNG).
// Tip: announcement, hero and menu_promo show only the FIRST banner on the site: use the admin Banners page
//      (reorder / toggle active) to choose which one is live. The home feed is cached for 60 s.

import dns from 'node:dns';
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import Banner from '../models/Banner.js';
import { SCENES, sceneSvg } from './lib/demoBannerArt.js';

const args = new Set(process.argv.slice(2));
const APPLY = args.has('--apply');
const CLEAN = args.has('--clean');
const WITH_IMAGES = !args.has('--no-images');
const AFTER = args.has('--after-existing');
const FOLDER = 'banners/demo';
const here = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(here, 'out', 'demo-banners');

if (APPLY && process.env.NODE_ENV === 'production' && !args.has('--i-know-this-is-prod')) {
  console.error('Refusing to write in production without --i-know-this-is-prod');
  process.exit(1);
}

/* ───────────────────────────── the demo content ─────────────────────────────
 * Links only use pages that exist in the storefront: /dogs, /cats, /shop?group=…, /shop?badge=…,
 * /collections/<slug> (created by seedContent.js), /our-story.
 * {freeShipping} is replaced by the live threshold from Settings. */

const DEMO = [
  /* announcement: thin plum bar, uppercase, one line. Only the first is shown. */
  { placement: 'announcement', title: 'Free delivery on orders over {freeShipping}', subtitle: 'Shop the new season', ctaUrl: '/shop' },
  { placement: 'announcement', title: 'New: night walk sets are here', subtitle: 'Reflective, plush, made to be seen', ctaUrl: '/collections/new-arrivals' },
  { placement: 'announcement', title: 'Personalised tags, made just for them', subtitle: 'Add engraving at checkout', ctaUrl: '/shop' },
  { placement: 'announcement', title: 'Where paws meet plush', subtitle: 'Read our story', ctaUrl: '/our-story' },

  /* hero: 4:5 portrait inside the hanging tag card. Only the first is shown. */
  {
    placement: 'hero', art: 'hero-dog-collar',
    eyebrow: 'VELVET COLLARS', title: 'Plush Collars,', titleAccent: 'Made to Be Noticed', subtitle: 'Soft padding. Big personality.',
    body: 'Soft-padded collars in bold colours and prints, made for everyday adventures and every walk in between.',
    ctaLabel: 'Shop for Dogs', ctaUrl: '/dogs', imageAlt: 'Illustrated happy dog wearing a purple velvet collar with a gold paw tag'
  },
  {
    placement: 'hero', art: 'hero-cat-corner',
    eyebrow: 'CAT CORNER', title: 'Little Luxuries for', titleAccent: 'Curious Cats', subtitle: 'Collars, beds, toys and more',
    body: 'From cosy beds to charming accessories, thoughtfully chosen for the cats who run the house.',
    ctaLabel: 'Shop for Cats', ctaUrl: '/cats', imageAlt: 'Illustrated cat wearing a gold collar with a bell, with a ball of yarn'
  },
  {
    placement: 'hero', art: 'hero-gift-hamper',
    eyebrow: 'GIFT SETS', title: 'Gifts as Lovable', titleAccent: 'as They Are', subtitle: 'Curated sets, ready to give',
    body: 'Beautifully wrapped hampers for birthdays, gotcha days and every pet parent who deserves a treat.',
    ctaLabel: 'Shop Gift Sets', ctaUrl: '/collections/atelier-gift-sets', imageAlt: 'Illustrated purple gift box with a gold ribbon, surrounded by a bone, a ball and a paw print'
  },
  {
    placement: 'hero', art: 'hero-night-walk',
    eyebrow: 'AFTER DARK', title: 'Night Walks,', titleAccent: 'Made Magical', subtitle: 'Reflective gear with plush comfort',
    body: 'Collars, leashes and walking essentials designed to keep your best friend comfortable and easy to spot.',
    ctaLabel: 'Shop Walk Essentials', ctaUrl: '/shop?group=accessories', imageAlt: 'Illustrated moon, stars, a reflective collar and a gold leash on a deep purple night sky'
  },

  /* promo_carousel: three sticker cards per row on desktop (gold / white / lavender). */
  {
    placement: 'promo_carousel', art: 'promo-first-order', eyebrow: 'WELCOME OFFER', title: 'A Little Treat for Your First Order',
    subtitle: 'Sign up and watch your inbox for a welcome surprise.', ctaLabel: 'Start Shopping', ctaUrl: '/shop', imageAlt: 'Gold starburst sticker with a heart'
  },
  {
    placement: 'promo_carousel', art: 'promo-free-shipping', eyebrow: 'FREE DELIVERY', title: 'Free Delivery Over {freeShipping}',
    subtitle: 'Fill the basket, skip the shipping fee.', ctaLabel: 'Shop Now', ctaUrl: '/shop', imageAlt: 'Illustrated purple pet carrier'
  },
  {
    placement: 'promo_carousel', art: 'promo-new-in', eyebrow: 'JUST LANDED', title: 'Fresh Arrivals, Every Week',
    subtitle: 'Be the first to spot the newest collars, toys and beds.', ctaLabel: 'See What\u2019s New', ctaUrl: '/collections/new-arrivals', imageAlt: 'Illustrated collar with a gold paw tag and sparkles'
  },
  {
    placement: 'promo_carousel', art: 'promo-gifts', eyebrow: 'GIFT SETS', title: 'Gifts They\u2019ll Love (and So Will You)',
    subtitle: 'Curated hampers, ready to give.', ctaLabel: 'Shop Gifts', ctaUrl: '/collections/atelier-gift-sets', imageAlt: 'Illustrated gift box with a gold ribbon'
  },
  {
    placement: 'promo_carousel', art: 'promo-bestsellers', eyebrow: 'BESTSELLERS', title: 'Pet Parent Favourites',
    subtitle: 'The pieces everyone keeps coming back for.', ctaLabel: 'Shop Bestsellers', ctaUrl: '/collections/bestsellers', imageAlt: 'Gold heart with a paw print'
  },
  {
    placement: 'promo_carousel', art: 'promo-engraved-tags', eyebrow: 'PERSONALISED', title: 'Engraved Tags, Made Just for Them',
    subtitle: 'Add their name and your number at checkout.', ctaLabel: 'Shop Tags', ctaUrl: '/shop', imageAlt: 'Two illustrated pet ID tags with paw prints'
  },

  /* menu_promo: small card at the end of the Shop mega-menu. Only the first is shown. */
  {
    placement: 'menu_promo', art: 'menu-new-arrivals', eyebrow: 'NEW ARRIVALS', title: 'Fresh Drops Just Landed',
    subtitle: 'Plush, playful, polished.', body: 'Discover the latest additions to the Velvet family.',
    ctaLabel: 'Shop New In', ctaUrl: '/collections/new-arrivals', imageAlt: 'Illustrated collar with a gold paw tag on a purple background'
  },
  {
    placement: 'menu_promo', art: 'menu-gift-sets', eyebrow: 'GIFT SETS', title: 'Wrapped with Love',
    subtitle: 'Curated and ready to give.', body: 'Hampers and sets for every pet and every occasion.',
    ctaLabel: 'Shop Gift Sets', ctaUrl: '/collections/atelier-gift-sets', imageAlt: 'Illustrated gift box with a gold ribbon'
  },
  {
    placement: 'menu_promo', art: 'menu-comfort', eyebrow: 'COMFORT & REST', title: 'Sweet Dreams, Sweet Pets',
    subtitle: 'Beds, blankets and cosy corners.', body: 'Ergonomic comfort for deep, happy naps.',
    ctaLabel: 'Shop Beds', ctaUrl: '/shop?group=beds', imageAlt: 'Illustrated purple pet bed with a paw print'
  },
  {
    placement: 'menu_promo', art: 'menu-sale', eyebrow: 'SALE', title: 'Selected Favourites, Special Prices',
    subtitle: 'Limited time only.', body: 'Premium essentials at friendlier prices.',
    ctaLabel: 'Shop the Sale', ctaUrl: '/collections/sale-offers', imageAlt: 'Gold starburst with a paw print'
  },

  /* category_tile: round sticker, six across on desktop. Image is cropped to a circle. */
  { placement: 'category_tile', art: 'tile-collars', title: 'Velvet Collars', ctaLabel: 'Explore now', ctaUrl: '/shop?group=accessories', imageAlt: 'Illustrated purple collar with a gold paw tag' },
  { placement: 'category_tile', art: 'tile-beds', title: 'Cosy Beds', ctaLabel: 'Explore now', ctaUrl: '/shop?group=beds', imageAlt: 'Illustrated purple pet bed with sparkles' },
  { placement: 'category_tile', art: 'tile-cats', title: 'Cat Corner', ctaLabel: 'Explore now', ctaUrl: '/cats', imageAlt: 'Illustrated cat face with a gold collar' },
  { placement: 'category_tile', art: 'tile-dogs', title: 'Dog Park', ctaLabel: 'Explore now', ctaUrl: '/dogs', imageAlt: 'Illustrated dog face with a purple collar' },
  { placement: 'category_tile', art: 'tile-travel', title: 'Travel Ready', ctaLabel: 'Explore now', ctaUrl: '/shop?group=travel', imageAlt: 'Illustrated purple pet carrier' },
  { placement: 'category_tile', art: 'tile-feeding', title: 'Feeding Time', ctaLabel: 'Explore now', ctaUrl: '/shop?group=feeding', imageAlt: 'Illustrated gold feeding bowl with kibble' },

  /* home_banner: purple ticket strips, stacked. The image sits on the small ticket stub. */
  {
    placement: 'home_banner', art: 'banner-night-walk', eyebrow: 'NIGHT WALK EDIT', title: 'Glow-Ready Walks After Dark',
    subtitle: 'Reflective, plush and impossible to miss.', body: 'Collars, leashes and walking essentials made for evening strolls and early mornings.',
    ctaLabel: 'Shop Night Walk', ctaUrl: '/shop?group=accessories', imageAlt: 'Illustrated moon, stars and a reflective collar'
  },
  {
    placement: 'home_banner', art: 'banner-gift-sets', eyebrow: 'GIFT SETS', title: 'The Perfect Gift for Pet Parents',
    subtitle: 'Curated, wrapped, ready to give.', body: 'Thoughtful hampers for birthdays, gotcha days and every little celebration.',
    ctaLabel: 'Shop Gift Sets', ctaUrl: '/collections/atelier-gift-sets', imageAlt: 'Illustrated gift box with a bone and a paw print'
  },
  {
    placement: 'home_banner', art: 'banner-sale', eyebrow: 'LIMITED TIME', title: 'Selected Essentials at Special Prices',
    subtitle: 'Premium picks, friendlier prices.', body: 'Grab your pet\u2019s favourites while the offer lasts.',
    ctaLabel: 'Shop the Sale', ctaUrl: '/collections/sale-offers', imageAlt: 'Illustrated gold starburst with a paw print'
  },
  {
    placement: 'home_banner', art: 'banner-botanical', eyebrow: 'BOTANICAL CARE', title: 'Gentle Care, Straight from Nature',
    subtitle: 'Calming sprays, balms and grooming elixirs.', body: 'Made with organic botanicals for sensitive skin and happy tails.',
    ctaLabel: 'Shop Botanical Care', ctaUrl: '/collections/organic-botanical-care', imageAlt: 'Illustrated grooming bottle with botanical leaves'
  }
];

// give every banner a sortOrder within its placement (earlier in the list = shown first)
const BASE = AFTER ? 100 : -100;
const seen = {};
for (const b of DEMO) { seen[b.placement] = (seen[b.placement] ?? -1) + 1; b.sortOrder = BASE + seen[b.placement]; }

/* ───────────────────────────── helpers ───────────────────────────── */

const say = (...m) => console.log(APPLY ? '' : '[dry-run]', ...m);
const counts = DEMO.reduce((a, b) => ((a[b.placement] = (a[b.placement] || 0) + 1), a), {});

const loadSharp = async () => {
  try { return (await import('sharp')).default; }
  catch { console.error('Images need the "sharp" package to turn SVG into PNG.\nRun: npm i -D sharp   (or use --no-images)'); process.exit(1); }
};

const uploadPng = (cloudinary, buffer, publicId) =>
  new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream(
      { folder: FOLDER, public_id: publicId, overwrite: true, resource_type: 'image' },
      (err, res) => (err ? reject(err) : resolve(res))
    ).end(buffer);
  });

/* ───────────────────────────── run ───────────────────────────── */

// Same DNS workaround as server.js: some networks refuse the SRV lookup that mongodb+srv:// needs
// (error "querySrv ECONNREFUSED"). Remove this line if your network resolves it fine.
dns.setServers(['8.8.8.8', '1.1.1.1']);

if (!process.env.MONGO_URI) {
  console.error('MONGO_URI is not set. Run this from the backend folder (where your .env lives).');
  process.exit(1);
}
try {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 8000 });
} catch (err) {
  console.error(`\nCould not connect to MongoDB: ${err.message}`);
  console.error('Check: internet connection / VPN, and that your current IP is allowed in MongoDB Atlas (Network Access).');
  process.exit(1);
}
let cloudinary = null;

try {
  if (CLEAN) {
    let removed = 0;
    for (const b of DEMO) {
      const doc = await Banner.findOne({ placement: b.placement, title: b.title });
      if (!doc) continue;
      removed++;
      say(`- banner [${b.placement}] "${b.title}"`);
      if (!APPLY) continue;
      if (doc.image?.publicId?.startsWith(`${FOLDER}/`)) {
        cloudinary ||= (await import('../config/cloudinary.js')).default;
        try { await cloudinary.uploader.destroy(doc.image.publicId); } catch (e) { console.error('  Cloudinary cleanup failed:', e.message); }
      }
      await doc.deleteOne();
    }
    console.log(`\n${APPLY ? 'Removed' : 'Would remove'}: ${removed} demo banners.${APPLY ? '' : '\nDry run only. Re-run with --clean --apply to delete.'}`);
  } else {
    // artwork previews (SVG) are always written so you can look at them without touching anything
    fs.mkdirSync(OUT_DIR, { recursive: true });
    for (const key of Object.keys(SCENES)) fs.writeFileSync(path.join(OUT_DIR, `${key}.svg`), sceneSvg(key));

    const sharp = APPLY && WITH_IMAGES ? await loadSharp() : null;
    if (APPLY && WITH_IMAGES) cloudinary = (await import('../config/cloudinary.js')).default;

    let made = 0, skipped = 0, uploaded = 0;
    for (const b of DEMO) {
      if (await Banner.exists({ placement: b.placement, title: b.title })) { skipped++; continue; }
      say(`+ banner [${b.placement}] "${b.title}"${b.art && WITH_IMAGES ? `  (art: ${b.art})` : ''}`);
      made++;
      if (!APPLY) continue;

      const { art, ...fields } = b;
      const doc = { ...fields };
      if (art && WITH_IMAGES) {
        const png = await sharp(Buffer.from(sceneSvg(art))).png({ compressionLevel: 9 }).toBuffer();
        const res = await uploadPng(cloudinary, png, art);
        doc.image = { url: res.secure_url, publicId: res.public_id };
        uploaded++;
      }
      await Banner.create(doc);
    }

    console.log('\nPer placement:', Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · '));
    console.log(`${APPLY ? 'Created' : 'Would create'}: ${made} banners${APPLY && WITH_IMAGES ? `, ${uploaded} images uploaded` : ''}. Skipped (already exist): ${skipped}.`);
    console.log(`Artwork previews: ${path.relative(process.cwd(), OUT_DIR)}`);
    if (!APPLY) console.log('Dry run only. Re-run with --apply to write.');
    else console.log('Done. The home feed is cached for 60 s: refresh the storefront after a minute (or restart the API).');
  }
} finally {
  await mongoose.disconnect();
}
