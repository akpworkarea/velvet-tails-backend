// backend/scripts/lib/demoCatalogData.js
//
// The content of the demo catalog: pet types, categories, products (one scenario each), reviewers + reviews,
// collections and discount codes. Pure data: no database access here. All money is in PAISE.
//
// Every product carries `scn` (the scenario it covers) and `chk` (what to check): they feed SCENARIOS.md.

import { COLOURS } from './demoProductArt.js';

export const DEMO_TAG = 'demo-seed';
export const REVIEWER_DOMAIN = 'demo-seed.invalid';
export const DISCOUNT_PREFIX = 'DEMO-';

/* ───────────── helpers ───────────── */

const fit = (text, n) => { let t = text; while (t.length < n) t += ' Extra'; t = t.slice(0, n); return t.endsWith(' ') ? t.slice(0, -1) + 'x' : t; };
const SZ = {
  dog4: [['XS', '8" – 11"'], ['S', '11" – 15"'], ['M', '14" – 20"'], ['L', '18" – 26"']],
  dog5: [['XS', 'Chest 30–40 cm'], ['S', 'Chest 40–52 cm'], ['M', 'Chest 52–64 cm'], ['L', 'Chest 64–78 cm'], ['XL', 'Chest 78–95 cm']],
  cat2: [['S', '7" – 9"'], ['M', '9" – 12"']],
  cat3: [['S', 'Chest 24–32 cm'], ['M', 'Chest 30–40 cm'], ['L', 'Chest 38–48 cm']],
  bed4: [['S', '45 x 35 cm'], ['M', '60 x 45 cm'], ['L', '80 x 60 cm'], ['XL', '100 x 75 cm']],
  bed3: [['S', '40 x 30 cm'], ['M', '50 x 40 cm'], ['L', '60 x 45 cm']]
};
/** build variants: colours x sizes, `tweak(v, i)` can edit each one */
const vs = (colours, sizes, base, tweak = () => {}) => {
  const out = [];
  for (const c of colours.length ? colours : [null]) for (const s of sizes.length ? sizes : [null]) {
    const v = { color: c, size: s ? s[0] : null, range: s ? s[1] : null, stock: base.stock ?? 10, active: true };
    if (base.price) v.price = base.price;
    tweak(v, out.length); out.push(v);
  }
  return out;
};
const std = (material, fit_) => [
  ['Materials', material],
  ['Size & Fit', fit_],
  ['Care', 'Wipe clean with a damp cloth. Air dry away from direct heat. Do not bleach.'],
  ['Shipping', 'Ships within 2–4 business days. Free delivery above the free-shipping threshold.']
];

const LONG_TITLE = fit('Velvet Tails Atelier Signature Padded Adjustable Reflective All-Weather Waterproof Quick-Release Dog Collar with Gold Hardware, Hand-Stitched Edges, Soft Fleece Lining and Engravable Paw Tag for Everyday Adventures', 200);
const LONG_DESC = (() => {
  const parts = [
    'Made for the dog who treats every walk like a red-carpet event.',
    'The collar is padded with soft fleece and stitched by hand along every edge.',
    'Polished gold hardware will not rust in the monsoon.',
    'Reflective thread catches headlights from far away, so evening strolls stay safe without looking sporty.',
    'The quick-release buckle opens with one hand, which matters when the leash is tangled and a squirrel has just appeared.',
    'Wipe it clean with a damp cloth and it looks new again.',
    'Long copy like this is here on purpose, to check that wrapping and truncation behave on cards, product pages and search results.'
  ];
  let t = '', i = 0;
  while ((t + ' ' + parts[i % parts.length]).length <= 1995) { t += (t ? ' ' : '') + parts[i % parts.length]; i++; }
  return t;
})();

/* ───────────── taxonomy ───────────── */
// Dogs and Cats are BASE data (created if missing, never removed by --clean). Everything else is demo.

export const PET_TYPES = [
  { slug: 'dogs', name: 'Dogs', sortOrder: 1, isActive: true, base: true, description: 'Collars, toys, beds and everything for dogs.' },
  { slug: 'cats', name: 'Cats', sortOrder: 2, isActive: true, base: true, description: 'Little luxuries for curious cats.' },
  { slug: 'small-pets-demo', name: 'Small Pets (inactive demo)', sortOrder: 9, isActive: false, base: false, description: 'An inactive pet type that still has a product: it must stay hidden.' }
];

// pet, slug, name, group, parent (slug), active
const cat = (pet, slug, name, group, parent = null, isActive = true) => ({ pet, slug, name, group, parent, isActive });
export const CATEGORIES = [
  // Dogs
  cat('dogs', 'dog-collars-leashes', 'Dog Collars & Leashes', 'accessories'),      // 3 subcategories
  cat('dogs', 'dog-collars', 'Dog Collars', 'accessories', 'dog-collars-leashes'),
  cat('dogs', 'dog-leashes', 'Dog Leashes', 'accessories', 'dog-collars-leashes'),
  cat('dogs', 'dog-harnesses', 'Dog Harnesses', 'accessories', 'dog-collars-leashes'),
  cat('dogs', 'dog-toys', 'Dog Toys', 'toys'),                                       // 1 subcategory
  cat('dogs', 'dog-chew-toys', 'Chew Toys', 'toys', 'dog-toys'),
  cat('dogs', 'dog-beds', 'Dog Beds', 'beds'),                                      // none
  cat('dogs', 'dog-feeding', 'Dog Feeding', 'feeding'),
  cat('dogs', 'dog-treats-food', 'Dog Treats & Food', 'treats-food'),
  cat('dogs', 'dog-grooming', 'Dog Grooming', 'grooming'),
  cat('dogs', 'dog-gift-sets', 'Dog Gift Sets', 'gifts'),
  cat('dogs', 'dog-health-wellness', 'Dog Health & Wellness', 'health'),           // EMPTY category
  cat('dogs', 'dog-travel', 'Dog Travel Accessories', 'travel', null, false),       // INACTIVE category with products
  // Cats
  cat('cats', 'cat-accessories', 'Cat Accessories', 'accessories'),                 // 3 active + 1 inactive subcategory
  cat('cats', 'cat-collars', 'Cat Collars', 'accessories', 'cat-accessories'),
  cat('cats', 'cat-harnesses', 'Cat Harnesses', 'accessories', 'cat-accessories'),
  cat('cats', 'cat-id-tags', 'ID Tags', 'accessories', 'cat-accessories'),
  cat('cats', 'cat-leashes', 'Cat Leashes', 'accessories', 'cat-accessories', false),
  cat('cats', 'cat-toys', 'Cat Toys', 'toys'),                                      // 2 subcategories
  cat('cats', 'cat-interactive-toys', 'Interactive Toys', 'toys', 'cat-toys'),
  cat('cats', 'cat-plush-mice', 'Plush & Mice', 'toys', 'cat-toys'),
  cat('cats', 'cat-beds-sleeping', 'Cat Beds & Sleeping', 'beds'),
  cat('cats', 'cat-scratchers', 'Scratchers & Furniture', 'furniture'),             // 1 subcategory
  cat('cats', 'cat-scratching-posts', 'Scratching Posts', 'furniture', 'cat-scratchers'),
  cat('cats', 'cat-grooming-hygiene', 'Cat Grooming & Hygiene', 'grooming'),
  cat('cats', 'cat-feeding', 'Cat Feeding & Water Bowls', 'feeding'),
  cat('cats', 'cat-treats-food', 'Cat Treats & Food', 'treats-food'),
  // inactive pet type
  cat('small-pets-demo', 'small-pet-habitats', 'Small Pet Habitats', 'habitats')
];

