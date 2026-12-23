// backend/scripts/seedDemoCatalog.js
//
// Creates a DEMO catalog built for TESTING: every product is a different scenario (variants, stock, pricing, engraving,
// related products, long/odd text, inactive things...), plus categories and subcategories, rule + manual collections,
// reviews (with reviewers) and discount codes. The scenario of every product is written to SCENARIOS.md.
//
//   pet types       Dogs + Cats (base data, created only if missing) and one INACTIVE demo pet type
//   categories      28 (parents, subcategories, an empty one, inactive ones)
//   products        52, each tagged "demo-seed"
//   reviewers       12 demo accounts (demo-reviewer-N@demo-seed.invalid, random password: they cannot log in)
//   reviews         spread over several products, incl. pending / rejected
//   collections     17 (slugs start with "demo-"), rule + manual + scheduled + inactive
//   discounts       12 codes (start with "DEMO-")
//
// Pet types, categories and collections all get a sticker-style demo image (same Tag Shop art as the products), uploaded to
// the same Cloudinary folder. An existing record WITHOUT an image gets one on re-run; a record that already has an image
// (yours) is never touched. --clean removes the demo images again (Dogs/Cats are kept, only their demo image is removed).
//
// Usage (from /backend):
//   node scripts/seedDemoCatalog.js                   dry run: lists what it would create; writes SCENARIOS.md + artwork SVGs to scripts/out/demo-catalog/
//   node scripts/seedDemoCatalog.js --apply           renders PNGs, uploads them to Cloudinary (folder products/demo), writes everything
//   node scripts/seedDemoCatalog.js --apply --no-images   placeholder images instead (products REQUIRE at least one image)
//   node scripts/seedDemoCatalog.js --clean           dry run of removal;  add --apply to delete what this script created
//
// Safe to re-run: anything that already exists is skipped (products by title + demo-seed tag, collections by slug,
// codes by code, reviews by product + reviewer). Dates ("new" products, schedules) are relative to the moment you run it:
// re-run --clean --apply then --apply to refresh them.
// Needs: MONGO_URI; for images also CLOUDINARY_* and `npm i -D sharp`.
// Safety: refuses to --apply in production, and on a database whose name does not look like dev/test/demo/staging/local
//         (override with --any-db). Run `node scripts/seedContent.js --apply` first if you want the 8 storefront collections
//         (new-arrivals, bestsellers, sale-offers, ...) that the banners link to: this script's products feed them.

import dns from 'node:dns';
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Review from '../models/Review.js';
import User from '../models/User.js';
import Collection from '../models/Collection.js';
import Discount from '../models/Discount.js';
import Settings from '../models/Settings.js';
import { productSvg, imageKey, COLOURS } from './lib/demoProductArt.js';
import {
  DEMO_TAG, REVIEWER_DOMAIN, PET_TYPES, CATEGORIES, PRODUCTS, PRODUCT_DEFAULTS, REVIEWERS, REVIEW_TEXT, COLLECTIONS, DISCOUNTS
} from './lib/demoCatalogData.js';

const args = new Set(process.argv.slice(2));
const APPLY = args.has('--apply');
const CLEAN = args.has('--clean');
const WITH_IMAGES = !args.has('--no-images');
const FOLDER = 'products/demo';
const DAY = 86400000;
const here = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(here, 'out', 'demo-catalog');

if (APPLY && process.env.NODE_ENV === 'production' && !args.has('--i-know-this-is-prod')) {
  console.error('Refusing to write in production without --i-know-this-is-prod');
  process.exit(1);
}

