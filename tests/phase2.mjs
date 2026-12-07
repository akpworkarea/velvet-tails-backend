// Phase 2: variants, PDP content, stock/dispatch messaging, engraving, server-side cart, wishlist, reviews
import mongoose from 'mongoose';
import Product from '../models/Product.js';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import Cart from '../models/Cart.js';
import { expirePendingOrders } from '../jobs/expirePendingOrders.js';
import { computeShipping, stockStatus } from '../utils/availability.js';
import { itemDisplayName, itemEngraving } from '../utils/itemName.js';
import { api, ok, section, payuPayload, payuCallback, BASE } from './lib.mjs';

export default async function (S) {
  const { admin, t1, t2 } = S;
  const addr = { name: 'U One', phone: '9876543210', street: '1 Test St', city: 'Delhi', state: 'Delhi', pincode: '110001' };

  // ---- fixtures: two products (a collar that will get variants, an engravable tag) ----
  const pet = await PetType.findOne({ slug: 'cats' }).lean();
  const acc = await Category.findOne({ petType: pet._id, slug: 'cat-accessories' }).lean();
  const sub = await Category.findOne({ petType: pet._id, slug: 'cat-collars' }).lean();
  const mk = (o) => Product.create({
    description: 'A lovely handcrafted pet accessory for everyday comfort', petType: pet._id, category: acc._id, subcategory: sub._id,
    images: [{ url: 'https://img.test/1.jpg', publicId: 'img1' }, { url: 'https://img.test/2.jpg', publicId: 'img2' }], inventory: 0, ...o
  });
  const collar = await mk({ title: 'Phase2 Velvet Collar', price: 240000, originalPrice: 320000, soldCount: 5 });
  const tag = await mk({ title: 'Phase2 Engraved Brass Tag', price: 160000, inventory: 50 });
  const velvet = await Product.findOne({ title: /^Velvet Luxe/ });
  const pid = String(collar._id), tid = String(tag._id);

  // known settings for the whole suite
  await api('PUT', '/api/admin/settings', { token: admin, body: { freeShippingThreshold: 2000, flatShippingRate: 99, maxQtyPerItem: 10 } });
  await api('POST', '/api/admin/discounts', { token: admin, body: { code: 'welcome10', type: 'percentage', value: 10, description: '-10% Atelier Welcome' } });

  const invariant = async (id) => {
    const p = await Product.findById(id).lean();
    const sum = p.variants.filter((v) => v.isActive !== false).reduce((n, v) => n + v.inventory, 0);
    return { total: p.inventory, sum, ok: p.inventory === sum };
  };

  /* ===================================================================== */
  section('VARIANTS (admin)');
  const VP = `/api/admin/products/${pid}/variants`;
  ok('variant admin needs admin role', (await api('POST', VP, { token: t1, body: { colorName: 'x', inventory: 1 } })).status === 403);
  let r = await api('POST', VP, {
    token: admin, body: {
      variants: [
        { colorName: 'Royal Purple', colorHex: '#5C3975', sizeLabel: 'S', sizeRange: '6" – 8"', inventory: 10, imagePublicId: 'img1' },
        { colorName: 'Royal Purple', colorHex: '#5C3975', sizeLabel: 'M', sizeRange: '8" – 11"', inventory: 8, price: 2600 },
        { colorName: 'Blush', colorHex: '#E8B4B8', sizeLabel: 'S', inventory: 3, imagePublicId: 'img2' },
        { colorName: 'Blush', colorHex: '#E8B4B8', sizeLabel: 'M', inventory: 0 }
      ]
    }
  });
  ok('add 4 variants; product total = sum', r.status === 201 && r.json.variants.length === 4 && r.json.productInventory === 21, r.json);
  const V = r.json.variants; const [vPS, vPM, vBS, vBM] = V.map((v) => v.id);
  ok('SKUs auto-generated and unique', V.every((v) => v.sku) && new Set(V.map((v) => v.sku)).size === 4, V.map((v) => v.sku));
  ok('duplicate colour+size rejected', (await api('POST', VP, { token: admin, body: { colorName: 'Blush', sizeLabel: 'S', inventory: 1 } })).status === 400);
  ok('bad hex rejected', (await api('POST', VP, { token: admin, body: { colorName: 'Teal', colorHex: 'teal', sizeLabel: 'L', inventory: 1 } })).status === 400);
  ok('unknown imagePublicId rejected', (await api('POST', VP, { token: admin, body: { colorName: 'Teal', sizeLabel: 'L', inventory: 1, imagePublicId: 'nope' } })).status === 400);
  ok('negative inventory rejected', (await api('POST', VP, { token: admin, body: { colorName: 'Teal', sizeLabel: 'L', inventory: -2 } })).status === 400);
  ok('variant needs colour or size', (await api('POST', VP, { token: admin, body: { inventory: 1 } })).status === 400);
  ok('stock invariant holds', (await invariant(pid)).ok);

  section('PRODUCT PAGE payload');
  r = await api('GET', `/api/products/${collar.slug}`);
  const P = r.json.product;
  ok('PDP lists 4 variants + options (2 colours, 2 sizes)', P.variants.length === 4 && P.options.colors.length === 2 && P.options.sizes.length === 2, P.options);
  ok('default variant = first in-stock', P.defaultVariantId === vPS);
  ok('variant image resolved from product images', P.variants[0].image === 'https://img.test/1.jpg' && P.options.colors[0].image === 'https://img.test/1.jpg');
  ok('stock status per variant (in / low / out)', P.variants[0].stockStatus === 'in_stock' && P.variants[2].stockStatus === 'low_stock' && P.variants[3].stockStatus === 'out_of_stock', P.variants.map((v) => v.stockStatus));
  ok('variant price override + discount fields', P.variants[1].price === 260000 && P.variants[0].discountPercent === 25 && P.variants[0].saveAmount === 80000, P.variants[0]);
  ok('PDP has shipping/dispatch block', P.shipping.timezone && 'orderWithinSeconds' in P.shipping && /^\d{4}-\d\d-\d\d$/.test(P.shipping.deliveryFrom) && P.availability.status === 'in_stock', P.shipping);
  ok('PDP rating summary shape', P.ratingSummary.breakdown[5].percent === 0 && P.ratingSummary.count === 0 && typeof P.rating === 'number');
  r = await api('GET', '/api/products?q=phase2&facets=color,size');
  const card = r.json.items.find((i) => i._id === pid);
  ok('card: hasVariants/variantCount/swatches', card.hasVariants && card.variantCount === 4 && card.swatches.length === 2 && card.colors.length === 2 && !('variants' in card), card);
  ok('filter ?color=blush matches via variants', (await api('GET', '/api/products?color=blush')).json.items.some((i) => i._id === pid));
  ok('filter ?size=m matches via variants', (await api('GET', '/api/products?size=m')).json.items.some((i) => i._id === pid));
  ok('facets count variant colours/sizes', r.json.facets.color.some((c) => c.value === 'Blush' && c.count === 1) && r.json.facets.size.some((c) => c.value === 'M'), r.json.facets);

  section('Stock rules for variant products');
  r = await api('PUT', `/api/admin/products/${pid}`, { token: admin, body: { inventory: 99 } });
  ok('product-level inventory edit blocked when variants exist', r.status === 400 && /variant/i.test(r.json.error), r.json);
  r = await api('POST', '/api/admin/inventory', { token: admin, body: { updates: [{ id: pid, inventory: 5 }] } });
  ok('bulk inventory without variantId -> error entry', r.json.errors?.length === 1 && /variantId/.test(r.json.errors[0].error), r.json);
  r = await api('POST', '/api/admin/inventory', { token: admin, body: { updates: [{ id: pid, variantId: vBM, inventory: 4 }] } });
  ok('bulk inventory with variantId updates variant + total', r.json.results?.[0]?.productInventory === 25, r.json);
  r = await api('PUT', `${VP}/${vPM}`, { token: admin, body: { price: 2200 } });
  ok('edit variant price', r.status === 200 && r.json.variants.find((v) => v.id === vPM).price === 220000, r.json);
  r = await api('GET', '/api/products?q=phase2');
  ok('card shows "from" price when an option is cheaper', r.json.items.find((i) => i._id === pid).priceFrom === 220000, r.json.items[0]);
  ok('stock invariant holds', (await invariant(pid)).ok);

  section('Dispatch cut-off maths (unit)');
  const cfg = { timezone: 'Asia/Kolkata', dispatchCutoffHour: 14, deliveryDaysMin: 3, deliveryDaysMax: 5 };
  let sh = computeShipping(cfg, new Date('2026-11-15T05:00:00Z')); // 10:30 IST
  ok('before cut-off: ships today, countdown 3h30', sh.dispatchDay === 'today' && sh.orderWithinSeconds === 12600 && sh.dispatchDate === '2026-11-15' && sh.deliveryFrom === '2026-11-18' && sh.deliveryTo === '2026-11-20', sh);
  sh = computeShipping(cfg, new Date('2026-11-15T10:00:00Z')); // 15:30 IST
  ok('after cut-off: ships tomorrow, no countdown', sh.dispatchDay === 'tomorrow' && sh.orderWithinSeconds === null && sh.dispatchDate === '2026-11-16' && sh.deliveryFrom === '2026-11-19', sh);
  sh = computeShipping(cfg, new Date('2026-12-31T20:00:00Z')); // 01:30 IST on Jan 1
  ok('timezone date rollover handled', sh.dispatchDate === '2027-01-01' && sh.orderWithinSeconds === 12.5 * 3600, sh);
  ok('stockStatus thresholds', stockStatus(0).status === 'out_of_stock' && stockStatus(5).status === 'low_stock' && stockStatus(6).status === 'in_stock');

  /* ===================================================================== */
  section('PRODUCT PAGE content (admin)');
  r = await api('PUT', `/api/admin/products/${pid}`, {
    token: admin, body: {
      shortDescription: 'Royal purple velvet & silent brass', brandLine: 'FELINE SIGNATURE',
      highlights: JSON.stringify([{ label: 'Breakaway Safety Clasp' }, 'Whisker Weight (14g)']),
      sections: [{ key: 'materials', title: 'Materials & Craftsmanship', body: 'Organic velvet, solid brass.' }, { key: 'care', title: 'Care & Cleaning Guide', body: 'Spot clean.' }],
      relatedProducts: JSON.stringify([String(velvet._id), tid])
    }
  });
  ok('content fields saved (JSON string + array inputs)', r.status === 200 && r.json.product.highlights.length === 2 && r.json.product.sections.length === 2 && r.json.product.relatedProducts.length === 2, r.json);
  r = await api('GET', `/api/products/${collar.slug}`);
  ok('PDP shows brandLine/highlights/sections', r.json.product.brandLine === 'FELINE SIGNATURE' && r.json.product.highlights[0].label === 'Breakaway Safety Clasp' && r.json.product.sections[1].title === 'Care & Cleaning Guide' && r.json.product.shortDescription.startsWith('Royal'), r.json.product.sections);
  ok('invalid JSON rejected', (await api('PUT', `/api/admin/products/${pid}`, { token: admin, body: { highlights: 'not json {' } })).status === 400);
  ok('bad related id rejected', (await api('PUT', `/api/admin/products/${pid}`, { token: admin, body: { relatedProducts: ['zzz'] } })).status === 400);
  ok('too many highlights rejected', (await api('PUT', `/api/admin/products/${pid}`, { token: admin, body: { highlights: Array.from({ length: 9 }, (_, i) => 'h' + i) } })).status === 400);
  r = await api('GET', `/api/products/${collar.slug}/related`);
  ok('related: hand-picked first, in order', r.json.items[0]._id === String(velvet._id) && r.json.items[1]._id === tid, r.json.items.map((i) => i.title));

  section('PERSONALISATION config (admin)');
  r = await api('PUT', `/api/admin/products/${tid}`, { token: admin, body: { personalization: JSON.stringify({ enabled: true, label: 'Engraving', maxLines: 2, maxCharsPerLine: 20, fee: 50, instructions: 'Name on line 1, phone on line 2' }) } });
  ok('engraving enabled with ₹50 fee (rupees -> paise)', r.status === 200 && r.json.product.personalization.fee === 5000 && r.json.product.personalization.enabled, r.json.product?.personalization);
  r = await api('GET', `/api/products/${tag.slug}`);
  ok('PDP exposes engraving rules', r.json.product.personalization.enabled && r.json.product.personalization.feeRupees === '50.00' && r.json.product.personalization.maxCharsPerLine === 20, r.json.product.personalization);
  ok('card flags personalizable', (await api('GET', '/api/products?q=phase2')).json.items.find((i) => i._id === tid).personalizable === true);
  ok('invalid engraving config rejected', (await api('PUT', `/api/admin/products/${tid}`, { token: admin, body: { personalization: { enabled: true, maxLines: 99 } } })).status === 400);

  /* ===================================================================== */
  section('CART');
  const add = (token, body) => api('POST', '/api/cart/items', { token, body });
  ok('cart needs login', (await api('GET', '/api/cart')).status === 401);
  r = await api('GET', '/api/cart', { token: t1 });
  ok('empty cart shape', r.status === 200 && r.json.items.length === 0 && r.json.summary.total === 0 && r.json.canCheckout === false);
  r = await add(t1, { productId: pid, quantity: 1 });
  ok('variant product without variantId -> asks to choose options', r.status === 400 && /choose options/i.test(r.json.error), r.json);
  ok('unknown variant rejected', (await add(t1, { productId: pid, variantId: '000000000000000000000000', quantity: 1 })).status === 400);
  ok("another product's variant id rejected", (await add(t1, { productId: tid, variantId: vPS, quantity: 1 })).status === 400);
  r = await add(t1, { productId: pid, variantId: vPS, quantity: 2 });
  const L1 = r.json.items[0];
  ok('add variant line (live price, label, image)', r.status === 201 && L1.qty === 2 && L1.unitPrice === 240000 && L1.variantLabel === 'Royal Purple / S (6" – 8")' && L1.image === 'https://img.test/1.jpg' && L1.eyebrow === 'FELINE SIGNATURE' && L1.highlights.length === 2, L1);
  ok('summary: subtotal, MRP savings', r.json.summary.subtotal === 480000 && r.json.summary.savings === 160000 && r.json.itemCount === 2, r.json.summary);
  r = await add(t1, { productId: pid, variantId: vPS, quantity: 1 });
  ok('adding the same line merges quantities', r.json.items.length === 1 && r.json.items[0].qty === 3);
  r = await add(t1, { productId: pid, variantId: vPS, quantity: 20 });
  ok('per-item maximum enforced (cart total would be 23)', r.status === 400 && /at most 10/.test(r.json.error), r.json);
  r = await add(t1, { productId: pid, variantId: vBS, quantity: 5 });
  ok('over-stock add rejected with available count (variant has 3)', r.status === 400 && /Only 3 available/.test(r.json.error), r.json);
  ok('quantity must be whole number >= 1', (await add(t1, { productId: pid, variantId: vPS, quantity: 0 })).status === 400);

  section('CART: engraving');
  r = await add(t1, { productId: tid, quantity: 1, personalization: { lines: ['Luna', '555-0192'] } });
  const T1 = r.json.items.find((i) => i.productId === tid);
  ok('engraved line: text + fee added to unit price', r.status === 201 && T1.personalization.text === 'Luna • 555-0192' && T1.unitPrice === 165000 && T1.personalization.fee === 5000, T1);
  r = await add(t1, { productId: tid, quantity: 1, personalization: { text: 'Luna\n555-0192' } });
  ok('same engraving (text form) merges', r.json.items.filter((i) => i.productId === tid).length === 1 && r.json.items.find((i) => i.productId === tid).qty === 2);
  r = await add(t1, { productId: tid, quantity: 1, personalization: { lines: ['Max'] } });
  ok('different engraving = separate line', r.json.items.filter((i) => i.productId === tid).length === 2, r.json.items.map((i) => i.personalization?.text));
  ok('engraving line too long rejected', (await add(t1, { productId: tid, quantity: 1, personalization: { lines: ['A'.repeat(21)] } })).status === 400);
  ok('too many lines rejected', (await add(t1, { productId: tid, quantity: 1, personalization: { lines: ['a', 'b', 'c'] } })).status === 400);
  ok('unprintable characters rejected', (await add(t1, { productId: tid, quantity: 1, personalization: { lines: ['<b>x</b>'] } })).status === 400);
  ok('engraving on a non-personalisable product rejected', (await add(t1, { productId: pid, variantId: vPS, quantity: 1, personalization: { lines: ['Hi'] } })).status === 400);
  await api('PUT', `/api/admin/products/${tid}`, { token: admin, body: { personalization: { enabled: true, required: true, maxLines: 2, maxCharsPerLine: 20, fee: 50 } } });
  ok('required engraving enforced', (await add(t1, { productId: tid, quantity: 1 })).status === 400);
  await api('PUT', `/api/admin/products/${tid}`, { token: admin, body: { personalization: { enabled: true, required: false, maxLines: 2, maxCharsPerLine: 20, fee: 50 } } });
  r = await add(t1, { productId: tid, quantity: 1 });
  ok('plain (no engraving) line of an optional-engraving product = no fee', r.status === 201 && r.json.items.find((i) => i.productId === tid && !i.personalization).unitPrice === 160000, r.json.items);

  section('CART: edit / save for later / promo');
  r = await api('GET', '/api/cart', { token: t1 });
  const lineMax = r.json.items.find((i) => i.personalization?.text === 'Max');
  const lineLuna = r.json.items.find((i) => i.personalization?.text === 'Luna • 555-0192');
  const linePlain = r.json.items.find((i) => i.productId === tid && !i.personalization);
  r = await api('PATCH', `/api/cart/items/${lineLuna.id}`, { token: t1, body: { quantity: 3 } });
  ok('PATCH quantity', r.status === 200 && r.json.items.find((i) => i.id === lineLuna.id).qty === 3);
  ok('PATCH quantity beyond stock rejected', (await api('PATCH', `/api/cart/items/${lineMax.id}`, { token: t1, body: { quantity: 999 } })).status === 400);
  r = await api('PATCH', `/api/cart/items/${lineMax.id}`, { token: t1, body: { personalization: { lines: ['Luna', '555-0192'] } } });
  const merged = r.json.items.find((i) => i.personalization?.text === 'Luna • 555-0192');
  ok('editing engraving to match another line merges them', r.status === 200 && merged.qty === 4 && !r.json.items.some((i) => i.id === lineMax.id), r.json.items.map((i) => [i.personalization?.text, i.qty]));
  r = await api('PATCH', `/api/cart/items/${linePlain.id}`, { token: t1, body: { quantity: 0 } });
  ok('PATCH quantity 0 removes the line', r.status === 200 && !r.json.items.some((i) => i.id === linePlain.id));
  r = await api('POST', `/api/cart/items/${merged.id}/save-for-later`, { token: t1 });
  ok('save for later: leaves cart + totals, appears in saved', r.json.saved.length === 1 && r.json.items.length === 1 && r.json.summary.subtotal === 720000 && r.json.savedCount === 1, r.json.summary);
  r = await api('POST', `/api/cart/items/${merged.id}/move-to-cart`, { token: t1 });
  ok('move back to cart', r.json.saved.length === 0 && r.json.items.length === 2);
  ok('unknown line -> 404', (await api('DELETE', '/api/cart/items/000000000000000000000000', { token: t1 })).status === 404);

  r = await api('POST', '/api/cart/promo', { token: t1, body: { code: 'welcome10' } });
  const cartSub = r.json.summary.subtotal;
  ok('promo applied (message from description, 10% off)', r.status === 200 && r.json.promo.applied && r.json.promo.message === 'WELCOME10 applied (-10% Atelier Welcome)' && r.json.summary.discount === Math.round(cartSub * 0.1), [r.json.promo, r.json.summary]);
  ok('invalid promo -> 400 with reason', (await api('POST', '/api/cart/promo', { token: t1, body: { code: 'NOPE' } })).status === 400);
  r = await api('DELETE', '/api/cart/promo', { token: t1 });
  ok('promo removed', r.json.promo === null && r.json.summary.discount === 0);
  await api('POST', '/api/cart/promo', { token: t1, body: { code: 'welcome10' } });

  section('CART: free-shipping bar, issues, recommendations');
  r = await api('GET', '/api/cart', { token: t1 });
  ok('big cart qualifies for free shipping', r.json.summary.qualifiesForFreeShipping && r.json.summary.shippingCost === 0 && r.json.summary.freeShippingProgress === 100, r.json.summary);
  await Cart.deleteMany({ userId: S.u2._id });
  r = await add(t2, { productId: tid, quantity: 1, personalization: { lines: ['Zed'] } });
  ok('small cart: progress + amount to free shipping', r.json.summary.shippingCost === 9900 && r.json.summary.freeShippingProgress === Math.round((165000 / 200000) * 100) && r.json.summary.amountToFreeShipping === 35000, r.json.summary);
  ok('carts are per user', (await api('GET', '/api/cart', { token: t1 })).json.items.every((i) => i.personalization?.text !== 'Zed'));
  await Cart.deleteMany({ userId: S.u2._id });

  await api('POST', '/api/admin/inventory', { token: admin, body: { updates: [{ id: pid, variantId: vPS, inventory: 1 }] } });
  r = await api('GET', '/api/cart', { token: t1 });
  const bad = r.json.items.find((i) => i.productId === pid);
  ok('stock drop shows an issue on the line and blocks checkout', bad.issues[0]?.code === 'insufficient_stock' && bad.issues[0].available === 1 && r.json.canCheckout === false, bad.issues);
  r = await api('POST', '/api/orders', { token: t1, body: { fromCart: true, shippingAddress: addr } });
  ok('checkout from a cart with a stock problem fails clearly', r.status === 400 && /Only 1 available/.test(r.json.error), r.json);
  await api('POST', '/api/admin/inventory', { token: admin, body: { updates: [{ id: pid, variantId: vPS, inventory: 10 }] } });

  r = await api('GET', '/api/cart/recommendations?limit=4', { token: t1 });
  ok('recommendations: hand-picked, never items already in cart', r.status === 200 && r.json.items.length >= 1 && r.json.items.some((i) => i._id === String(velvet._id)) && !r.json.items.some((i) => [pid, tid].includes(i._id)), r.json.items.map((i) => i.title));

  section('CART: guest-cart merge');
  r = await api('POST', '/api/cart/merge', {
    token: t2, body: {
      items: [
        { productId: pid, variantId: vPS, quantity: 50 },
        { productId: '000000000000000000000000', quantity: 1 },
        { productId: tid, quantity: 1, personalization: { lines: ['X'.repeat(30)] } }
      ], discountCode: 'welcome10'
    }
  });
  ok('merge: over-stock trimmed, bad lines skipped (not failed)', r.status === 200 && r.json.items.length === 1 && r.json.items[0].qty === 10 && r.json.skipped.length === 2, [r.json.items?.map((i) => i.qty), r.json.skipped]);
  ok('merge: promo carried over', r.json.promo?.applied === true);
  await Cart.deleteMany({ userId: S.u2._id });

  /* ===================================================================== */
  section('CHECKOUT FROM CART (variants + engraving)');
  const savedLine = await add(t1, { productId: pid, variantId: vBS, quantity: 1 });
  await api('POST', `/api/cart/items/${savedLine.json.items.find((i) => i.variantId === vBS).id}/save-for-later`, { token: t1 });
  r = await api('GET', '/api/cart', { token: t1 });
  const cartTotal = r.json.summary.total;
  r = await api('POST', '/api/orders/quote', { token: t1, body: { fromCart: true } });
  ok('quote fromCart = cart summary', r.status === 200 && r.json.breakdown.total === cartTotal && r.json.discountCode === 'WELCOME10', [r.json, cartTotal]);
  const before = { v: (await Product.findById(pid)).variants.find((x) => String(x._id) === vPS).inventory, tot: (await Product.findById(pid)).inventory, tag: (await Product.findById(tid)).inventory };
  r = await api('POST', '/api/orders', { token: t1, body: { fromCart: true, shippingAddress: addr } });
  const o = r.json.order;
  const oc = o?.items.find((i) => i.productId === pid), ot = o?.items.find((i) => i.productId === tid);
  ok('order created from cart (saved-for-later line excluded)', r.status === 201 && o.items.length === 2 && o.discountCode === 'WELCOME10', r.json);
  ok('order line snapshots variant (id, sku, label, colour, size, image, MRP)', oc.variantId === vPS && oc.sku === V[0].sku && oc.variantLabel === 'Royal Purple / S (6" – 8")' && oc.color === 'Royal Purple' && oc.size === 'S' && oc.image === 'https://img.test/1.jpg' && oc.price === 240000 && oc.originalPrice === 320000 && oc.qty === 3, oc);
  ok('order line snapshots engraving + fee', ot.personalization.lines.join('|') === 'Luna|555-0192' && ot.personalizationFee === 5000 && ot.price === 165000 && ot.qty === 4, ot);
  ok('amount = subtotal - discount + tax + shipping', o.amount === o.subtotal - o.discount + o.tax + o.shippingCost && o.subtotal === 3 * 240000 + 4 * 165000, o);
  const after = await Product.findById(pid);
  ok('stock reserved on the variant AND the product total', after.variants.find((x) => String(x._id) === vPS).inventory === before.v - 3 && after.inventory === before.tot - 3 && (await Product.findById(tid)).inventory === before.tag - 4, [after.inventory, before.tot]);
  ok('stock invariant holds', (await invariant(pid)).ok);
  ok('display helpers for invoice/shipping', itemDisplayName(oc) === 'Phase2 Velvet Collar – Royal Purple / S (6" – 8")' && itemEngraving(ot) === 'Engraving: Luna • 555-0192');

  await payuCallback('/api/payments/success', payuPayload(o, 'success', o.amount));
  r = await api('GET', '/api/cart', { token: t1 });
  ok('after payment: bought lines + used promo leave the cart; saved-for-later stays', r.json.items.length === 0 && r.json.saved.length === 1 && r.json.promo === null, [r.json.items.length, r.json.saved.length, r.json.promo]);
  const inv = await fetch(BASE + `/api/orders/${o._id}/invoice`, { headers: { Authorization: `Bearer ${t1}` } });
  const buf = Buffer.from(await inv.arrayBuffer());
  ok('invoice PDF generates for variant + engraved items', inv.status === 200 && buf.subarray(0, 4).toString() === '%PDF', inv.status);
  await Cart.deleteMany({ userId: S.u1._id });

  section('VARIANT stock under concurrency + lifecycle');
  await api('POST', '/api/admin/inventory', { token: admin, body: { updates: [{ id: pid, variantId: vBS, inventory: 2 }] } });
  const one = [{ productId: pid, variantId: vBS, quantity: 1 }];
  const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => api('POST', '/api/orders', { token: i % 2 ? t1 : t2, body: { items: one, shippingAddress: addr } })));
  const won = burst.filter((x) => x.status === 201);
  ok(`8 racing buyers, variant stock 2 -> exactly 2 orders (got ${won.length})`, won.length === 2, burst.map((b) => b.status).join());
  let p2 = await Product.findById(pid);
  ok('variant at 0, product total consistent', p2.variants.find((x) => String(x._id) === vBS).inventory === 0 && (await invariant(pid)).ok, await invariant(pid));
  await api('POST', `/api/orders/${won[0].json.order._id}/cancel`, { token: won[0].json.order.userId === String(S.u1._id) ? t1 : t2, body: {} });
  ok('cancel restores variant stock + total', p2 && (await Product.findById(pid)).variants.find((x) => String(x._id) === vBS).inventory === 1 && (await invariant(pid)).ok);
  await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(won[1].json.order._id) }, { $set: { createdAt: new Date(Date.now() - 20 * 60000) } });
  await expirePendingOrders();
  ok('expiry restores variant stock exactly once', (await Product.findById(pid)).variants.find((x) => String(x._id) === vBS).inventory === 2 && (await invariant(pid)).ok, await invariant(pid));

  r = await api('PUT', `${VP}/${vBM}`, { token: admin, body: { isActive: false } });
  ok('hiding a variant removes it from the total', r.status === 200 && (await invariant(pid)).ok);
  r = await api('GET', `/api/products/${collar.slug}`);
  ok('hidden variant not on the product page', r.json.product.variants.length === 3 && !r.json.product.variants.some((v) => v.id === vBM));
  ok('hidden variant cannot be ordered', (await api('POST', '/api/orders/quote', { token: t1, body: { items: [{ productId: pid, variantId: vBM, quantity: 1 }] } })).status === 400);
  await api('PUT', `${VP}/${vBM}`, { token: admin, body: { isActive: true } });
  const cl = await add(t1, { productId: pid, variantId: vPM, quantity: 1 });
  r = await api('DELETE', `${VP}/${vPM}`, { token: admin });
  ok('delete variant', r.status === 200 && r.json.variants.length === 3 && (await invariant(pid)).ok);
  r = await api('GET', '/api/cart', { token: t1 });
  ok('cart line of a deleted variant shows an issue instead of crashing', r.status === 200 && r.json.items[0].issues[0]?.code === 'variant_unavailable' && r.json.canCheckout === false, r.json.items[0]);
  await Cart.deleteMany({ userId: S.u1._id });
  await Order.deleteMany({ 'items.productId': collar._id });
  await api('POST', '/api/admin/inventory', { token: admin, body: { updates: [{ id: pid, variantId: vPS, inventory: 10 }, { id: pid, variantId: vBS, inventory: 6 }] } });

  /* ===================================================================== */
  section('WISHLIST');
  ok('wishlist needs login', (await api('GET', '/api/wishlist')).status === 401);
  r = await api('POST', `/api/wishlist/${velvet._id}`, { token: t1 });
  ok('add to wishlist', r.status === 201 && r.json.count === 1, r.json);
  ok('add is idempotent', (await api('POST', `/api/wishlist/${velvet._id}`, { token: t1 })).json.count === 1);
  await api('POST', `/api/wishlist/${pid}`, { token: t1 });
  r = await api('GET', '/api/wishlist', { token: t1 });
  ok('list: newest first, card payload', r.json.count === 2 && r.json.items[0]._id === pid && r.json.items[0].hasVariants && r.json.items[1]._id === String(velvet._id), r.json.items.map((i) => i.title));
  r = await api('GET', '/api/wishlist/ids', { token: t1 });
  ok('ids endpoint (heart state)', r.json.ids.length === 2 && r.json.ids.includes(pid));
  ok('wishlists are per user', (await api('GET', '/api/wishlist/ids', { token: t2 })).json.ids.length === 0);
  ok('unknown product -> 404, bad id -> 400', (await api('POST', '/api/wishlist/000000000000000000000000', { token: t1 })).status === 404 && (await api('POST', '/api/wishlist/xyz', { token: t1 })).status === 400);
  await Product.updateOne({ _id: collar._id }, { isActive: false });
  ok('hidden product drops out of the list', (await api('GET', '/api/wishlist', { token: t1 })).json.count === 1);
  await Product.updateOne({ _id: collar._id }, { isActive: true });
  r = await api('DELETE', `/api/wishlist/${velvet._id}`, { token: t1 });
  ok('remove (and removing again is fine)', r.json.count === 1 && (await api('DELETE', `/api/wishlist/${velvet._id}`, { token: t1 })).status === 200);
  r = await api('POST', '/api/wishlist/merge', { token: t2, body: { productIds: [String(velvet._id), pid, 'bad', '000000000000000000000000'] } });
  ok('guest wishlist merge: valid ones added, junk skipped', r.status === 200 && r.json.ids.length === 2 && r.json.skipped === 2, r.json);

  /* ===================================================================== */
  section('REVIEWS');
  r = await api('GET', `/api/products/${collar.slug}/reviews`);
  ok('no reviews yet: empty list + zero summary', r.status === 200 && r.json.total === 0 && r.json.summary.count === 0 && r.json.summary.breakdown[5].count === 0, r.json);
  ok('eligibility needs login', (await api('GET', `/api/products/${collar.slug}/reviews/eligibility`)).status === 401);
  r = await api('GET', `/api/products/${collar.slug}/reviews/eligibility`, { token: t1 });
  ok('not a buyer: cannot review', r.json.canReview === false && r.json.reason === 'not_purchased', r.json);
  ok('POST review without purchase -> 403', (await api('POST', `/api/products/${collar.slug}/reviews`, { token: t1, body: { rating: 5, body: 'Great collar, my cat loves it' } })).status === 403);

  const buy = async (token, userId, email) => {
    const x = await api('POST', '/api/orders', { token, body: { items: [{ productId: pid, variantId: vPS, quantity: 1 }], shippingAddress: addr } });
    await payuCallback('/api/payments/success', payuPayload(x.json.order, 'success', x.json.order.amount, email));
    await Order.updateOne({ _id: x.json.order._id }, { status: 'delivered', 'logistics.deliveredAt': new Date() });
    return x.json.order;
  };
  await buy(t1, S.u1._id, 'u1@t.com'); await buy(t2, S.u2._id, 'u2@t.com');
  r = await api('GET', `/api/products/${collar.slug}/reviews/eligibility`, { token: t1 });
  ok('delivered buyer is eligible (verified)', r.json.canReview === true && r.json.verified === true, r.json);
  ok('rating validated', (await api('POST', `/api/products/${collar.slug}/reviews`, { token: t1, body: { rating: 6, body: 'Great collar, my cat loves it' } })).status === 400);
  ok('text length validated', (await api('POST', `/api/products/${collar.slug}/reviews`, { token: t1, body: { rating: 5, body: 'nice' } })).status === 400);
  r = await api('POST', `/api/products/${collar.slug}/reviews`, { token: t1, body: { rating: 5, title: 'Perfect', body: 'Lovely velvet, my cat adores it', petName: 'Luna', petBreed: 'Ragdoll' } });
  ok('verified buyer posts review -> approved', r.status === 201 && r.json.status === 'approved' && r.json.review.verified === true, r.json);
  ok('duplicate review -> 409', (await api('POST', `/api/products/${collar.slug}/reviews`, { token: t1, body: { rating: 4, body: 'Trying to review twice here' } })).status === 409);
  ok('eligibility now says already_reviewed', (await api('GET', `/api/products/${collar.slug}/reviews/eligibility`, { token: t1 })).json.reason === 'already_reviewed');
  let pr = await Product.findById(pid).lean();
  ok('product rating/count/distribution updated', pr.rating === 5 && pr.reviewCount === 1 && pr.ratingCounts[4] === 1, [pr.rating, pr.reviewCount, pr.ratingCounts]);
  await api('POST', `/api/products/${collar.slug}/reviews`, { token: t2, body: { rating: 4, body: 'Good quality and fits well' } });
  r = await api('GET', `/api/products/${collar.slug}/reviews`);
  ok('summary: average 4.5, 50% / 50% split', r.json.summary.average === 4.5 && r.json.summary.count === 2 && r.json.summary.breakdown[5].percent === 50 && r.json.summary.breakdown[4].percent === 50, r.json.summary);
  const rv = r.json.items.find((i) => i.petName === 'Luna');
  ok('public review: masked name, pet, verified, purchased option, no email/ids', rv.name === 'User O.' && rv.initials === 'UO' && rv.petBreed === 'Ragdoll' && rv.verified && rv.variantLabel === 'Royal Purple / S (6" – 8")' && !('userId' in rv) && !JSON.stringify(rv).includes('@'), rv);
  ok('sort=lowest / rating filter', (await api('GET', `/api/products/${collar.slug}/reviews?sort=lowest`)).json.items[0].rating === 4 && (await api('GET', `/api/products/${collar.slug}/reviews?rating=5`)).json.total === 1);
  r = await api('GET', `/api/products/${collar.slug}`);
  ok('product page rating summary matches', r.json.product.ratingSummary.average === 4.5 && r.json.product.ratingSummary.count === 2 && r.json.product.rating === 4.5 && r.json.product.reviewCount === 2);
  const mine = (await api('GET', '/api/reviews/mine', { token: t2 })).json.reviews[0];
  ok('"my reviews" includes product info', mine.product.slug === collar.slug && mine.status === 'approved', mine);
  r = await api('PUT', `/api/reviews/${mine.id}`, { token: t2, body: { rating: 2, body: 'Changed my mind about this one' } });
  pr = await Product.findById(pid).lean();
  ok('editing a review recalculates the rating', r.status === 200 && pr.rating === 3.5, pr.rating);
  ok("cannot edit/delete someone else's review", (await api('PUT', `/api/reviews/${mine.id}`, { token: t1, body: { rating: 1, body: 'trying to edit other review' } })).status === 404 && (await api('DELETE', `/api/reviews/${mine.id}`, { token: t1 })).status === 404);
  await api('DELETE', `/api/reviews/${mine.id}`, { token: t2 });
  pr = await Product.findById(pid).lean();
  ok('deleting a review recalculates', pr.rating === 5 && pr.reviewCount === 1);

  section('REVIEW moderation');
  ok('moderation is admin only', (await api('GET', '/api/admin/reviews', { token: t1 })).status === 403);
  await api('PUT', '/api/admin/settings', { token: admin, body: { reviewsAutoApprove: false } });
  r = await api('POST', `/api/products/${collar.slug}/reviews`, { token: t2, body: { rating: 1, body: 'Spam spam spam spam spam spam' } });
  ok('with auto-approve off the review is pending', r.status === 201 && r.json.status === 'pending' && /approved/i.test(r.json.message), r.json);
  ok('pending review hidden from the public + rating unchanged', (await api('GET', `/api/products/${collar.slug}/reviews`)).json.total === 1 && (await Product.findById(pid)).reviewCount === 1);
  r = await api('GET', '/api/admin/reviews?status=pending', { token: admin });
  const pend = r.json.reviews[0];
  ok('admin sees pending queue with user email + product', r.json.pendingCount >= 1 && pend.user.email === 'u2@t.com' && pend.product.slug === collar.slug, r.json);
  r = await api('PATCH', `/api/admin/reviews/${pend.id}`, { token: admin, body: { status: 'approved' } });
  ok('approve -> public + rating updated', r.status === 200 && r.json.productRating.reviewCount === 2 && r.json.productRating.rating === 3 && (await api('GET', `/api/products/${collar.slug}/reviews`)).json.total === 2, r.json);
  r = await api('PATCH', `/api/admin/reviews/${pend.id}`, { token: admin, body: { status: 'rejected' } });
  ok('reject -> hidden again, rating restored', r.json.productRating.rating === 5 && (await api('GET', `/api/products/${collar.slug}/reviews`)).json.total === 1);
  ok('bad status rejected', (await api('PATCH', `/api/admin/reviews/${pend.id}`, { token: admin, body: { status: 'weird' } })).status === 400);
  ok('admin delete', (await api('DELETE', `/api/admin/reviews/${pend.id}`, { token: admin })).status === 200);
  await api('PUT', '/api/admin/settings', { token: admin, body: { reviewsAutoApprove: true } });

  const u3 = await User.create({ name: 'Walk In', email: 'u3@t.com', passwordHash: 'Pass1234!' });
  const t3 = (await api('POST', '/api/auth/login', { body: { email: 'u3@t.com', password: 'Pass1234!' } })).json.accessToken;
  await api('PUT', '/api/admin/settings', { token: admin, body: { reviewsRequirePurchase: false } });
  r = await api('POST', `/api/products/${collar.slug}/reviews`, { token: t3, body: { rating: 3, body: 'Bought it elsewhere, decent quality' } });
  ok('purchase requirement can be switched off -> review saved as NOT verified', r.status === 201 && r.json.review.verified === false, r.json);
  await api('PUT', '/api/admin/settings', { token: admin, body: { reviewsRequirePurchase: true } });
  ok('settings expose the review switches', (await api('GET', '/api/admin/settings', { token: admin })).json.settings.reviewsRequirePurchase === true);
}