/* ───────────── products ───────────── */
// Defaults: stock 25, age 120 days (so NOT "new"), no discount, no variants, one image.

const P = [];
const add = (key, pet, category, sub, title, o) => P.push({ key, pet, category, sub, title, ...o });
const HI = (...l) => l.map((label) => ({ label }));

/* ---------- DOGS ---------- */
add('dog-velvet-collar', 'dogs', 'dog-collars-leashes', 'dog-collars', 'Velvet Plush Collar', {
  desc: 'Soft-padded velvet collar with gold hardware, made for everyday adventures and every walk in between. Plush on the neck, bold in the park.',
  short: 'Soft padding. Big personality.', brand: 'THE VELVET TAILS ATELIER', price: 149900, was: 189900, feat: true, best: true, sold: 1840, age: 200,
  badges: ['Handcrafted', 'Atelier'], tags: ['collar', 'velvet', 'plush', 'night-walk'], mat: 'Velvet', life: 'adult', imgs: 5,
  hi: HI('Padded neck', 'Gold hardware', 'Reflective stitching', 'Engravable tag'),
  secs: std('Velvet outer, fleece lining, zinc-alloy gold hardware.', 'Choose the size by neck circumference. Two fingers should fit under the collar.'),
  eng: { label: 'Tag engraving', lines: 2, chars: 15, fee: 0, instr: 'Optional. Name on line 1, phone number on line 2.' },
  variants: vs(['Royal Purple', 'Golden Hour', 'Midnight'], SZ.dog4, { stock: 12 }),
  art: ['collar', 'Royal Purple'], rel: ['dog-night-leash', 'dog-comfort-harness', 'dog-gold-id-tag', 'dog-leather-lead', 'cat-velvet-bell-collar', 'dog-reflective-vest'],
  rev: [5, 5, 5, 5, 4, 5, 4, 3, 5, 2, 5, 4], longReview: true,
  scn: '12 variants (3 colours x 4 sizes), per-colour images, fully loaded content, optional free engraving, six related products, 5 images, 12 reviews (more than one page).',
  chk: 'Colour switch changes the image; size picker; engraving optional; "complete the look" shows 6; reviews paginate; rating bars add up.'
});
add('dog-night-leash', 'dogs', 'dog-collars-leashes', 'dog-leashes', 'Night Walk Reflective Leash', {
  desc: 'A reflective leash with a plush handle, designed to keep you both easy to spot on evening and early-morning walks.',
  short: 'Reflective, plush and impossible to miss.', brand: 'AFTER DARK EDIT', price: 79900, age: 3, sold: 210, tags: ['leash', 'night-walk', 'reflective'], imgs: 2,
  variants: vs(['Royal Purple', 'Midnight', 'Sage'], [], { stock: 8 }, (v, i) => { if (i === 1) { v.price = 84900; } if (i === 2) { v.stock = 0; } }),
  art: ['leash', 'Royal Purple'], rev: [5, 4, 4], mat: 'Reflective nylon',
  scn: 'Colour-only variants, one variant with its own price, one variant sold out, NEW arrival (3 days old).',
  chk: 'Card shows "from" price; picking Midnight changes the price; Sage is disabled/sold out; "New" badge shows; appears in New Arrivals.'
});
add('dog-comfort-harness', 'dogs', 'dog-collars-leashes', 'dog-harnesses', 'Everyday Comfort Harness', {
  desc: 'A breathable no-pull harness with padded chest panels. Easy to put on, hard to slip out of.',
  price: 129900, sold: 95, tags: ['harness'], imgs: 1, mat: 'Air mesh',
  variants: vs([], SZ.dog5, { stock: 6 }, (v, i) => { if (i === 4) v.active = false; }),
  art: ['harness', 'Sky'], rev: [1, 2, 1, 2, 3],
  scn: 'Size-only variants (5), one size inactive (XL must not be offered). Low-rated product (avg ~1.8).',
  chk: 'XL is not selectable; rating shows ~1.8; rating bars skew to 1-2 stars.'
});
add('dog-leather-lead', 'dogs', 'dog-collars-leashes', 'dog-leashes', 'Classic Leather Lead', {
  desc: 'A hand-finished leather lead that softens with every walk. One colour, one size, built to last.',
  price: 219900, sold: 40, tags: ['leash', 'leather'], mat: 'Leather', imgs: 1,
  variants: [{ color: 'Terracotta', size: 'M', range: '4 ft', stock: 14, active: true }], art: ['leash', 'Terracotta'],
  scn: 'A SINGLE variant (colour + size).', chk: 'Product page still asks for/pre-selects the only option; add to cart works without a manual pick.'
});
add('dog-gold-id-tag', 'dogs', 'dog-collars-leashes', null, 'Gold Paw ID Tag', {
  desc: 'A solid gold-tone paw tag, engraved with your pet\u2019s name and your number. Made just for them.',
  price: 29900, stock: 200, sold: 560, tags: ['id-tag', 'engraved', 'personalised'], imgs: 2, mat: 'Brass',
  eng: { label: 'Engraving', lines: 2, chars: 15, fee: 0, req: true, instr: 'Line 1: pet name. Line 2: your phone number.' },
  art: ['tag', 'Golden Hour'],
  scn: 'REQUIRED engraving (2 lines x 15 chars), placed directly in a category that has subcategories (no subcategory).',
  chk: 'Cannot add to cart without engraving text; limits enforced; shows under the parent category but in no subcategory.'
});
add('dog-rope-tug', 'dogs', 'dog-toys', 'dog-chew-toys', 'Rope Tug Chew Toy', {
  desc: 'Twisted cotton rope tug for playtime.', price: 34900, stock: 1, imgs: 1, art: ['rope', 'Blush'],
  scn: 'BARE MINIMUM product (only required fields), stock exactly 1, one image, no related products, no reviews.',
  chk: 'Page renders with no optional blocks and no empty gaps; "Only 1 left"; quantity capped at 1.'
});
add('dog-fetch-ball', 'dogs', 'dog-toys', null, 'Bouncy Fetch Ball', {
  desc: 'A high-bounce rubber ball sized for puppies and small dogs. Floats too, for the lake-loving kind.',
  price: 24900, stock: 0, life: 'puppy', tags: ['toy', 'ball', 'puppy'], mat: 'Natural rubber', imgs: 1, art: ['ball', 'Golden Hour'], rel: ['dog-rope-tug'], sold: 320,
  scn: 'Stock ZERO (sold out / waitlist), puppy life stage, one related product.',
  chk: 'Sold-out state on card and page, waitlist form shown, add to cart disabled, excluded by "in stock" filter.'
});
add('dog-squeaky-bone', 'dogs', 'dog-toys', 'dog-chew-toys', 'Squeaky Plush Bone', {
  desc: 'A soft plush bone with a gentle squeaker and reinforced seams, for cuddles and light play.',
  price: 39900, was: 49900, stock: 3, life: 'puppy', sold: 75, tags: ['toy', 'plush', 'puppy'], mat: 'Plush', imgs: 2, art: ['bone', 'Royal Purple'],
  rel: ['dog-rope-tug', 'dog-fetch-ball'], rev: [3, 4],
  scn: 'LOW stock (3), a discount (20%), two related products, two reviews.', chk: '"Only 3 left" notice; strikethrough price and % off; sale badge.'
});
add('dog-ortho-bed', 'dogs', 'dog-beds', null, 'Atelier Orthopedic Memory Foam Bed', {
  desc: 'A deep memory-foam bed with a removable velvet cover, made for senior joints and long, happy naps.',
  short: 'Cloud-soft support for sleepy seniors.', brand: 'COMFORT & REST', price: 1499900, feat: true, sold: 28, life: 'senior', mat: 'Memory foam',
  tags: ['bed', 'orthopedic', 'senior'], badges: ['Atelier'], imgs: 3, wt: 6.5, dim: [100, 75, 20],
  hi: HI('Memory foam', 'Washable cover', 'Non-slip base'), secs: std('Memory foam core, velvet cover.', 'Choose a size 10 cm longer than your dog while stretched out.'),
  variants: vs([], SZ.bed4, { stock: 4 }, (v, i) => { v.price = [1499900, 1899900, 2499900, 2999900][i]; if (i === 1) v.originalPrice = 2299900; }),
  art: ['bed', 'Royal Purple'], rev: [5, 4, 5],
  scn: 'EXPENSIVE (up to Rs 29,999), HEAVY (6.5 kg, large dimensions), every size has its own price, one size has its own discount.',
  chk: 'Price changes per size; discount shows only on the M size; shipping weight used at checkout.'
});
add('dog-ceramic-bowl', 'dogs', 'dog-feeding', null, 'Hand-Glazed Ceramic Bowl', {
  desc: 'A weighty ceramic bowl that stays put at mealtime. Hand-glazed, dishwasher safe and food-safe.',
  price: 89900, was: 89900, stock: 40, mat: 'Ceramic', color: 'Cream', size: 'Medium', imgs: 3, art: ['bowl', 'Cream'], rev: [4], sold: 150, tags: ['bowl', 'ceramic'],
  scn: 'originalPrice EQUAL to price (must show NO discount), plain single colour/size fields, one review, 3 images.',
  chk: 'No strikethrough and no "% off" even though originalPrice is set; reviews page shows "1 review".'
});
add('dog-slow-feeder', 'dogs', 'dog-feeding', null, 'Maze Slow Feeder Bowl', {
  desc: 'A maze-patterned bowl that slows down fast eaters and turns dinner into a puzzle.',
  price: 69900, sold: 210, tags: ['bowl', 'slow-feeder'], imgs: 1, mat: 'Food-safe silicone',
  variants: vs(['Sage', 'Sky', 'Blush'], [], { stock: 0 }), art: ['bowl', 'Sage'],
  scn: 'ALL variants out of stock (product total = 0) while variants exist.', chk: 'Whole product shows sold out; every colour disabled; waitlist offered.'
});
add('dog-pb-biscuits', 'dogs', 'dog-treats-food', null, 'Peanut Butter Biscuits', {
  desc: 'Crunchy oat and peanut butter biscuits, baked in small batches. Pet parent favourite.',
  price: 4900, stock: 500, sold: 2400, best: true, life: 'adult', tags: ['treats', 'biscuits', 'bestseller'], badges: ['Small batch'], imgs: 1, art: ['treats', 'Terracotta'],
  rev: [5, 5, 5, 4, 5, 5, 4, 5, 5, 5],
  scn: 'VERY CHEAP (Rs 49), bestseller with a very high sold count, large stock, 10 reviews (avg ~4.8).', chk: 'Sorts first by popularity; appears in Bestsellers; 49.00 formats correctly.'
});
add('dog-joint-chews', 'dogs', 'dog-treats-food', null, 'Senior Joint Care Chews', {
  desc: 'Soft chews with glucosamine and turmeric to support stiff joints in older dogs.',
  price: 79900, stock: 60, life: 'senior', isActive: false, tags: ['treats', 'senior', 'wellness'], imgs: 1, art: ['treats', 'Sage'],
  scn: 'INACTIVE product that still has stock. Also used as an inactive related product and an inactive collection item.',
  chk: 'Never in listings, search or collections; direct URL does not show it; admin can still see and re-activate it.'
});
add('dog-voyager-carrier', 'dogs', 'dog-travel', null, 'Voyager Travel Carrier', {
  desc: 'An airline-friendly soft carrier with mesh windows and a padded base.', price: 349900, stock: 15, imgs: 1, art: ['carrier', 'Royal Purple'], tags: ['travel', 'carrier'], mat: 'Ripstop nylon',
  scn: 'ACTIVE product inside an INACTIVE category.', chk: 'Hidden from the category menu and listings (decide the rule: hidden with its category); direct product URL behaviour.'
});
add('dog-oatmeal-shampoo', 'dogs', 'dog-grooming', null, 'Oatmeal & Aloe Calming Shampoo', {
  desc: 'A gentle botanical shampoo with colloidal oatmeal and aloe, for itchy or sensitive skin.',
  price: 54900, was: 69900, stock: 35, sold: 130, tags: ['grooming', 'botanical', 'shampoo'], badges: ['Botanical'], imgs: 2, art: ['bottle', 'Sage'], mat: 'Plant-based formula',
  scn: 'Tagged "botanical" (feeds Organic Botanical Care), a ~21% discount.', chk: 'Appears in Organic Botanical Care and in Sale.'
});
add('dog-birthday-hamper', 'dogs', 'dog-gift-sets', null, 'Birthday Treat Hamper', {
  desc: 'A wrapped hamper with treats, a plush toy and a bandana. Ready to give.',
  price: ({ T }) => T, stock: 12, tags: ['gift-sets', 'hamper'], badges: ['Gift'], imgs: 2, art: ['gift', 'Royal Purple'], sold: 66,
  scn: 'Priced EXACTLY at the free-shipping threshold.', chk: 'Cart with just this item qualifies for free shipping (threshold is "at or above").'
});
add('dog-puppy-first-set', 'dogs', 'dog-gift-sets', null, 'Puppy\u2019s First Set', {
  desc: 'Everything a new puppy needs on day one: a collar, a tag and a plush toy in a keepsake box.',
  price: ({ T }) => T - 100, stock: 9, life: 'puppy', tags: ['gift-sets', 'puppy'], badges: ['Gift'], age: 1, imgs: 2, art: ['gift', 'Golden Hour'],
  scn: 'Priced Rs 1 BELOW the free-shipping threshold; brand-new (1 day old).', chk: 'Cart shows shipping charge and "add Rs 1 more for free shipping".'
});
add('dog-gotcha-box', 'dogs', 'dog-gift-sets', null, 'Gotcha Day Box', {
  desc: 'A little celebration for the day they came home: treats, a bandana and a handwritten card.',
  price: ({ T }) => T + 100, stock: 9, tags: ['gift-sets'], badges: ['Gift'], imgs: 1, art: ['gift', 'Blush'],
  scn: 'Priced Rs 1 ABOVE the free-shipping threshold.', chk: 'Free shipping applies.'
});
add('dog-long-title', 'dogs', 'dog-collars-leashes', 'dog-collars', LONG_TITLE, {
  desc: LONG_DESC, price: 189900, stock: 20, imgs: 1, art: ['collar', 'Cream'], tags: ['collar', 'long-copy'],
  scn: 'A 200-character TITLE (the maximum) and a near-2000-character DESCRIPTION.',
  chk: 'Card, product page, cart, order summary, emails and search results truncate or wrap without breaking the layout.'
});
add('dog-special-chars', 'dogs', 'dog-toys', 'dog-chew-toys', 'Chew & Chill: Dog\u2019s "Best" Bone \u2014 100% Natural (Size 5\u00BD\u2033) <New> #1', {
  desc: 'Special characters on purpose: ampersand &, quotes "double" and \'single\', <angle brackets>, 100% and an em dash \u2014 all must render as text.',
  price: 44900, stock: 30, imgs: 1, art: ['bone', 'Cream'], tags: ['special-chars'],
  scn: 'Special characters in title and description (& " \' < > % \u2014 \u00BD).', chk: 'No HTML injection, no double-escaping (&amp;), search by "Dog\u2019s" works, slug is clean.'
});
add('dog-desi-jerky', 'dogs', 'dog-treats-food', null, 'Desi Murgh Jerky \u00B7 \u0926\u0947\u0938\u0940 \u091A\u093F\u0915\u0928 \u091C\u0930\u094D\u0915\u0940', {
  desc: 'Slow-dried chicken jerky strips, \u0918\u0930 \u0915\u0947 \u0938\u094D\u0935\u093E\u0926 \u091C\u0948\u0938\u093E. Single-ingredient and easy to tear for training.',
  price: 34900, stock: 70, life: 'adult', tags: ['treats', 'jerky', '\u091C\u0930\u094D\u0915\u0940'], imgs: 1, art: ['treats', 'Terracotta'], sold: 410,
  scn: 'Hindi (Devanagari) text in title, description and a tag.', chk: 'Renders correctly everywhere; search for "\u091C\u0930\u094D\u0915\u0940" and "jerky" both find it; slug does not break.'
});
add('dog-reflective-vest', 'dogs', 'dog-collars-leashes', 'dog-harnesses', 'Reflective Safety Vest', {
  desc: 'A lightweight high-visibility vest for dawn and dusk walks, with a leash ring and a pocket for waste bags.',
  price: 99900, age: 8, tags: ['harness', 'night-walk', 'reflective'], imgs: 1, mat: 'Reflective polyester', art: ['harness', 'Terracotta'],
  variants: vs([], SZ.dog5.slice(0, 3), { stock: 9, price: 99900 }, (v, i) => { v.originalPrice = [149900, 139900, 129900][i]; }),
  scn: 'Every variant has its own price AND its own originalPrice (different discount % per size), 8 days old.', chk: 'Discount % differs per size and updates when the size changes.'
});