const say = (...m) => console.log(APPLY ? '' : '[dry-run]', ...m);
const slug = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const days = (n) => new Date(Date.now() + n * DAY);
const rupees = (paise) => `\u20B9${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const reviewerRe = new RegExp(`@${REVIEWER_DOMAIN.replace(/\./g, '\\.')}$`);

/* ───────────────────────────── plan helpers (no database) ───────────────────────────── */

const catByKey = Object.fromEntries(CATEGORIES.map((c) => [c.slug, c]));
const where = (p) => [PET_TYPES.find((x) => x.slug === p.pet)?.name, catByKey[p.category]?.name, p.sub ? catByKey[p.sub]?.name : null].filter(Boolean).join(' \u203A ');
/** stable code for every demo product, in list order: DEMO-001, DEMO-002 ... (the test sheets use these) */
const demoCode = (i) => `DEMO-${String(i + 1).padStart(3, '0')}`;
const priceOf = (p, ctx) => (typeof p.price === 'function' ? p.price(ctx) : p.price);
const activeVariants = (p) => (p.variants || []).filter((v) => v.active !== false);
const totalStock = (p) => (p.variants?.length ? activeVariants(p).reduce((n, v) => n + v.stock, 0) : p.stock ?? PRODUCT_DEFAULTS.stock);
const varLabel = (v) => [v.color, v.size].filter(Boolean).join(' / ');

/** gallery images for a product: one per colour first (variant -> image mapping), then extra views */
const imagePlan = (p) => {
  const [motif, base] = p.art;
  const colours = [...new Set((p.variants || []).map((v) => v.color).filter(Boolean))];
  const list = colours.map((c) => ({ motif, palette: c, view: 0 }));
  const n = Math.max(p.imgs ?? PRODUCT_DEFAULTS.imgs, list.length);
  let view = colours.length ? 1 : 0;
  while (list.length < n) list.push({ motif, palette: colours[0] || base, view: view++ % 5 });
  return list;
};

const reviewPlan = (p) => (p.rev || []).map((r) => (Array.isArray(r) ? { rating: r[0], status: r[1] } : { rating: r, status: 'approved' }));
const aggregate = (ratings) => {
  const counts = [0, 0, 0, 0, 0];
  ratings.forEach((r) => counts[r - 1]++);
  const n = ratings.length;
  return { reviewCount: n, rating: n ? Math.round((ratings.reduce((a, b) => a + b, 0) / n) * 10) / 10 : 0, ratingCounts: counts };
};

/* ───────────────────────────── SCENARIOS.md ───────────────────────────── */

const esc = (t) => String(t).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const writeScenarios = (ctx) => {
  const L = [];
  const T = rupees(ctx.T);
  L.push('# Demo catalog: test scenarios', '',
    `Generated by \`scripts/seedDemoCatalog.js\`. Every demo product carries the tag \`${DEMO_TAG}\`. Free-shipping threshold used for the boundary products: **${T}**.`,
    'Use this as a test checklist: pick a row, open the product, check the "What to check" column.', '',
    `**Totals:** ${PRODUCTS.length} products, ${CATEGORIES.length} categories/subcategories, ${COLLECTIONS.length} collections, ${DISCOUNTS.length} discount codes, ${REVIEWERS.length} reviewers.`, '');

  L.push('## Taxonomy', '');
  for (const pt of PET_TYPES) {
    L.push(`- **${pt.name}**${pt.isActive ? '' : ' (INACTIVE)'}`);
    for (const c of CATEGORIES.filter((c) => c.pet === pt.slug && !c.parent)) {
      const subs = CATEGORIES.filter((s) => s.parent === c.slug);
      const n = PRODUCTS.filter((p) => p.category === c.slug).length;
      L.push(`  - ${c.name}${c.isActive ? '' : ' (INACTIVE)'}: group \`${c.group}\`, ${n} product(s), ${subs.length} subcategor${subs.length === 1 ? 'y' : 'ies'}${n === 0 && !subs.length ? ' (EMPTY)' : ''}`);
      for (const s of subs) L.push(`    - ${s.name}${s.isActive ? '' : ' (INACTIVE)'}: ${PRODUCTS.filter((p) => p.sub === s.slug).length} product(s)`);
    }
  }

  L.push('', '## Products', '', 'The **Code** column is the product code (stable: DEMO-001, DEMO-002 ...). Use it in the bulk import sheets and to find the product in the admin.', '', '| # | Code | Product | Where | Price | Stock | Variants | Scenario | What to check |', '|---|---|---|---|---|---|---|---|---|');
  PRODUCTS.forEach((p, i) => {
    const price = priceOf(p, ctx);
    const vInfo = p.variants?.length ? `${p.variants.length}${p.variants.some((v) => v.active === false) ? ` (${p.variants.filter((v) => v.active === false).length} inactive)` : ''}` : '-';
    const was = p.was ? ` (was ${rupees(typeof p.was === 'function' ? p.was(ctx) : p.was)})` : '';
    const flags = [p.isActive === false ? 'INACTIVE' : '', p.age != null && p.age < 30 ? 'NEW' : ''].filter(Boolean).join(' ');
    L.push(`| ${i + 1} | ${demoCode(i)} | ${esc(p.title.length > 70 ? p.title.slice(0, 67) + '...' : p.title)} ${flags ? `**${flags}**` : ''} | ${esc(where(p))} | ${rupees(price)}${was} | ${totalStock(p)} | ${vInfo} | ${esc(p.scn)} | ${esc(p.chk)} |`);
  });

  L.push('', '## Reviews', '', 'Only **approved** reviews count towards the rating shown on the product.', '', '| Product | Ratings given | Approved | Average | Notes |', '|---|---|---|---|---|');
  for (const p of PRODUCTS.filter((p) => p.rev?.length)) {
    const plan = reviewPlan(p); const ok = plan.filter((r) => r.status === 'approved').map((r) => r.rating); const a = aggregate(ok);
    const notes = [plan.some((r) => r.status === 'pending') ? '1 pending' : '', plan.some((r) => r.status === 'rejected') ? '1 rejected' : '', p.longReview ? 'first review is ~1,800 characters' : ''].filter(Boolean).join(', ');
    L.push(`| ${esc(p.title)} | ${plan.map((r) => r.rating).join(', ')} | ${a.reviewCount} | ${a.rating.toFixed(1)} | ${notes} |`);
  }

  L.push('', '## Collections', '', 'The 8 storefront collections (new-arrivals, bestsellers, sale-offers, atelier-gift-sets, organic-botanical-care, play-adventure, comfort-rest, everyday-essentials) come from `seedContent.js`; these demo products feed them.', '', '| Slug | Type | Menu | Home | Schedule / status | Scenario |', '|---|---|---|---|---|---|');
  for (const c of COLLECTIONS) {
    const sched = c.isActive === false ? 'INACTIVE' : c.startsInDays != null ? `${c.startsInDays > 0 ? 'starts in ' + c.startsInDays + ' days' : 'started ' + -c.startsInDays + ' days ago'}, ${c.endsInDays > 0 ? 'ends in ' + c.endsInDays + ' days' : 'ended ' + -c.endsInDays + ' days ago'}` : 'always';
    L.push(`| \`${c.slug}\` | ${c.type}${c.type === 'rule' ? ' `' + JSON.stringify(c.rules) + '`' : ` (${c.products.length} products)`} | ${c.showInMenu ? 'yes' : 'no'} | ${c.showOnHome ? 'yes' : 'no'} | ${sched} | ${esc(c.scn)} |`);
  }

  L.push('', '## Discount codes', '', 'Values: percentage = %, fixed = rupees. Dates are relative to the day the script ran.', '', '| Code | Discount | Rules | Scenario |', '|---|---|---|---|');
  for (const d of DISCOUNTS) {
    const val = d.type === 'percentage' ? `${d.value}%` : rupees(d.value);
    const rules = [d.minOrderValue ? `min ${rupees(d.minOrderValue)}` : '', d.maxDiscountAmount ? `cap ${rupees(d.maxDiscountAmount)}` : '', d.usageLimit ? `used ${d.usedCount || 0}/${d.usageLimit}` : '', d.firstTimeOnly ? 'first order only' : '', d.active === false ? 'inactive' : ''].filter(Boolean).join(', ') || '-';
    L.push(`| \`${d.code}\` | ${val} | ${rules} | ${esc(d.scn)} |`);
  }

  L.push('', '## Reviewers', '', 'Demo accounts created only so reviews can come from different people (one review per user per product). Their passwords are random: they are not meant to log in.', '', '| Name | Email | Pet |', '|---|---|---|');
  REVIEWERS.forEach((r) => L.push(`| ${r.name} | ${r.email} | ${r.petName} (${r.petBreed}) |`));
  L.push('', '## Not covered here (needs real accounts or orders)', '', '- Orders, order history, "verified purchase" reviews linked to an order, waitlist sign-ups (the back-in-stock job sends real e-mail), carts and wishlists.', '- Create those by testing with your own account against these products.', '');

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'SCENARIOS.md'), L.join('\n'));
};

