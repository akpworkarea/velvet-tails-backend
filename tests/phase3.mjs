// Phase 3: collections, banners + home feed, search, waitlist, account (password reset, addresses), contact, guest tracking
import mongoose from 'mongoose';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import Product from '../models/Product.js';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import Review from '../models/Review.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import Waitlist from '../models/Waitlist.js';
import ContactMessage from '../models/ContactMessage.js';
import { notifyBackInStock } from '../jobs/backInStockNotifier.js';
import { signId } from '../utils/signedToken.js';
import { contactNotifyEmail } from '../services/mailTemplates.js';
import { api, ok, section, payuPayload, payuCallback, BASE } from './lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 86400000;

export default async function (S) {
  const { admin, t1, t2, u1, u2 } = S;
  const A = (m, p, body) => api(m, p, { token: admin, body });
  const addrOk = { name: 'U One', phone: '9876543210', street: '1 Test Street', city: 'Delhi', state: 'Delhi', pincode: '110001' };
  let r;

  await A('PUT', '/api/admin/settings', { freeShippingThreshold: 999, flatShippingRate: 99 });

  /* ===================================================================== */
  section('CONTENT SEED SCRIPT');
  let out = execFileSync('node', ['scripts/seedContent.js', '--apply'], { cwd: root, env: process.env }).toString();
  ok('seed creates collections, banners, popular searches', /Created: 8 collections, 12 banners, default popular searches/.test(out), out.slice(-200));
  out = execFileSync('node', ['scripts/seedContent.js', '--apply'], { cwd: root, env: process.env }).toString();
  ok('seed is idempotent (second run creates nothing)', /Created: 0 collections, 0 banners\./.test(out), out.slice(-200));

  /* ===================================================================== */
  section('COLLECTIONS (public)');
  r = await api('GET', '/api/collections?menu=true');
  const slugs = r.json.collections.map((c) => c.slug);
  ok('menu collections (Figma mega menu) in order', slugs.join() === 'new-arrivals,bestsellers,sale-offers,atelier-gift-sets,organic-botanical-care', slugs);
  ok('menu collection carries badge label (Up to 30%) + product count', r.json.collections.find((c) => c.slug === 'sale-offers').badgeLabel === 'Up to 30%' && typeof r.json.collections[0].productCount === 'number');
  ok('home collections filter', (await api('GET', '/api/collections?home=true')).json.collections.every((c) => c.showOnHome));

  const saleAll = (await api('GET', '/api/products?badge=sale')).json;
  r = await api('GET', '/api/collections/sale-offers?facets=petType');
  ok('rule collection = same products as the saved filter', r.status === 200 && r.json.total === saleAll.total && r.json.items.every((i) => i.discountPercent > 0), [r.json.total, saleAll.total]);
  ok('collection header in response', r.json.collection.name === 'Sale / Offers' && r.json.collection.productCount === r.json.total);
  ok('facets are computed inside the collection', r.json.facets.petType.reduce((n, x) => n + x.count, 0) === r.json.total, r.json.facets);
  const saleCats = (await api('GET', '/api/products?badge=sale&pet=cats')).json.total;
  r = await api('GET', '/api/collections/sale-offers?pet=cats');
  ok('user filters AND the collection rule', r.json.total === saleCats && r.json.items.every((i) => i.petType.slug === 'cats'), [r.json.total, saleCats]);
  await Product.updateOne({ title: /^Crinkle Piggy/ }, { isBestseller: true });   // on sale + bestseller
  await Product.updateOne({ title: /^Wild Salmon/ }, { isBestseller: true });      // bestseller but NOT on sale
  r = await api('GET', '/api/collections/sale-offers?badge=bestseller');
  const both = await Product.countDocuments({ isActive: { $ne: false }, isBestseller: true, category: { $type: 'objectId' }, $expr: { $gt: ['$originalPrice', '$price'] } });
  ok('a user filter can only narrow the collection (rule AND filter)', r.json.total === both && both >= 1 && r.json.items.every((i) => i.discountPercent > 0), [r.json.total, both]);
  await Product.updateMany({ title: { $in: [/^Crinkle Piggy/, /^Wild Salmon/] } }, { isBestseller: false });
  ok('unknown collection -> 404', (await api('GET', '/api/collections/nope')).status === 404);

  section('COLLECTIONS (admin)');
  ok('collections need auth / admin', (await api('GET', '/api/admin/collections')).status === 401 && (await api('GET', '/api/admin/collections', { token: t1 })).status === 403);
  const three = (await api('GET', '/api/products?limit=3&sort=price_asc')).json.items.map((i) => i._id);
  r = await A('POST', '/api/admin/collections', { name: 'Hand Picked Trio', type: 'manual', productIds: [three[2], three[1], three[0]], showOnHome: true, description: 'Our favourites' });
  ok('create manual collection', r.status === 201 && r.json.collection.productCount === 3, r.json);
  const trio = r.json.collection;
  r = await api('GET', `/api/collections/${trio.slug}`);
  ok('manual collection keeps the admin order by default', r.json.items.map((i) => i._id).join() === [three[2], three[1], three[0]].join(), r.json.items.map((i) => i.title));
  r = await api('GET', `/api/collections/${trio.slug}?sort=price_asc`);
  ok('...but an explicit sort wins', r.json.items.map((i) => i._id).join() === three.join());
  r = await api('GET', `/api/collections/${trio.slug}?limit=2&page=2`);
  ok('manual order survives pagination', r.json.items.length === 1 && r.json.items[0]._id === three[0] && r.json.totalPages === 2, r.json);
  const extra = (await api('GET', '/api/products?limit=1&sort=price_desc')).json.items[0]._id;
  r = await A('POST', `/api/admin/collections/${trio.id}/products`, { productIds: [extra, three[0]] });
  ok('add products (duplicates ignored)', r.status === 200 && r.json.collection.productCount === 4, r.json);
  r = await A('DELETE', `/api/admin/collections/${trio.id}/products/${extra}`);
  ok('remove product', r.status === 200 && r.json.collection.productCount === 3);
  r = await A('POST', '/api/admin/collections', { name: 'Cat Collars Edit', type: 'rule', rules: { pet: 'cats', category: 'cat-accessories' }, showInMenu: true });
  const expected = (await api('GET', '/api/products?pet=cats&category=cat-accessories')).json.total;
  ok('rule collection by animal + category', r.status === 201 && r.json.collection.productCount === expected && expected >= 1, [r.json, expected]);
  ok('unknown rule key rejected', (await A('POST', '/api/admin/collections', { name: 'Bad Rules', rules: { evil: '1' } })).status === 400);
  ok('invalid productIds rejected', (await A('POST', '/api/admin/collections', { name: 'Bad Ids', type: 'manual', productIds: ['zzz'] })).status === 400 && (await A('POST', '/api/admin/collections', { name: 'Ghost Ids', type: 'manual', productIds: ['000000000000000000000000'] })).status === 400);
  ok('bad type / dates rejected', (await A('POST', '/api/admin/collections', { name: 'Bad Type', type: 'weird' })).status === 400 && (await A('POST', '/api/admin/collections', { name: 'Bad Dates', startsAt: '2030-01-02', endsAt: '2030-01-01' })).status === 400);
  ok('duplicate name -> 409', (await A('POST', '/api/admin/collections', { name: 'Hand Picked Trio' })).status === 409);
  const now = Date.now();
  await A('POST', '/api/admin/collections', { name: 'Future Drop', rules: { badge: 'new' }, showInMenu: true, startsAt: new Date(now + 2 * DAY).toISOString() });
  await A('POST', '/api/admin/collections', { name: 'Old Season', rules: { badge: 'new' }, showInMenu: true, startsAt: new Date(now - 3 * DAY).toISOString(), endsAt: new Date(now - DAY).toISOString() });
  await A('POST', '/api/admin/collections', { name: 'Switched Off', rules: { badge: 'new' }, showInMenu: true, isActive: false });
  await A('POST', '/api/admin/collections', { name: 'Right Now', rules: { badge: 'new' }, showInMenu: true, startsAt: new Date(now - DAY).toISOString(), endsAt: new Date(now + DAY).toISOString() });
  const menuSlugs = (await api('GET', '/api/collections?menu=true')).json.collections.map((c) => c.slug);
  ok('schedule + active flag respected (only "right-now" shows)', menuSlugs.includes('right-now') && !['future-drop', 'old-season', 'switched-off'].some((s) => menuSlugs.includes(s)), menuSlugs);
  ok('hidden collections 404 on their page', (await api('GET', '/api/collections/future-drop')).status === 404 && (await api('GET', '/api/collections/switched-off')).status === 404);
  await A('PUT', `/api/admin/collections/${trio.id}`, { name: 'Trio Renamed' });
  ok('rename is visible immediately (cache cleared)', (await api('GET', '/api/collections?home=true')).json.collections.some((c) => c.name === 'Trio Renamed'));
  ok('reorder + delete', (await A('POST', '/api/admin/collections/reorder', { items: [{ id: trio.id, sortOrder: 99 }] })).status === 200 && (await A('DELETE', `/api/admin/collections/${trio.id}`)).status === 200 && (await api('GET', `/api/collections/${trio.slug}`)).status === 404);

  /* ===================================================================== */
  section('BANNERS + HOME FEED');
  const velvet = await Product.findOne({ title: /^Velvet Luxe/ });
  await Review.deleteMany({ productId: velvet._id, userId: u1._id });
  await Review.create({ productId: velvet._id, userId: u1._id, rating: 5, verified: true, status: 'approved', petName: 'Luna', petBreed: 'Ragdoll', body: 'The velvet comfort is worth every single penny, my cat adores it.' });
  ok('banners need admin', (await api('GET', '/api/admin/banners', { token: t1 })).status === 403);
  ok('unknown placement rejected', (await A('POST', '/api/admin/banners', { placement: 'sidebar', title: 'x' })).status === 400);
  ok('javascript: link rejected', (await A('POST', '/api/admin/banners', { placement: 'hero', title: 'x', ctaUrl: 'javascript:alert(1)' })).status === 400);
  ok('protocol-relative link rejected', (await A('POST', '/api/admin/banners', { placement: 'hero', title: 'x', ctaUrl: '//evil.example' })).status === 400);
  r = await A('POST', '/api/admin/banners', { placement: 'hero', eyebrow: 'SEASONAL', title: 'Winter Edit', ctaLabel: 'Shop', ctaUrl: '/collections/new-arrivals', sortOrder: -5 });
  ok('create banner (site path link)', r.status === 201 && r.json.banner.ctaUrl === '/collections/new-arrivals', r.json);
  const heroId = r.json.banner._id;
  r = await A('POST', '/api/admin/banners', { placement: 'promo_carousel', title: 'External', ctaUrl: 'https://partner.example/deal' });
  ok('https link accepted', r.status === 201);
  const carouselId = r.json.banner._id;
  await A('POST', '/api/admin/banners', { placement: 'announcement', title: 'Not yet', startsAt: new Date(now + DAY).toISOString() });
  await A('POST', '/api/admin/banners', { placement: 'announcement', title: 'Expired', startsAt: new Date(now - 3 * DAY).toISOString(), endsAt: new Date(now - DAY).toISOString() });
  await A('POST', '/api/admin/banners', { placement: 'announcement', title: 'Disabled', isActive: false });

  r = await api('GET', '/api/content/home');
  const H = r.json;
  ok('home: lowest sortOrder hero wins', H.hero?.title === 'Winter Edit' && H.hero.ctaUrl === '/collections/new-arrivals', H.hero);
  ok('home: {freeShipping} token filled with the live threshold', H.announcements.some((a) => a.title === 'Free shipping on orders over ₹999'), H.announcements.map((a) => a.title));
  ok('home: scheduled / expired / inactive banners hidden', !H.announcements.some((a) => ['Not yet', 'Expired', 'Disabled'].includes(a.title)));
  ok('home: promo slider, menu promo, 6 category tiles, banner strip', H.promoCarousel.length >= 2 && H.menuPromo?.eyebrow === 'ATELIER SELECTION' && H.categoryTiles.length === 6 && H.categoryTiles[0].title === 'Toys' && H.homeBanners.length === 1, [H.promoCarousel.length, H.categoryTiles.length]);
  ok('home: featured collections with counts', H.collections.length >= 3 && H.collections.every((c) => c.showOnHome && typeof c.productCount === 'number'));
  ok('home: bestsellers + new arrivals are product cards', H.bestsellers.length >= 1 && H.bestsellers.length <= 8 && H.newArrivals.length >= 1 && 'hasVariants' in H.bestsellers[0]);
  ok('home: testimonial from a verified 5-star review (masked name)', H.testimonials.some((t) => t.name === 'User O.' && t.petName === 'Luna' && t.product?.slug && !JSON.stringify(t).includes('@')), H.testimonials);
  await A('PUT', '/api/admin/settings', { freeShippingThreshold: 1500 });
  ok('changing the threshold updates the announcement immediately', (await api('GET', '/api/content/home')).json.announcements.some((a) => a.title === 'Free shipping on orders over ₹1,500'));
  await A('PUT', '/api/admin/settings', { freeShippingThreshold: 999 });
  r = await api('GET', '/api/content/banners?placement=menu_promo,hero');
  ok('banners by placement', r.status === 200 && r.json.banners.length >= 2);
  ok('placement is required/validated', (await api('GET', '/api/content/banners')).status === 400 && (await api('GET', '/api/content/banners?placement=nope')).status === 400);
  r = await A('PUT', `/api/admin/banners/${heroId}`, { title: 'Winter Edit 2' });
  ok('update banner', r.status === 200 && r.json.banner.title === 'Winter Edit 2');
  ok('reorder + delete banner', (await A('POST', '/api/admin/banners/reorder', { items: [{ id: carouselId, sortOrder: 3 }] })).status === 200 && (await A('DELETE', `/api/admin/banners/${heroId}`)).status === 200 && (await A('DELETE', `/api/admin/banners/${heroId}`)).status === 404);
  ok('deleted hero falls back to the seeded one', (await api('GET', '/api/content/home')).json.hero?.title === 'Everything They Love. Everything They Need.');

  /* ===================================================================== */
  section('SEARCH');
  r = await api('GET', '/api/search/suggest?q=vel');
  ok('suggest: products by word prefix', r.status === 200 && r.json.products.length >= 1 && r.json.products.every((p) => /vel/i.test(p.title)) && r.json.products[0].priceRupees && 'image' in r.json.products[0], r.json);
  r = await api('GET', '/api/search/suggest?q=cat collars');
  ok('suggest: matching categories with a readable label', r.json.matches.some((m) => m.label === 'Cats › Cat Collars' && m.type === 'subcategory' && m.pet === 'cats'), r.json.matches);
  r = await api('GET', '/api/search/suggest?q=cat');
  ok('suggest: matching animal listed first', r.json.matches[0].type === 'pet' && r.json.matches[0].slug === 'cats', r.json.matches);
  ok('suggest: matching collection', (await api('GET', '/api/search/suggest?q=sale')).json.matches.some((m) => m.type === 'collection' && m.slug === 'sale-offers'));
  r = await api('GET', '/api/search/suggest?q=a');
  ok('suggest: too-short query -> just popular searches', r.status === 200 && r.json.products.length === 0 && Array.isArray(r.json.popular));
  ok('suggest: regex characters are harmless', (await api('GET', '/api/search/suggest?q=' + encodeURIComponent('(((.*'))).status === 200 && (await api('GET', '/api/search/suggest?q=' + encodeURIComponent('v[el'))).status === 200);
  ok('suggest: limit', (await api('GET', '/api/search/suggest?q=cat&limit=2')).json.products.length <= 2);
  const lm = await Product.findOne({ title: /^Leather Minimalist/ });
  ok('suggest finds it...', (await api('GET', '/api/search/suggest?q=leather')).json.products.some((p) => p._id === String(lm._id)));
  await Product.updateOne({ _id: lm._id }, { isActive: false });
  ok('...and hidden products never appear', !(await api('GET', '/api/search/suggest?q=leather')).json.products.some((p) => p._id === String(lm._id)));
  await Product.updateOne({ _id: lm._id }, { isActive: true });

  section('SEARCH: popular searches, did-you-mean, waitlist filter');
  for (let i = 0; i < 3; i++) await api('GET', '/api/products?q=salmon');
  for (let i = 0; i < 2; i++) await api('GET', '/api/products?q=zzzquux');
  await api('GET', '/api/products?q=cat collars');
  await sleep(400);
  ok('popular searches: too many / too long rejected', (await A('PUT', '/api/admin/settings', { popularSearches: Array.from({ length: 13 }, (_, i) => 't' + i) })).status === 400 && (await A('PUT', '/api/admin/settings', { popularSearches: ['x'.repeat(41)] })).status === 400);
  await A('PUT', '/api/admin/settings', { popularSearches: ['Cat Collars', 'Dog Toys'] });
  r = await api('GET', '/api/search/popular');
  ok('popular: pinned terms first, then real searches', r.json.terms[0] === 'Cat Collars' && r.json.terms[1] === 'Dog Toys' && r.json.terms.includes('salmon'), r.json.terms);
  ok('popular: no duplicates (case-insensitive) and no zero-result terms', r.json.terms.filter((t) => t.toLowerCase() === 'cat collars').length === 1 && !r.json.terms.includes('zzzquux'), r.json.terms);
  r = await api('GET', '/api/products?q=colar');
  ok('did-you-mean: "colar" -> "collar" (and the correction finds products)', r.status === 200 && r.json.total === 0 && r.json.didYouMean === 'collar', r.json);
  ok('did-you-mean: "velvt" -> "velvet"', (await api('GET', '/api/products?q=velvt')).json.didYouMean === 'velvet');
  ok('no suggestion for gibberish or for searches that work', !('didYouMean' in (await api('GET', '/api/products?q=zzzquux')).json) && !('didYouMean' in (await api('GET', '/api/products?q=salmon')).json));
  r = await api('GET', '/api/products?availability=waitlist');
  ok('availability=waitlist lists sold-out items', r.json.total >= 1 && r.json.items.every((i) => i.inStock === false), r.json.total);
  ok('facet availability exposes waitlist count', (await api('GET', '/api/products?facets=availability')).json.facets.availability.waitlist >= 1);

  /* ===================================================================== */
  section('WAITLIST');
  const salmon = await Product.findOne({ title: /^Wild Salmon/ });
  await Product.updateOne({ _id: salmon._id }, { inventory: 0 });
  const W = (token, body) => api('POST', '/api/waitlist', { token, body });
  r = await W(null, { productId: String(salmon._id), email: 'Guest@Example.com' });
  ok('guest joins with an email', r.status === 201 && r.json.joined && !r.json.alreadyOnList, r.json);
  ok('joining twice is idempotent', (await W(null, { productId: String(salmon._id), email: 'guest@example.com' })).json.alreadyOnList === true);
  ok('guest without a valid email -> 400', (await W(null, { productId: String(salmon._id) })).status === 400 && (await W(null, { productId: String(salmon._id), email: 'nope' })).status === 400);
  r = await W(null, { productId: String(velvet._id), email: 'guest@example.com' });
  ok('in-stock item cannot be waitlisted (409, tells you it is available)', r.status === 409 && r.json.inStock === true, r.json);
  ok('unknown product -> 404', (await W(null, { productId: '000000000000000000000000', email: 'a@b.co' })).status === 404);
  r = await W(t1, { productId: String(salmon._id) });
  const myEntry = await Waitlist.findById(r.json.id).lean();
  ok('logged-in user uses their account email (no email needed)', r.status === 201 && myEntry.email === 'u1@t.com' && String(myEntry.userId) === String(u1._id), myEntry);
  r = await api('GET', '/api/waitlist', { token: t1 });
  ok('my waitlist shows the product, not in stock yet', r.json.items.length === 1 && r.json.items[0].product.slug === salmon.slug && r.json.items[0].inStockNow === false, r.json);
  ok('PDP flags the sold-out product', (await api('GET', `/api/products/${salmon.slug}`)).json.product.canJoinWaitlist === true && (await api('GET', `/api/products/${velvet.slug || velvet._id}`)).json.product.canJoinWaitlist === false);

  const pet = await PetType.findOne({ slug: 'cats' }).lean();
  const acc = await Category.findOne({ petType: pet._id, slug: 'cat-accessories' }).lean();
  const mk = (o) => Product.create({ description: 'Waitlist test product description', petType: pet._id, category: acc._id, images: [{ url: 'https://img.test/w.jpg', publicId: 'w1' }], price: 100000, ...o });
  const bed = await mk({ title: 'Phase3 Variant Bed', inventory: 0, variants: [{ color: { name: 'Sand' }, size: { label: 'S' }, inventory: 0 }, { color: { name: 'Sand' }, size: { label: 'L' }, inventory: 5 }] });
  const [vOut, vIn] = bed.variants.map((v) => String(v._id));
  ok('variant product: option is required', (await W(null, { productId: String(bed._id), email: 'v@example.com' })).status === 400);
  ok('variant in stock -> 409; stray variant id -> 400', (await W(null, { productId: String(bed._id), variantId: vIn, email: 'v@example.com' })).status === 409 && (await W(null, { productId: String(bed._id), variantId: '000000000000000000000000', email: 'v@example.com' })).status === 400);
  ok('sold-out variant can be waitlisted', (await W(null, { productId: String(bed._id), variantId: vOut, email: 'v@example.com' })).status === 201);
  ok('a variant id on a simple product -> 400', (await W(null, { productId: String(salmon._id), variantId: vOut, email: 'v@example.com' })).status === 400);
  r = await api('GET', `/api/products/${bed.slug}`);
  ok('PDP: per-variant waitlist flag', r.json.product.variants.find((v) => v.id === vOut).canJoinWaitlist === true && r.json.product.variants.find((v) => v.id === vIn).canJoinWaitlist === false);

  r = await W(null, { productId: String(salmon._id), email: 'bye@example.com' });
  const byeId = r.json.id;
  ok('unsubscribe link needs a valid token', (await api('POST', '/api/waitlist/unsubscribe', { body: { id: byeId, token: 'wrong' } })).status === 400 && !!(await Waitlist.findById(byeId)));
  ok('valid unsubscribe link removes the entry', (await api('POST', '/api/waitlist/unsubscribe', { body: { id: byeId, token: signId(byeId) } })).status === 200 && !(await Waitlist.findById(byeId)));
  ok("nobody else can remove my entry", (await api('DELETE', `/api/waitlist/${myEntry._id}`, { token: t2 })).status === 404 && !!(await Waitlist.findById(myEntry._id)));

  const stayOut = await mk({ title: 'Phase3 Always Sold Out', inventory: 0 });
  await W(null, { productId: String(stayOut._id), email: 'still@example.com' });
  const doomed = await mk({ title: 'Phase3 Doomed', inventory: 0 });
  const dEntry = (await W(null, { productId: String(doomed._id), email: 'doomed@example.com' })).json.id;
  await Product.deleteOne({ _id: doomed._id });

  ok('admin waitlist overview: counts only, no email addresses', await (async () => { const x = await A('GET', '/api/admin/waitlist'); return x.status === 200 && x.json.items.some((i) => i.product?.slug === salmon.slug && i.waiting >= 2) && !JSON.stringify(x.json).includes('@'); })());
  ok('waitlist overview is admin only', (await api('GET', '/api/admin/waitlist', { token: t1 })).status === 403 && (await api('POST', '/api/admin/waitlist/notify', { token: t1 })).status === 403);

  await A('POST', '/api/admin/inventory', { updates: [{ id: String(salmon._id), inventory: 5 }] });
  await A('POST', '/api/admin/inventory', { updates: [{ id: String(bed._id), variantId: vOut, inventory: 3 }] });
  const pendingForSalmon = await Waitlist.countDocuments({ productId: salmon._id, notifiedAt: null });
  const sent = await notifyBackInStock();
  ok(`back in stock: everyone waiting is notified exactly once (${pendingForSalmon} salmon + 1 variant)`, sent === pendingForSalmon + 1, [sent, pendingForSalmon]);
  ok('entries are marked notified; still-sold-out entries keep waiting', (await Waitlist.countDocuments({ productId: salmon._id, notifiedAt: null })) === 0 && (await Waitlist.countDocuments({ productId: stayOut._id, notifiedAt: null })) === 1);
  ok('entries of deleted products are cleaned up', !(await Waitlist.findById(dEntry)));
  ok('a second run sends nothing (no double emails)', (await notifyBackInStock()) === 0);
  await Product.updateOne({ _id: salmon._id }, { inventory: 0 });
  r = await W(t1, { productId: String(salmon._id) });
  ok('sold out again: joining re-arms the old entry', r.json.alreadyOnList === true && (await Waitlist.findById(r.json.id)).notifiedAt === null);
  r = await A('POST', '/api/admin/waitlist/notify');
  ok('admin can trigger the check manually', r.status === 200 && r.json.sent === 0, r.json);

  /* ===================================================================== */
  section('ACCOUNT: password reset');
  const cookieOf = (res) => /refreshToken=([^;]+)/.exec(res.headers.get('set-cookie') || '')?.[1];
  const resetLink = async (email) => { await sleep(400); const m = [...S.serverLog().matchAll(new RegExp(`\\[PASSWORD RESET LINK FOR ${email.replace('.', '\\.')}\\] \\S+token=([a-f0-9]{64})`, 'g'))]; return m.at(-1)?.[1]; };
  await User.create({ name: 'Reset Me', email: 'reset@t.com', passwordHash: 'OldPass1!' });
  const loginRes = await api('POST', '/api/auth/login', { body: { email: 'reset@t.com', password: 'OldPass1!' } });
  const oldAccess = loginRes.json.accessToken, oldRefresh = cookieOf(loginRes);
  ok('refresh works before the reset', (await api('POST', '/api/auth/refresh', { body: { refreshToken: oldRefresh } })).status === 200);

  ok('forgot-password: invalid email -> 400', (await api('POST', '/api/auth/forgot-password', { body: { email: 'nope' } })).status === 400);
  const a1 = await api('POST', '/api/auth/forgot-password', { body: { email: 'nobody@t.com' } });
  const a2 = await api('POST', '/api/auth/forgot-password', { body: { email: 'reset@t.com' } });
  ok('forgot-password never reveals whether the account exists (identical answers)', a1.status === 200 && a2.status === 200 && JSON.stringify(a1.json) === JSON.stringify(a2.json), [a1.json, a2.json]);
  const tok = await resetLink('reset@t.com');
  ok('a reset link (64-hex token) was issued only for the real account', /^[a-f0-9]{64}$/.test(tok || '') && !(await resetLink('nobody@t.com')));
  const stored = await User.findOne({ email: 'reset@t.com' }).select('+passwordReset').lean();
  ok('only the HASH of the token is stored', stored.passwordReset.tokenHash && stored.passwordReset.tokenHash !== tok && stored.passwordReset.tokenHash.length === 64);
  ok('wrong token / short password rejected', (await api('POST', '/api/auth/reset-password', { body: { token: 'f'.repeat(64), password: 'NewPass1!' } })).status === 400 && (await api('POST', '/api/auth/reset-password', { body: { token: tok, password: '123' } })).status === 400);
  r = await api('POST', '/api/auth/reset-password', { body: { token: tok, password: '$2a$10$notAHashButStartsLikeOne' } });
  ok('reset works, signs the user in, never leaks secrets', r.status === 200 && !!r.json.accessToken && !('passwordReset' in r.json.user) && !('passwordHash' in r.json.user), r.json);
  const newAccess = r.json.accessToken;
  ok('a password that starts with "$2" is hashed properly (can log in with it)', (await api('POST', '/api/auth/login', { body: { email: 'reset@t.com', password: '$2a$10$notAHashButStartsLikeOne' } })).status === 200);
  ok('old password no longer works', (await api('POST', '/api/auth/login', { body: { email: 'reset@t.com', password: 'OldPass1!' } })).status === 400);
  ok('OLD access token is revoked', (await api('GET', '/api/auth/me', { token: oldAccess })).status === 401);
  ok('OLD refresh token is revoked', (await api('POST', '/api/auth/refresh', { body: { refreshToken: oldRefresh } })).status === 401);
  ok('the new session works', (await api('GET', '/api/auth/me', { token: newAccess })).status === 200);
  ok('reset link is single-use', (await api('POST', '/api/auth/reset-password', { body: { token: tok, password: 'Another1!' } })).status === 400);
  await api('POST', '/api/auth/forgot-password', { body: { email: 'reset@t.com' } });
  const tok2 = await resetLink('reset@t.com');
  await User.updateOne({ email: 'reset@t.com' }, { 'passwordReset.expiresAt': new Date(Date.now() - 1000) });
  ok('expired reset link rejected', (await api('POST', '/api/auth/reset-password', { body: { token: tok2, password: 'Another1!' } })).status === 400);

  section('ACCOUNT: change password + profile');
  const l2 = await api('POST', '/api/auth/login', { body: { email: 'reset@t.com', password: '$2a$10$notAHashButStartsLikeOne' } });
  const cur = '$2a$10$notAHashButStartsLikeOne';
  ok('change-password needs login', (await api('POST', '/api/auth/change-password', { body: {} })).status === 401);
  ok('wrong current / same password rejected', (await api('POST', '/api/auth/change-password', { token: l2.json.accessToken, body: { currentPassword: 'wrong', newPassword: 'Brand-new1' } })).status === 400 && (await api('POST', '/api/auth/change-password', { token: l2.json.accessToken, body: { currentPassword: cur, newPassword: cur } })).status === 400);
  const other = await api('POST', '/api/auth/login', { body: { email: 'reset@t.com', password: cur } }); // a second device
  r = await api('POST', '/api/auth/change-password', { token: l2.json.accessToken, body: { currentPassword: cur, newPassword: 'Brand-new1' } });
  ok('change works and this device continues with fresh tokens', r.status === 200 && (await api('GET', '/api/auth/me', { token: r.json.accessToken })).status === 200);
  ok('other devices are signed out', (await api('GET', '/api/auth/me', { token: other.json.accessToken })).status === 401 && (await api('GET', '/api/auth/me', { token: l2.json.accessToken })).status === 401);
  ok('new password logs in', (await api('POST', '/api/auth/login', { body: { email: 'reset@t.com', password: 'Brand-new1' } })).status === 200);
  r = await api('PATCH', '/api/auth/me', { token: t2, body: { name: 'User  Two  Renamed', phone: '+91 98765-43210' } });
  ok('profile update (name cleaned, phone normalised)', r.status === 200 && r.json.user.name === 'User Two Renamed' && r.json.user.phone === '9876543210', r.json);
  ok('profile validation', (await api('PATCH', '/api/auth/me', { token: t2, body: { phone: '12345' } })).status === 400 && (await api('PATCH', '/api/auth/me', { token: t2, body: { name: 'A' } })).status === 400);
  ok('phone can be cleared', (await api('PATCH', '/api/auth/me', { token: t2, body: { phone: '' } })).json.user.phone === '');
  await api('PATCH', '/api/auth/me', { token: t2, body: { name: 'User Two' } });

  /* ===================================================================== */
  section('ACCOUNT: address book + checkout');
  const AD = (token, m, p, body) => api(m, '/api/account/addresses' + p, { token, body });
  ok('addresses need login', (await api('GET', '/api/account/addresses')).status === 401);
  r = await AD(t1, 'POST', '', { ...addrOk, phone: '+91 98765-43210', label: 'Home' });
  ok('first address becomes the default; phone normalised', r.status === 201 && r.json.address.isDefault === true && r.json.address.phone === '9876543210', r.json);
  const home = r.json.address._id;
  r = await AD(t1, 'POST', '', { ...addrOk, label: 'Office', street: '99 Work Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' });
  const office = r.json.address._id;
  ok('second address is not the default', r.json.address.isDefault === false && r.json.addresses[0]._id === home);
  ok('invalid pincode / phone / street rejected', (await AD(t1, 'POST', '', { ...addrOk, pincode: '012345' })).status === 400 && (await AD(t1, 'POST', '', { ...addrOk, phone: '12345' })).status === 400 && (await AD(t1, 'POST', '', { ...addrOk, street: 'ab' })).status === 400);
  r = await AD(t1, 'POST', `/${office}/default`);
  ok('set default (only one default; default listed first)', r.json.addresses[0]._id === office && r.json.addresses.filter((a) => a.isDefault).length === 1);
  r = await AD(t1, 'PUT', `/${home}`, { city: 'New Delhi' });
  ok('partial update', r.status === 200 && r.json.address.city === 'New Delhi' && r.json.address.street === addrOk.street);
  ok('addresses are private to the user', (await AD(t2, 'GET', '')).json.addresses.length === 0 && (await AD(t2, 'PUT', `/${home}`, { city: 'X' })).status === 404 && (await AD(t2, 'DELETE', `/${home}`)).status === 404);

  const items = [{ productId: String(velvet._id), quantity: 1 }];
  r = await api('POST', '/api/orders', { token: t1, body: { items, addressId: office } });
  const o1 = r.json.order;
  ok('checkout with a saved address (addressId)', r.status === 201 && o1.shippingAddress.city === 'Gurugram' && o1.shippingAddress.pincode === '122001' && o1.shippingAddress.phone === '9876543210', r.json);
  ok('unknown addressId -> 404', (await api('POST', '/api/orders', { token: t1, body: { items, addressId: '000000000000000000000000' } })).status === 404);
  r = await api('POST', '/api/orders', { token: t1, body: { items, shippingAddress: { ...addrOk, phone: '123' } } });
  ok('checkout rejects a bad phone up front (not at the courier)', r.status === 400 && /mobile/i.test(r.json.error), r.json);
  r = await api('POST', '/api/orders', { token: t1, body: { items, shippingAddress: { ...addrOk, phone: '+91 98765 43210', pincode: '12345' } } });
  ok('...and a bad pincode', r.status === 400 && /pincode/i.test(r.json.error), r.json);
  r = await api('POST', '/api/orders', { token: t1, body: { items, shippingAddress: { ...addrOk, phone: '+91 98765 43210' } } });
  ok('formatted phone is normalised on the order', r.status === 201 && r.json.order.shippingAddress.phone === '9876543210');
  const o2 = r.json.order;
  await api('POST', `/api/orders/${o1._id}/cancel`, { token: t1, body: {} });
  await api('POST', `/api/orders/${o2._id}/cancel`, { token: t1, body: {} });
  r = await AD(t1, 'DELETE', `/${office}`);
  ok('deleting the default promotes another address', r.json.addresses.length === 1 && r.json.addresses[0].isDefault === true);
  for (let i = 0; i < 9; i++) await AD(t1, 'POST', '', { ...addrOk, label: 'Extra ' + i });
  ok('address book is capped at 10', (await AD(t1, 'POST', '', addrOk)).status === 400);

  /* ===================================================================== */
  section('CONTACT FORM');
  const C = (token, body) => api('POST', '/api/contact', { token, body });
  const before = await ContactMessage.countDocuments();
  r = await C(null, { name: 'Asha Rao', email: 'asha@example.com', topic: 'sizing', message: 'Which collar size fits a 4kg cat?', orderNumber: 'vt-2026-abc123' });
  ok('guest message accepted, reference returned', r.status === 201 && /^VT-C-[A-F0-9]{6}$/.test(r.json.reference), r.json);
  const saved = await ContactMessage.findOne({ reference: r.json.reference }).lean();
  ok('stored as new; order number upper-cased', saved.status === 'new' && saved.orderNumber === 'VT-2026-ABC123' && saved.topic === 'sizing');
  ok('validation (email / short message / topic / phone)', (await C(null, { name: 'A B', email: 'bad', message: 'long enough message here' })).status === 400 && (await C(null, { name: 'A B', email: 'a@b.co', message: 'short' })).status === 400 && (await C(null, { name: 'A B', email: 'a@b.co', message: 'long enough message here', topic: 'spam' })).status === 400 && (await C(null, { name: 'A B', email: 'a@b.co', message: 'long enough message here', phone: '12' })).status === 400);
  const count1 = await ContactMessage.countDocuments();
  r = await C(null, { name: 'Bot', email: 'bot@example.com', message: 'Buy cheap watches now please', website: 'http://spam.example' });
  ok('honeypot: bots get a normal answer but nothing is stored', r.status === 201 && (await ContactMessage.countDocuments()) === count1);
  r = await C(t1, { message: 'Where is my order, it has been a week?', topic: 'order' });
  ok('logged-in: name/email default from the account', r.status === 201 && (await ContactMessage.findOne({ reference: r.json.reference })).email === 'u1@t.com');
  ok('message HTML is escaped in the support email', !contactNotifyEmail({ reference: 'R', topic: 'other', name: '<img onerror=x>', email: 'a@b.co', message: '<script>alert(1)</script>' }).html.includes('<script>'));
  ok('admin inbox is admin only', (await api('GET', '/api/admin/contact', { token: t1 })).status === 403);
  r = await A('GET', '/api/admin/contact?status=new');
  ok('admin sees new messages + badge count', r.json.messages.length >= 2 && r.json.newCount === await ContactMessage.countDocuments({ status: 'new' }) && r.json.total === r.json.messages.length);
  const mid = r.json.messages[0]._id;
  r = await A('PATCH', `/api/admin/contact/${mid}`, { status: 'resolved', adminNote: 'Replied by email' });
  ok('mark resolved with a note', r.status === 200 && r.json.message.status === 'resolved' && r.json.message.adminNote === 'Replied by email');
  ok('bad status rejected', (await A('PATCH', `/api/admin/contact/${mid}`, { status: 'x' })).status === 400);
  ok('delete message', (await A('DELETE', `/api/admin/contact/${mid}`)).status === 200 && !(await ContactMessage.findById(mid)));

  /* ===================================================================== */
  section('GUEST ORDER TRACKING');
  const T = (body) => api('POST', '/api/track', { body });
  const place = async () => (await api('POST', '/api/orders', { token: t1, body: { items: [{ productId: String(velvet._id), quantity: 1, personalization: undefined }], shippingAddress: addrOk } })).json.order;
  const po = await place();
  await payuCallback('/api/payments/success', payuPayload(po, 'success', po.amount));
  await Order.updateOne({ _id: po._id }, { status: 'shipped', 'logistics.awb': 'AWB123456', 'logistics.courierName': 'BlueDart', 'logistics.status': 'in_transit', 'logistics.shippedAt': new Date() });
  r = await T({ orderNumber: po.orderNumber.toLowerCase(), email: ' U1@T.com ' });
  const tr = r.json.order;
  ok('matching order number + email (case/space tolerant) returns tracking', r.status === 200 && tr.orderNumber === po.orderNumber && tr.status === 'shipped' && tr.tracking.awb === 'AWB123456' && tr.tracking.courier === 'BlueDart', r.json);
  ok('timeline reflects progress', tr.timeline.map((s) => s.key + ':' + s.done).join() === 'placed:true,paid:true,processing:true,shipped:true,out_for_delivery:false,delivered:false', tr.timeline);
  ok('estimated delivery window from the shipping date', /^\d{4}-\d\d-\d\d$/.test(tr.estimatedDelivery.from) && tr.estimatedDelivery.from < tr.estimatedDelivery.to);
  ok('items listed; NO street / phone / payment data leaked', tr.items[0].title && tr.shipTo.city === 'Delhi' && !JSON.stringify(r.json).includes(addrOk.street) && !JSON.stringify(r.json).includes(addrOk.phone) && !('payment' in tr), r.json);
  const wrongEmail = await T({ orderNumber: po.orderNumber, email: 'someone.else@example.com' });
  const unknown = await T({ orderNumber: 'VT-2026-ZZZZZZ', email: 'u1@t.com' });
  ok('wrong email and unknown order give the SAME 404 (no probing)', wrongEmail.status === 404 && unknown.status === 404 && JSON.stringify(wrongEmail.json) === JSON.stringify(unknown.json), [wrongEmail.json, unknown.json]);
  ok('missing fields -> 400', (await T({ orderNumber: po.orderNumber })).status === 400 && (await T({ email: 'u1@t.com' })).status === 400);
  const co = await place();
  await api('POST', `/api/orders/${co._id}/cancel`, { token: t1, body: {} });
  r = await T({ orderNumber: co.orderNumber, email: 'u1@t.com' });
  ok('cancelled order: short timeline, no delivery estimate', r.json.order.status === 'cancelled' && r.json.order.timeline.map((s) => s.key).join() === 'placed,cancelled' && r.json.order.estimatedDelivery === null, r.json);
  ok('another customer cannot track it with their own email', (await T({ orderNumber: po.orderNumber, email: 'u2@t.com' })).status === 404);
}