/* dog treats: pagination + sorting filler (price ties, mixed sold counts and ages) */
[
  ['Chicken Jerky Strips', 19900, 120, 90, 'adult'], ['Duck & Sweet Potato Bites', 24900, 340, 150, 'adult'], ['Lamb Training Treats', 24900, 880, 12, 'puppy'],
  ['Pumpkin Spice Biscuits', 29900, 45, 240, 'adult'], ['Blueberry Crunch Bites', 34900, 610, 300, 'adult'], ['Coconut Oil Dental Sticks', 39900, 205, 60, 'adult'],
  ['Millet Mini Biscuits', 44900, 15, 5, 'puppy'], ['Oat & Honey Rounds', 49900, 730, 180, 'senior'], ['Ragi Cookies', 59900, 98, 400, 'adult'], ['Beetroot Bone Biscuits', 69900, 502, 20, 'adult']
].forEach(([t, price, sold, age, life], i) => add(`dog-filler-${i + 1}`, 'dogs', 'dog-treats-food', null, t, {
  desc: `${t}: small-batch, baked fresh and free from artificial colours. A simple everyday treat.`, price, stock: 40, sold, age, life, tags: ['treats', 'filler'], imgs: 1, art: ['treats', ['Terracotta', 'Sage', 'Blush', 'Sky', 'Cream'][i % 5]],
  scn: i === 2 ? 'Filler for pagination/sorting. This one TIES the price of "Duck & Sweet Potato Bites" (Rs 249): sort order must be stable.' : 'Filler so "Dog Treats & Food" has more than one page of products, with mixed prices, sold counts and ages to test sorting.',
  chk: 'Page 2 exists; price low-high / high-low, popularity and newest sorts all behave; ties do not jump between pages.'
}));