/* ───────────────────────────── images ───────────────────────────── */

const loadSharp = async () => {
  try { return (await import('sharp')).default; }
  catch { console.error('Images need the "sharp" package to turn SVG into PNG.\nRun: npm i -D sharp   (or use --no-images)'); process.exit(1); }
};
const uploadPng = (cloudinary, buffer, publicId) =>
  new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream({ folder: FOLDER, public_id: publicId, overwrite: true, resource_type: 'image' }, (err, res) => (err ? reject(err) : resolve(res))).end(buffer);
  });

/* ── art for pet types, categories and collections: [motif, colour, view] drawn with the product artwork ── */
const PET_ART = { dogs: ['bone', 'Royal Purple', 0], cats: ['mouse', 'Golden Hour', 0], 'small-pets-demo': ['carrier', 'Sage', 0] };
const GROUP_MOTIF = { accessories: 'collar', toys: 'ball', beds: 'bed', feeding: 'bowl', 'treats-food': 'treats', grooming: 'brush', gifts: 'gift', health: 'bottle', travel: 'carrier', furniture: 'scratcher', habitats: 'mat' };
const CAT_MOTIF = {
  'dog-collars': 'collar', 'dog-leashes': 'leash', 'dog-harnesses': 'harness', 'dog-chew-toys': 'bone', 'dog-toys': 'rope',
  'cat-collars': 'collar', 'cat-harnesses': 'harness', 'cat-id-tags': 'tag', 'cat-leashes': 'leash', 'cat-interactive-toys': 'wand',
  'cat-plush-mice': 'mouse', 'cat-toys': 'mouse', 'cat-scratching-posts': 'scratcher', 'cat-feeding': 'fountain', 'cat-beds-sleeping': 'blanket'
};
const DOG_COLOURS = ['Royal Purple', 'Sky', 'Sage', 'Terracotta'];
const CAT_COLOURS = ['Golden Hour', 'Blush', 'Cream', 'Sage'];
const categoryArt = (c, i) => [CAT_MOTIF[c.slug] || GROUP_MOTIF[c.group] || 'tag', (c.pet === 'cats' ? CAT_COLOURS : DOG_COLOURS)[i % 4], c.parent ? 3 : 0];
const COLLECTION_ART = {
  'demo-all-dogs': ['collar', 'Royal Purple'], 'demo-all-cats': ['mouse', 'Golden Hour'], 'demo-under-500': ['tag', 'Cream'], 'demo-premium': ['gift', 'Golden Hour'],
  'demo-in-stock-dogs': ['bowl', 'Sage'], 'demo-puppy-picks': ['ball', 'Blush'], 'demo-senior-care': ['blanket', 'Cream'], 'demo-ceramic': ['bowl', 'Terracotta'],
  'demo-night-walk': ['leash', 'Midnight'], 'demo-featured': ['treats', 'Royal Purple'], 'demo-staff-picks': ['gift', 'Royal Purple'], 'demo-single-product': ['scratcher', 'Sky'],
  'demo-empty': ['mat', 'Cream'], 'demo-inactive': ['carrier', 'Sage'], 'demo-coming-soon': ['wand', 'Blush'], 'demo-expired': ['bottle', 'Terracotta'], 'demo-live-now': ['harness', 'Sky']
};
/** every pet type / category / collection image to draw: key (also the Cloudinary public id) -> art spec */
const taxoPlan = () => {
  const m = new Map();
  for (const pt of PET_TYPES) { const [motif, palette, view] = PET_ART[pt.slug] || ['tag', 'Royal Purple', 0]; m.set(`pet-${pt.slug}`, { motif, palette, view }); }
  CATEGORIES.forEach((c, i) => { const [motif, palette, view] = categoryArt(c, i); m.set(`cat-${c.pet}-${c.slug}`, { motif, palette, view }); });
  for (const c of COLLECTIONS) { const [motif, palette] = COLLECTION_ART[c.slug] || ['tag', 'Royal Purple']; m.set(`col-${c.slug}`, { motif, palette, view: 1 }); }
  return m;
};
const isDemoImage = (im) => !!im?.publicId && (im.publicId.startsWith(`${FOLDER}/`) || im.publicId.startsWith('demo-placeholder/'));
/** the model must really have an `image` field, otherwise mongoose would silently drop it */
const hasImageField = (Model) => !!(Model.schema.path('image') || Model.schema.path('image.url'));