/* ---------- CATS ---------- */
add('cat-velvet-bell-collar', 'cats', 'cat-accessories', 'cat-collars', 'Velvet Bell Collar', {
  desc: 'A featherlight breakaway collar with a tiny gold bell. Soft on whiskers, safe on adventures.',
  short: 'Little luxuries for curious cats.', brand: 'FELINE SIGNATURE', price: 69900, was: 79900, life: 'kitten', sold: 420, age: 40, tags: ['collar', 'breakaway', 'bell'], badges: ['Breakaway'], imgs: 3, mat: 'Velvet',
  eng: { label: 'Name tag', lines: 1, chars: 12, fee: 9900, instr: 'Optional. A small engraved tag, Rs 99 extra.' },
  variants: vs(['Golden Hour', 'Blush', 'Sky', 'Midnight'], SZ.cat2, { stock: 10 }), art: ['collar', 'Golden Hour'], rel: ['cat-mesh-harness', 'cat-brass-heart-tag'], rev: [5, 4],
  scn: 'Colour + size variants (8), OPTIONAL PAID engraving (Rs 99, 1 line x 12 chars), kitten.', chk: 'Engraving fee is added to the line total and multiplied by quantity; limit of 12 characters.'
});
add('cat-mesh-harness', 'cats', 'cat-accessories', 'cat-harnesses', 'Fine Mesh Cat Harness', {
  desc: 'An escape-resistant mesh harness with a snug vest fit, for cats who want to see the world safely.',
  price: 89900, tags: ['harness'], imgs: 2, mat: 'Air mesh', variants: vs([], SZ.cat3, { stock: 7 }), art: ['harness', 'Blush'], sold: 130,
  scn: 'Size-only variants (3), related products: none.', chk: 'Size picker only (no colour picker); "complete the look" block hidden.'
});
add('cat-brass-heart-tag', 'cats', 'cat-accessories', 'cat-id-tags', 'Brass Heart ID Tag', {
  desc: 'A little brass heart, engraved with up to four short lines. Small tag, big personality.',
  price: 24900, stock: 150, tags: ['id-tag', 'engraved'], imgs: 1, mat: 'Brass', art: ['tag', 'Blush'], sold: 300,
  eng: { label: 'Engraving', lines: 4, chars: 10, fee: 0, req: true, instr: 'Up to 4 lines of 10 characters each.' },
  scn: 'REQUIRED engraving with the maximum lines (4) and a very tight limit (10 chars per line).', chk: 'Line count and per-line limit enforced in the form, API and order; emoji / long words rejected cleanly.'
});
add('cat-retired-lead', 'cats', 'cat-accessories', 'cat-leashes', 'Retired Cat Lead', {
  desc: 'A slim cat lead, kept for the sub-category visibility test.', price: 59900, stock: 18, imgs: 1, art: ['leash', 'Sage'],
  scn: 'ACTIVE product inside an INACTIVE subcategory (its parent category is active).', chk: 'Subcategory hidden from the menu and filters; product still reachable through its parent category.'
});
add('cat-feather-wand', 'cats', 'cat-toys', 'cat-interactive-toys', 'Feather Teaser Wand', {
  desc: 'A flexible wand with a swishing feather, for bonding, pouncing and a lot of zoomies.',
  price: 34900, age: 5, sold: 88, tags: ['toy', 'wand', 'interactive'], imgs: 2, art: ['wand', 'Sage'], rel: ['cat-catnip-mouse', 'cat-crinkle-trio'],
  scn: 'NEW arrival (5 days), two related products, no variants.', chk: 'Appears in New Arrivals; "complete the look" shows 2.'
});
add('cat-catnip-mouse', 'cats', 'cat-toys', 'cat-plush-mice', 'Plush Catnip Mouse', {
  desc: 'A hand-stitched plush mouse filled with organic catnip. Irresistible to most cats.',
  price: 29900, life: 'kitten', sold: 640, tags: ['toy', 'catnip', 'plush'], imgs: 4, mat: 'Organic cotton',
  variants: vs(['Golden Hour', 'Blush', 'Sky', 'Sage'], [], { stock: 5 }, (v, i) => { if (i === 2) v.active = false; if (i === 3) v.stock = 1; }), art: ['mouse', 'Golden Hour'],
  scn: 'Colour-only variants (4), one variant INACTIVE, one variant with stock 1, kitten.', chk: 'Sky is not offered; Sage shows low stock; total stock counts only active variants (5 + 5 + 1 = 11).'
});
add('cat-crinkle-trio', 'cats', 'cat-toys', null, 'Crinkle Ball Trio', {
  desc: 'Three crinkly foil balls in soft pastels. Tiny price, endless chasing.', price: 19900, stock: 120, sold: 900, tags: ['toy', 'ball'], imgs: 1, art: ['ball', 'Blush'],
  scn: 'Directly in a category that has subcategories (no subcategory), cheap, high stock.', chk: 'Shows in "Cat Toys" but not under either subcategory.'
});
add('cat-cloud-cave-bed', 'cats', 'cat-beds-sleeping', null, 'Cloud Cave Cat Bed', {
  desc: 'A cosy cave bed with a plush lining, for the cat who likes to hide, nap and judge you quietly.',
  brand: 'COMFORT & REST', price: 159900, sold: 55, tags: ['bed', 'cave'], badges: ['Cosy'], imgs: 3, mat: 'Plush', rev: [5, 5, 5, 5, 5],
  variants: vs(['Royal Purple', 'Cream'], SZ.bed3.slice(0, 2).concat([SZ.bed3[2]]), { stock: 6 }, (v, i) => { if (v.size === 'L') { v.price = 189900; v.originalPrice = 229900; } if (i === 5) v.stock = 0; }),
  art: ['bed', 'Royal Purple'],
  scn: 'Colour + size variants (6), one variant sold out (Cream L), size L has its own price and discount, five 5-star reviews.', chk: 'Cream + L is disabled; L price differs; rating exactly 5.0.'
});
add('cat-cosy-blanket', 'cats', 'cat-beds-sleeping', null, 'Cosy Paw Blanket', {
  desc: 'A soft knitted blanket with a paw motif, for sofa naps and carrier rides.', price: 79900, tags: ['blanket'], imgs: 1, mat: 'Knit cotton', art: ['blanket', 'Golden Hour'],
  rel: ['cat-corrugated-lounge', 'dog-joint-chews', 'cat-cloud-cave-bed'], sold: 240,
  scn: 'RELATED products in bad states: one OUT OF STOCK (Corrugated Lounge), one INACTIVE and from another animal (Senior Joint Care Chews), one normal.',
  chk: 'Only purchasable, active related products show (decide rule); inactive never appears; out-of-stock shows as sold out or is hidden.'
});
add('cat-sisal-tower', 'cats', 'cat-scratchers', 'cat-scratching-posts', 'Sisal Scratching Post Tower', {
  desc: 'A sturdy sisal tower with a top perch and a dangling toy. Saves the sofa, delights the cat.',
  price: 549900, feat: true, stock: 6, sold: 35, tags: ['scratcher', 'furniture'], imgs: 3, mat: 'Sisal', wt: 9, dim: [45, 45, 90], art: ['scratcher', 'Cream'],
  rel: ['dog-rope-tug', 'cat-feather-wand'],
  scn: 'HEAVY (9 kg, 90 cm tall), expensive, CROSS-ANIMAL related product (a dog toy), only one subcategory in its category.', chk: 'Shipping cost reflects weight; related block can show a dog product on a cat page.'
});
add('cat-corrugated-lounge', 'cats', 'cat-scratchers', null, 'Corrugated Scratcher Lounge', {
  desc: 'A recycled-cardboard scratcher shaped like a lounge. Flip it over when one side wears out.', price: 99900, stock: 0, tags: ['scratcher'], imgs: 1, art: ['mat', 'Terracotta'], sold: 190,
  scn: 'Stock ZERO and active, placed directly in a category that has a subcategory.', chk: 'Sold out; used as the out-of-stock related product and in the manual collection.'
});
add('cat-litter-mat', 'cats', 'cat-grooming-hygiene', null, 'Silicone Litter Mat', {
  desc: 'A soft silicone mat that traps litter before it spreads, easy to rinse and shake clean.', price: 64900, stock: 90, tags: ['litter', 'hygiene'], imgs: 1, mat: 'Silicone', art: ['mat', 'Blush'], sold: 275,
  scn: 'Plain product, large stock, no engraving, no variants.', chk: 'Baseline "normal" product. Compare every other scenario against it.'
});
add('cat-deshed-brush', 'cats', 'cat-grooming-hygiene', null, 'Self-Cleaning Deshedding Brush', {
  desc: 'A gentle slicker brush with a button that pushes out loose fur in one click.', price: 44900, stock: 55, tags: ['grooming', 'brush'], imgs: 2, art: ['brush', 'Sage'], sold: 170,
  scn: 'Plain product with two images, no variants, no reviews.', chk: 'Gallery of 2; "no reviews yet" state.'
});
add('cat-botanical-spray', 'cats', 'cat-grooming-hygiene', null, 'Botanical Calming Spray', {
  desc: 'A mist of lavender and chamomile for carrier rides, vet visits and thunderstorms.', price: 34900, was: 49900, stock: 45, tags: ['grooming', 'botanical', 'calming'], badges: ['Botanical', 'Sale'], imgs: 2, art: ['bottle', 'Sage'], sold: 360,
  scn: '30% discount (sale), tagged "botanical".', chk: 'Shows "30% off"; appears in Sale and Organic Botanical Care.'
});
add('cat-whisker-bowl-set', 'cats', 'cat-feeding', null, 'Whisker-Friendly Bowl Set', {
  desc: 'A set of shallow, wide bowls that never touch whiskers. Dishwasher safe.', price: 59900, tags: ['bowl', 'whisker-friendly'], imgs: 3, mat: 'Ceramic',
  variants: vs(['Blush', 'Sage', 'Cream'], [], { stock: 14 }), art: ['bowl', 'Blush'], sold: 205,
  scn: 'Colour-only variants (3), all in stock, 3 images.', chk: 'Switching colour switches the image; 3 thumbnails.'
});
add('cat-water-fountain', 'cats', 'cat-feeding', null, 'Whisper-Quiet Water Fountain', {
  desc: 'A ceramic fountain that keeps water fresh and flowing. Whisper-quiet and easy to clean.',
  short: 'Fresh water, all day long.', brand: 'FELINE SIGNATURE', price: 899900, feat: true, stock: 8, age: 10, sold: 50, tags: ['fountain', 'water'], badges: ['New'], imgs: 5, mat: 'Ceramic',
  hi: HI('Whisper-quiet pump', 'Replaceable filter', 'Dishwasher-safe'), secs: std('Ceramic bowl, BPA-free pump.', '2 litre capacity.'), art: ['fountain', 'Cream'], rev: [5, 4, 5, 2, [3, 'pending'], [1, 'rejected']],
  scn: 'Expensive (Rs 8,999), featured, 5 images, new (10 days), reviews in all moderation states: 4 approved, 1 PENDING, 1 REJECTED.', chk: 'Only approved reviews counted: 4 reviews, avg 4.0; pending/rejected never shown publicly but visible in admin.'
});
add('cat-tuna-kitten-treats', 'cats', 'cat-treats-food', null, 'Tuna Crunch Kitten Treats', {
  desc: 'Tiny crunchy tuna bites sized for kittens. High in protein and low on fuss.', price: 17900, stock: 300, best: true, life: 'kitten', sold: 1500, tags: ['treats', 'tuna', 'kitten'], imgs: 1, art: ['treats', 'Sky'], rev: [5, 5, 4, 5, 3, 5, 5],
  scn: 'Cheap bestseller, kitten, 7 reviews with a mixed spread.', chk: 'Bestsellers collection; kitten filter; rating bars add up to 7.'
});
add('cat-senior-salmon-bites', 'cats', 'cat-treats-food', null, 'Senior Salmon Bites', {
  desc: 'Soft salmon bites with omega-3, gentle on older teeth.', price: 27900, stock: 5, life: 'senior', sold: 120, tags: ['treats', 'salmon', 'senior'], imgs: 1, art: ['treats', 'Blush'],
  scn: 'Stock EXACTLY 5, the boundary for "low stock" (5 or fewer).', chk: 'Low-stock notice appears at 5, not at 6.'
});
add('cat-gift-pouch', 'cats', 'cat-accessories', null, 'Cat Lover Gift Pouch', {
  desc: 'A velvet pouch with a feather toy, a bell collar and treats. Wrapped and ready.', price: 129900, stock: 14, tags: ['gift-sets', 'hamper'], badges: ['Gift'], imgs: 2, art: ['gift', 'Sky'], sold: 80,
  scn: 'Tagged "gift-sets" (feeds Atelier Gift Sets), placed directly in a category that has subcategories.', chk: 'Appears in Atelier Gift Sets.'
});

/* ---------- INACTIVE PET TYPE ---------- */
add('small-hay-feeder', 'small-pets-demo', 'small-pet-habitats', null, 'Timothy Hay Feeder', {
  desc: 'A wall-mounted hay feeder for rabbits and guinea pigs. Lives under an inactive pet type.', price: 49900, stock: 20, imgs: 1, art: ['bowl', 'Sage'],
  scn: 'Active product under an INACTIVE pet type.', chk: 'Not in the menu, not in "Shop all", not in search; direct URL behaviour.'
});

export const PRODUCT_DEFAULTS = { stock: 25, age: 120, imgs: 1 };
export const PRODUCTS = P;

/* ───────────── reviewers + reviews ───────────── */

export const REVIEWERS = [
  ['Aarav Mehta', 'Bruno', 'Labrador'], ['Diya Sharma', 'Mochi', 'Shih Tzu'], ['Kabir Singh', 'Rocky', 'German Shepherd'], ['Ananya Rao', 'Luna', 'Persian cat'],
  ['Rohan Gupta', 'Simba', 'Indie cat'], ['Meera Nair', 'Coco', 'Golden Retriever'], ['Vikram Joshi', 'Zeus', 'Beagle'], ['Ishita Kapoor', 'Mittens', 'British Shorthair'],
  ['Arjun Patel', 'Bella', 'Pug'], ['Sneha Iyer', 'Oreo', 'Siamese cat'], ['Karan Malhotra', 'Max', 'Indie dog'], ['Pooja Verma', 'Pepper', 'Maine Coon']
].map(([name, petName, petBreed], i) => ({ name, petName, petBreed, email: `demo-reviewer-${i + 1}@${REVIEWER_DOMAIN}` }));