/* ───────────────────────────── run ───────────────────────────── */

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
const dbName = mongoose.connection.name;
console.log(`Database: ${dbName}${APPLY ? '' : '  (dry run)'}`);
if (APPLY && !args.has('--any-db') && !/dev|test|demo|staging|local/i.test(dbName)) {
  console.error(`Refusing to write to database "${dbName}": its name does not look like a dev/test database.\nIf this really is the one you want, re-run with --any-db.`);
  await mongoose.disconnect();
  process.exit(1);
}

let cloudinary = null;
try {
  const settings = await Settings.get();
  const ctx = { T: settings.freeShippingThreshold ?? 99900 };

  if (CLEAN) {
    /* ───────── clean: reverse order, only what this script created ───────── */
    const n = { discounts: 0, collections: 0, reviews: 0, products: 0, images: 0, reviewers: 0, categories: 0, petTypes: 0, imagesUnset: 0 };

    for (const d of DISCOUNTS) if (await Discount.exists({ code: d.code })) { n.discounts++; say(`- discount ${d.code}`); if (APPLY) await Discount.deleteOne({ code: d.code }); }
    const publicIds = new Set();
    const keepId = (im) => { if (im?.publicId?.startsWith(`${FOLDER}/`)) publicIds.add(im.publicId); };
    for (const c of COLLECTIONS) {
      const doc = await Collection.findOne({ slug: c.slug }).select('_id image').lean();
      if (!doc) continue;
      n.collections++; say(`- collection ${c.slug}`); keepId(doc.image);
      if (APPLY) await Collection.deleteOne({ _id: doc._id });
    }

    const demoProducts = await Product.find({ tags: DEMO_TAG }).select('_id title images').lean();
    const demoUsers = await User.find({ email: reviewerRe }).select('_id').lean();
    const rv = await Review.countDocuments({ $or: [{ productId: { $in: demoProducts.map((p) => p._id) } }, { userId: { $in: demoUsers.map((u) => u._id) } }] });
    n.reviews = rv; if (rv) say(`- ${rv} review(s)`);
    if (APPLY && rv) await Review.deleteMany({ $or: [{ productId: { $in: demoProducts.map((p) => p._id) } }, { userId: { $in: demoUsers.map((u) => u._id) } }] });

    for (const p of demoProducts) { n.products++; say(`- product "${p.title.slice(0, 70)}"`); (p.images || []).forEach((i) => i.publicId?.startsWith(`${FOLDER}/`) && publicIds.add(i.publicId)); }
    if (APPLY && demoProducts.length) await Product.deleteMany({ _id: { $in: demoProducts.map((p) => p._id) } });

    if (demoUsers.length) { n.reviewers = demoUsers.length; say(`- ${demoUsers.length} demo reviewer(s)`); if (APPLY) await User.deleteMany({ email: reviewerRe }); }

    const demoCatSlugs = CATEGORIES.map((c) => c.slug);
    const petDocs = Object.fromEntries((await PetType.find({ slug: { $in: PET_TYPES.map((p) => p.slug) } }).select('slug image').lean()).map((p) => [p.slug, p]));
    const unsetDemoImage = async (Model, doc, label) => { // record is kept: remove only OUR image from it, never one that is yours
      if (!isDemoImage(doc.image)) return;
      n.imagesUnset++; say(`  ~ removed demo image from kept ${label}`); keepId(doc.image);
      if (APPLY) await Model.updateOne({ _id: doc._id }, { $unset: { image: 1 } });
    };
    for (const c of [...CATEGORIES].reverse()) {
      const pet = petDocs[c.pet];
      const doc = pet && (await Category.findOne({ petType: pet._id, slug: c.slug }).select('_id image').lean());
      if (!doc) continue;
      if ((await Product.exists({ $or: [{ category: doc._id }, { subcategory: doc._id }], tags: { $ne: DEMO_TAG } })) || (await Category.exists({ parent: doc._id, slug: { $nin: demoCatSlugs } }))) {
        console.log(`  kept category "${c.name}" (still has products or children that are not demo data)`);
        await unsetDemoImage(Category, doc, `category "${c.name}"`);
        continue;
      }
      n.categories++; say(`- category ${c.slug}`); keepId(doc.image); if (APPLY) await Category.deleteOne({ _id: doc._id });
    }
    for (const pt of PET_TYPES) {
      const doc = petDocs[pt.slug]; if (!doc) continue;
      if (pt.base || (await Category.exists({ petType: doc._id, slug: { $nin: demoCatSlugs } }))) { await unsetDemoImage(PetType, doc, `pet type ${pt.slug}`); continue; }
      n.petTypes++; say(`- pet type ${pt.slug}`); keepId(doc.image); if (APPLY) await PetType.deleteOne({ _id: doc._id });
    }

    n.images = publicIds.size;
    if (APPLY && publicIds.size) {
      cloudinary ||= (await import('../config/cloudinary.js')).default;
      for (const id of publicIds) { try { await cloudinary.uploader.destroy(id); } catch (e) { console.error('  Cloudinary cleanup failed:', id, e.message); } }
    }

    console.log(`\n${APPLY ? 'Removed' : 'Would remove'}: ${n.products} products, ${n.images} images, ${n.reviews} reviews, ${n.reviewers} reviewers, ${n.categories} categories, ${n.petTypes} pet types, ${n.collections} collections, ${n.discounts} discount codes.${n.imagesUnset ? ` Demo image removed from ${n.imagesUnset} kept record(s).` : ''}`);
    console.log('Dogs and Cats pet types are base data and are never removed. Carts/wishlists that reference demo products are not touched.');
    if (!APPLY) console.log('Dry run only. Re-run with --clean --apply to delete.');
  } else {
    /* ───────── create ───────── */
    writeScenarios(ctx);
    // artwork previews (SVG) are always written so you can look at them without touching anything
    const plans = new Map();
    for (const p of PRODUCTS) for (const spec of imagePlan(p)) plans.set(imageKey(spec), spec);
    fs.mkdirSync(path.join(OUT_DIR, 'art'), { recursive: true });
    for (const [k, spec] of plans) fs.writeFileSync(path.join(OUT_DIR, 'art', `${k}.svg`), productSvg(spec));
    const taxo = taxoPlan();
    for (const [k, spec] of taxo) fs.writeFileSync(path.join(OUT_DIR, 'art', `${k}.svg`), productSvg(spec));

    const sharp = APPLY && WITH_IMAGES ? await loadSharp() : null;
    if (APPLY && WITH_IMAGES) cloudinary = (await import('../config/cloudinary.js')).default;
    const imgCache = new Map();
    const getImage = async (spec, productKey) => {
      const key = imageKey(spec);
      if (!WITH_IMAGES) return { url: `https://placehold.co/800x800/${COLOURS[spec.palette].hex.slice(1)}/FAF6F1/png?text=${encodeURIComponent(spec.motif)}`, publicId: `demo-placeholder/${productKey}-${key}` };
      if (!imgCache.has(key)) {
        const png = await sharp(Buffer.from(productSvg(spec))).png({ compressionLevel: 9 }).toBuffer();
        const res = await uploadPng(cloudinary, png, key);
        imgCache.set(key, { url: res.secure_url, publicId: res.public_id });
      }
      return imgCache.get(key);
    };

    const made = { pets: 0, cats: 0, products: 0, skipped: 0, reviewers: 0, reviews: 0, collections: 0, discounts: 0, imagesAdded: 0 };

    /** image for a pet type / category / collection, uploaded once; a placeholder URL with --no-images */
    const getTaxoImage = async (key) => {
      const spec = taxo.get(key);
      if (!WITH_IMAGES) return { url: `https://placehold.co/800x800/${COLOURS[spec.palette].hex.slice(1)}/FAF6F1/png?text=${encodeURIComponent(spec.motif)}`, publicId: `demo-placeholder/${key}` };
      if (!imgCache.has(key)) {
        const png = await sharp(Buffer.from(productSvg(spec))).png({ compressionLevel: 9 }).toBuffer();
        const res = await uploadPng(cloudinary, png, key);
        imgCache.set(key, { url: res.secure_url, publicId: res.public_id });
      }
      return imgCache.get(key);
    };
    const imageOk = { pet: hasImageField(PetType), cat: hasImageField(Category), col: hasImageField(Collection) };
    for (const [k, v] of Object.entries({ 'pet types': imageOk.pet, categories: imageOk.cat, collections: imageOk.col })) if (!v) console.warn(`WARNING: the ${k} model has no \`image\` field, so no demo images are added to ${k}.`);
    /** an existing record without an image gets one; a record that already has an image is never touched */
    const backfill = async (Model, ok, doc, key, label) => {
      if (!ok || doc.image?.url) return;
      made.imagesAdded++; say(`  ~ ${label}: adding demo image`);
      if (APPLY) await Model.updateOne({ _id: doc._id }, { $set: { image: await getTaxoImage(key) } });
    };

    /* pet types */
    const petId = {};
    for (const pt of PET_TYPES) {
      const found = await PetType.findOne({ slug: pt.slug }).select('_id image').lean();
      if (found) { petId[pt.slug] = found._id; await backfill(PetType, imageOk.pet, found, `pet-${pt.slug}`, `pet type ${pt.slug}`); continue; }
      made.pets++; say(`+ pet type ${pt.slug}${pt.isActive ? '' : ' (inactive)'}`);
      if (APPLY) petId[pt.slug] = (await PetType.create({ slug: pt.slug, name: pt.name, sortOrder: pt.sortOrder, isActive: pt.isActive, description: pt.description, ...(imageOk.pet ? { image: await getTaxoImage(`pet-${pt.slug}`) } : {}) }))._id;
    }

    /* categories (parents are listed before their subcategories) */
    const catId = {};
    for (const [i, c] of CATEGORIES.entries()) {
      const pid = petId[c.pet];
      const found = pid && (await Category.findOne({ petType: pid, slug: c.slug }).select('_id image').lean());
      if (found) { catId[c.slug] = found._id; await backfill(Category, imageOk.cat, found, `cat-${c.pet}-${c.slug}`, `category ${c.slug}`); continue; }
      made.cats++; say(`+ category ${c.parent ? '  \u21B3 ' : ''}${c.name}${c.isActive ? '' : ' (inactive)'}`);
      if (APPLY) catId[c.slug] = (await Category.create({ petType: pid, parent: c.parent ? catId[c.parent] : null, name: c.name, slug: c.slug, group: c.group, sortOrder: i, isActive: c.isActive, ...(imageOk.cat ? { image: await getTaxoImage(`cat-${c.pet}-${c.slug}`) } : {}) }))._id;
    }

    /* reviewers */
    const reviewerId = [];
    for (const r of REVIEWERS) {
      const found = await User.findOne({ email: r.email }).select('_id').lean();
      if (found) { reviewerId.push(found._id); continue; }
      made.reviewers++; say(`+ reviewer ${r.email}`);
      if (APPLY) reviewerId.push((await User.create({ name: r.name, email: r.email, passwordHash: crypto.randomBytes(18).toString('hex'), role: 'user' }))._id);
    }

    /* products, pass 1 */
    const productId = {};
    for (const p of PRODUCTS) {
      const found = await Product.findOne({ title: p.title, tags: DEMO_TAG }).select('_id').lean();
      if (found) {
        productId[p.key] = found._id; made.skipped++;
        // products seeded before codes existed: give them their demo code (a product that already has a code keeps it)
        if (APPLY) await Product.collection.updateOne({ _id: found._id, $or: [{ productCode: { $exists: false } }, { productCode: null }, { productCode: '' }] }, { $set: { productCode: demoCode(PRODUCTS.indexOf(p)) } });
        continue;
      }
      made.products++;
      say(`+ product [${where(p)}] "${p.title.length > 60 ? p.title.slice(0, 57) + '...' : p.title}"  (${p.variants?.length ? p.variants.length + ' variants, ' : ''}${imagePlan(p).length} image${imagePlan(p).length > 1 ? 's' : ''}, stock ${totalStock(p)})`);
      if (!APPLY) continue;

      const images = [];
      const byColour = {};
      for (const spec of imagePlan(p)) { const im = await getImage(spec, p.key); images.push(im); if (spec.view === 0 && !byColour[spec.palette]) byColour[spec.palette] = im.publicId; }
      const doc = {
        title: p.title, description: p.desc, price: priceOf(p, ctx), originalPrice: p.was ? (typeof p.was === 'function' ? p.was(ctx) : p.was) : 0,
        images, petType: petId[p.pet], category: catId[p.category], subcategory: p.sub ? catId[p.sub] : null,
        productCode: demoCode(PRODUCTS.indexOf(p)), tags: [...(p.tags || []), DEMO_TAG], inventory: p.stock ?? PRODUCT_DEFAULTS.stock, isActive: p.isActive !== false,
        isFeatured: !!p.feat, isBestseller: !!p.best, badges: p.badges || [], shortDescription: p.short || '', brandLine: p.brand || '',
        highlights: p.hi || [], sections: (p.secs || []).map(([title, body]) => ({ key: slug(title), title, body })),
        lifeStage: p.life || '', material: p.mat || '', soldCount: p.sold || 0,
        dimensions: { length: p.dim?.[0] ?? 10, breadth: p.dim?.[1] ?? 10, height: p.dim?.[2] ?? 10, weight: p.wt ?? 0.5 }
      };
      if (p.color) doc.color = p.color;
      if (p.size) doc.size = p.size;
      if (p.eng) doc.personalization = { enabled: true, label: p.eng.label || 'Engraving', maxLines: p.eng.lines, maxCharsPerLine: p.eng.chars, fee: p.eng.fee || 0, required: !!p.eng.req, instructions: p.eng.instr || '' };
      if (p.variants?.length) {
        doc.variants = p.variants.map((v) => {
          const out = { inventory: v.stock, isActive: v.active !== false };
          if (v.color) { out.color = { name: v.color, hex: COLOURS[v.color].hex }; if (byColour[v.color]) out.imagePublicId = byColour[v.color]; }
          if (v.size) out.size = { label: v.size, range: v.range };
          if (v.price != null) out.price = v.price;
          if (v.originalPrice != null) out.originalPrice = v.originalPrice;
          return out;
        });
      }
      const created = await Product.create(doc);
      productId[p.key] = created._id;
      // "new" vs "old": backdate through the driver (hooks and timestamps skipped)
      const at = new Date(Date.now() - (p.age ?? PRODUCT_DEFAULTS.age) * DAY);
      await Product.collection.updateOne({ _id: created._id }, { $set: { createdAt: at, updatedAt: at } });
    }

    /* products, pass 2: related products (needs every id) */
    let related = 0;
    if (APPLY) {
      for (const p of PRODUCTS.filter((p) => p.rel?.length)) {
        const ids = p.rel.map((k) => productId[k]).filter(Boolean);
        if (!ids.length || !productId[p.key]) continue;
        await Product.updateOne({ _id: productId[p.key] }, { $set: { relatedProducts: ids } }); related++;
      }
    } else related = PRODUCTS.filter((p) => p.rel?.length).length;
    say(`+ related products linked on ${related} product(s)`);

    /* reviews + the product's rating fields, kept in step with them */
    for (const p of PRODUCTS.filter((p) => p.rev?.length)) {
      const plan = reviewPlan(p);
      const approved = plan.filter((r) => r.status === 'approved').map((r) => r.rating);
      say(`+ ${plan.length} review(s) on "${p.title.slice(0, 50)}"  (approved: ${approved.length}, avg ${aggregate(approved).rating.toFixed(1)})`);
      if (!APPLY) made.reviews += plan.length;
      if (!APPLY || !productId[p.key]) continue;
      const label = p.variants?.length ? varLabel(activeVariants(p)[0]) : '';
      for (const [k, r] of plan.entries()) {
        const user = reviewerId[k % reviewerId.length], who = REVIEWERS[k % REVIEWERS.length];
        if (await Review.exists({ productId: productId[p.key], userId: user })) continue;
        const [title, text] = REVIEW_TEXT[r.rating][k % REVIEW_TEXT[r.rating].length];
        const body = p.longReview && k === 0 ? Array.from({ length: 14 }, () => text).join(' ').slice(0, 1900) : text;
        const rev = await Review.create({ productId: productId[p.key], userId: user, rating: r.rating, title, body, petName: who.petName, petBreed: who.petBreed, variantLabel: label, verified: r.status === 'approved' && k % 3 !== 2, status: r.status });
        const at = new Date(Date.now() - (6 + k * 9) * DAY);
        await Review.collection.updateOne({ _id: rev._id }, { $set: { createdAt: at, updatedAt: at } });
        made.reviews++;
      }
      const ok = (await Review.find({ productId: productId[p.key], status: 'approved' }).select('rating').lean()).map((x) => x.rating);
      await Product.collection.updateOne({ _id: productId[p.key] }, { $set: aggregate(ok) });
    }

    /* collections */
    for (const [i, c] of COLLECTIONS.entries()) {
      const existing = await Collection.findOne({ slug: c.slug }).select('_id image').lean();
      if (existing) { await backfill(Collection, imageOk.col, existing, `col-${c.slug}`, `collection ${c.slug}`); continue; }
      made.collections++; say(`+ collection ${c.slug} (${c.type})`);
      if (!APPLY) continue;
      await Collection.create({
        name: c.name, slug: c.slug, description: c.scn, type: c.type, rules: c.rules || {}, productIds: (c.products || []).map((k) => productId[k]).filter(Boolean),
        badgeLabel: c.badgeLabel || '', showInMenu: !!c.showInMenu, showOnHome: !!c.showOnHome, sortOrder: 100 + i, isActive: c.isActive !== false,
        ...(c.startsInDays != null ? { startsAt: days(c.startsInDays) } : {}), ...(c.endsInDays != null ? { endsAt: days(c.endsInDays) } : {}),
        ...(imageOk.col ? { image: await getTaxoImage(`col-${c.slug}`) } : {})
      });
    }

    /* discount codes */
    for (const d of DISCOUNTS) {
      if (await Discount.exists({ code: d.code })) continue;
      made.discounts++; say(`+ discount ${d.code}`);
      if (!APPLY) continue;
      const { scn, startsInDays, endsInDays, usedByReviewer, ...fields } = d;
      await Discount.create({ ...fields, ...(startsInDays != null ? { startsAt: days(startsInDays) } : {}), ...(endsInDays != null ? { endsAt: days(endsInDays) } : {}), ...(usedByReviewer != null ? { usedBy: [reviewerId[usedByReviewer]] } : {}) });
    }

    console.log(`\n${APPLY ? 'Created' : 'Would create'}: ${made.pets} pet types, ${made.cats} categories, ${made.products} products${APPLY && WITH_IMAGES ? ` (${imgCache.size} images uploaded)` : ''}, ${made.reviewers} reviewers, ${made.reviews} reviews, ${made.collections} collections, ${made.discounts} discount codes. Demo images added to existing records: ${made.imagesAdded}. Skipped products (already exist): ${made.skipped}.`);
    console.log(`Test checklist: ${path.relative(process.cwd(), path.join(OUT_DIR, 'SCENARIOS.md'))}   Artwork previews: ${path.relative(process.cwd(), path.join(OUT_DIR, 'art'))}`);
    if (!APPLY) console.log('Dry run only. Re-run with --apply to write.');
    else console.log('Done. The home feed is cached for 60 s: refresh the storefront after a minute (or restart the API).');
  }
} finally {
  await mongoose.disconnect();
}