export const REVIEW_TEXT = {
  5: [['Absolutely love it', 'Beautifully made and exactly as described. Our pet took to it on day one.'], ['Worth every rupee', 'The quality is clear the moment you open the box. Would happily buy again.'], ['Pet approved', 'Arrived quickly, well packed, and the whole family is impressed with the finish.']],
  4: [['Very good', 'Lovely quality and a great fit. Only small thing: I wish it came in more colours.'], ['Happy with it', 'Does exactly what it should and looks lovely. Delivery was a day slower than I hoped.']],
  3: [['It is okay', 'Decent product, but not quite as soft as I expected from the photos. Does the job.']],
  2: [['Not for us', 'The size ran smaller than the chart suggested and it did not work for our pet.']],
  1: [['Disappointed', 'Did not hold up after a week of normal use. Reached out to support and still waiting.']]
};

/* ───────────── collections ───────────── */
// All slugs start with "demo-" so --clean can find them. (The 8 storefront collections come from seedContent.js.)

export const COLLECTIONS = [
  { slug: 'demo-all-dogs', name: 'Demo: All Dogs', type: 'rule', rules: { pet: 'dogs' }, showInMenu: true, showOnHome: true, scn: 'Rule by pet. In the menu AND on the home page.' },
  { slug: 'demo-all-cats', name: 'Demo: All Cats', type: 'rule', rules: { pet: 'cats' }, showInMenu: true, scn: 'Rule by pet. Menu only (not on home).' },
  { slug: 'demo-under-500', name: 'Demo: Under Rs 500', type: 'rule', rules: { maxPrice: 50000 }, showOnHome: true, badgeLabel: 'Under \u20B9500', scn: 'Price cap rule (paise). Home only (not in menu). Has a badge label.' },
  { slug: 'demo-premium', name: 'Demo: Premium Picks', type: 'rule', rules: { minPrice: 500000 }, scn: 'Price floor rule (Rs 5,000+). Shown neither in menu nor on home (direct URL only).' },
  { slug: 'demo-in-stock-dogs', name: 'Demo: Dogs In Stock', type: 'rule', rules: { pet: 'dogs', availability: 'in_stock' }, showInMenu: true, scn: 'Combined rule: pet + in-stock only. Sold-out dog products must NOT appear.' },
  { slug: 'demo-puppy-picks', name: 'Demo: Puppy Picks', type: 'rule', rules: { lifeStage: 'puppy' }, showOnHome: true, scn: 'Rule by life stage.' },
  { slug: 'demo-senior-care', name: 'Demo: Senior Care', type: 'rule', rules: { lifeStage: 'senior' }, showInMenu: true, scn: 'Rule by life stage; includes an inactive product that must be hidden.' },
  { slug: 'demo-ceramic', name: 'Demo: Ceramic Collection', type: 'rule', rules: { material: 'Ceramic' }, scn: 'Rule by material.' },
  { slug: 'demo-night-walk', name: 'Demo: Night Walk', type: 'rule', rules: { tag: 'night-walk' }, showInMenu: true, showOnHome: true, scn: 'Rule by tag across dogs and cats.' },
  { slug: 'demo-featured', name: 'Demo: Featured', type: 'rule', rules: { featured: true }, scn: 'Rule by featured flag.' },
  { slug: 'demo-staff-picks', name: 'Demo: Staff Picks', type: 'manual', products: ['dog-velvet-collar', 'cat-water-fountain', 'dog-fetch-ball', 'dog-joint-chews', 'cat-catnip-mouse'], showOnHome: true, scn: 'MANUAL, ordered. Contains a sold-out product (3rd) and an inactive product (4th): order must be kept, inactive hidden.' },
  { slug: 'demo-single-product', name: 'Demo: Just One', type: 'manual', products: ['cat-sisal-tower'], scn: 'Manual collection with a single product.' },
  { slug: 'demo-empty', name: 'Demo: Empty Collection', type: 'manual', products: [], showInMenu: true, scn: 'Manual and EMPTY, but visible in the menu: empty state.' },
  { slug: 'demo-inactive', name: 'Demo: Inactive Collection', type: 'rule', rules: { pet: 'dogs' }, isActive: false, showInMenu: true, showOnHome: true, scn: 'INACTIVE: must be hidden everywhere, even though menu/home flags are on.' },
  { slug: 'demo-coming-soon', name: 'Demo: Coming Soon', type: 'rule', rules: { group: 'toys' }, startsInDays: 10, endsInDays: 40, showInMenu: true, scn: 'SCHEDULED for the future (starts in 10 days): hidden now.' },
  { slug: 'demo-expired', name: 'Demo: Expired Sale', type: 'rule', rules: { badge: 'sale' }, startsInDays: -60, endsInDays: -5, showInMenu: true, scn: 'EXPIRED 5 days ago: hidden now.' },
  { slug: 'demo-live-now', name: 'Demo: Live This Month', type: 'rule', rules: { group: 'accessories' }, startsInDays: -5, endsInDays: 25, showOnHome: true, scn: 'Scheduled and currently LIVE (started 5 days ago, ends in 25).' }
];

/* ───────────── discount codes ───────────── */
// value: percentage = 1..100, fixed = paise. Dates are days from now.

export const DISCOUNTS = [
  { code: 'DEMO-WELCOME10', type: 'percentage', value: 10, firstTimeOnly: true, description: 'Welcome offer, first order only', scn: '10% off, FIRST ORDER ONLY.' },
  { code: 'DEMO-FLAT200', type: 'fixed', value: 20000, minOrderValue: 100000, description: 'Rs 200 off orders over Rs 1,000', scn: 'Fixed Rs 200 off with a minimum order of Rs 1,000.' },
  { code: 'DEMO-SAVE20', type: 'percentage', value: 20, minOrderValue: 150000, maxDiscountAmount: 50000, description: '20% off, up to Rs 500', scn: '20% with a Rs 500 CAP and Rs 1,500 minimum.' },
  { code: 'DEMO-BIGSPEND', type: 'fixed', value: 100000, minOrderValue: 500000, description: 'Rs 1,000 off orders over Rs 5,000', scn: 'High minimum order (Rs 5,000).' },
  { code: 'DEMO-HUGE', type: 'fixed', value: 500000, description: 'Fixed discount bigger than most carts', scn: 'Fixed Rs 5,000 off, no minimum: discount must never exceed the order total.' },
  { code: 'DEMO-FULL100', type: 'percentage', value: 100, description: '100% off', scn: '100% off: total becomes Rs 0 (payment flow edge case).' },
  { code: 'DEMO-EXPIRED', type: 'percentage', value: 15, startsInDays: -60, endsInDays: -30, description: 'Expired offer', scn: 'EXPIRED 30 days ago.' },
  { code: 'DEMO-SOON', type: 'percentage', value: 25, startsInDays: 14, endsInDays: 30, description: 'Starts in two weeks', scn: 'NOT STARTED yet (starts in 14 days).' },
  { code: 'DEMO-LIMIT1', type: 'percentage', value: 50, usageLimit: 1, usedCount: 1, description: 'Single-use code', scn: 'Usage limit REACHED (1 of 1).' },
  { code: 'DEMO-LASTFEW', type: 'percentage', value: 30, usageLimit: 5, usedCount: 4, description: 'Almost gone', scn: 'ONE use left (4 of 5): the next order uses the last one, the one after must fail.' },
  { code: 'DEMO-ONCE', type: 'percentage', value: 12, usageLimit: 100, usedCount: 1, usedByReviewer: 0, description: 'Already used by one customer', scn: 'Already used by "Aarav Mehta" (demo reviewer 1): that account cannot reuse it, others can.' },
  { code: 'DEMO-OFF', type: 'percentage', value: 10, active: false, description: 'Switched off', scn: 'INACTIVE code.' }
];
