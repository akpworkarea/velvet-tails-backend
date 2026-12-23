// Phase 4: product codes, admin product list (active + inactive), locked code, delete cleanup, related products, bulk import related_codes
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import Product from '../models/Product.js';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import Collection from '../models/Collection.js';
import { validate } from '../utils/bulkImport/validate.js';
import { loadSnapshot } from '../utils/bulkImport/snapshot.js';
import { runImport } from '../utils/bulkImport/run.js';
import { openZip } from '../utils/bulkImport/images.js';
import { buildWorkbook, buildCsvZip } from '../utils/bulkImport/template.js';
import { parseWorkbook } from '../utils/bulkImport/parse.js';
import { api, ok, section } from './lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export default async function (S) {
  const { admin, t1 } = S;
  const A = (m, p, body) => api(m, p, { token: admin, body });
  let r;

  const pet = await PetType.findOne();
  const cat = await Category.findOne({ petType: pet._id, parent: null });
  const mk = (o) => Product.create({ description: 'Phase four test product', petType: pet._id, category: cat._id, images: [{ url: 'https://img.test/p.jpg', publicId: 'p4' }], price: 100000, inventory: 5, ...o });

  /* ===================================================================== */
  section('PRODUCT CODES: backfill of products that have none');
  const legacy = await Product.countDocuments({ $or: [{ productCode: { $exists: false } }, { productCode: null }] });
  ok('the seeded catalogue starts without codes', legacy >= 7, legacy);
  let out = execFileSync('node', ['scripts/backfillProductCodes.js'], { cwd: root, env: process.env }).toString();
  ok('dry run reports but writes nothing', /without a code: \d+/.test(out) && (await Product.countDocuments({ $or: [{ productCode: { $exists: false } }, { productCode: null }] })) === legacy, out.slice(-200));
  out = execFileSync('node', ['scripts/backfillProductCodes.js', '--apply'], { cwd: root, env: process.env }).toString();
  const coded = await Product.find({}).sort({ createdAt: 1, _id: 1 }).lean();
  ok('--apply gives every product a code', coded.every((p) => /^VT-\d{4}$/.test(p.productCode || '')), coded.map((p) => p.productCode));
  ok('codes are unique and start at VT-0001', new Set(coded.map((p) => p.productCode)).size === coded.length && coded.some((p) => p.productCode === 'VT-0001'));
  const before = coded.map((p) => p.productCode).join();
  execFileSync('node', ['scripts/backfillProductCodes.js', '--apply'], { cwd: root, env: process.env });
  ok('running it again changes nothing', (await Product.find({}).sort({ createdAt: 1, _id: 1 }).lean()).map((p) => p.productCode).join() === before);

  /* ===================================================================== */
  section('PRODUCT CODES: new products');
  const auto1 = await mk({ title: 'Auto Code One', slug: 'p4-auto-1' });
  const auto2 = await mk({ title: 'Auto Code Two', slug: 'p4-auto-2' });
  ok('a product saved without a code gets the next VT- code', /^VT-\d{4}$/.test(auto1.productCode) && auto1.productCode !== auto2.productCode, [auto1.productCode, auto2.productCode]);
  const typed = await mk({ title: 'Typed Code', slug: 'p4-typed', productCode: 'p4-typed-1' });
  ok('a typed code is kept (upper-cased)', typed.productCode === 'P4-TYPED-1', typed.productCode);
  await Product.findByIdAndDelete(auto2._id);
  const auto3 = await mk({ title: 'Auto Code Three', slug: 'p4-auto-3' });
  ok('the code of a deleted product is never handed out again', auto3.productCode !== auto2.productCode, [auto2.productCode, auto3.productCode]);

  r = await A('POST', '/api/admin/products', { title: 'No Images', description: 'long enough description', price: 100, productCode: 'bad code!' });
  ok('create refuses a code with spaces / symbols', r.status === 400 && /letters, numbers/.test(r.json?.error || ''), r);
  r = await A('POST', '/api/admin/products', { title: 'No Images', description: 'long enough description', price: 100, productCode: 'VT-9999' });
  ok('create refuses a typed VT- code (reserved)', r.status === 400 && /VT-/.test(r.json?.error || ''), r);
  r = await A('POST', '/api/admin/products', { title: 'No Images', description: 'long enough description', price: 100, productCode: typed.productCode });
  ok('create refuses a code that is already used (409)', r.status === 409 && /already used/.test(r.json?.error || ''), r);

  /* ===================================================================== */
  section('ADMIN PRODUCT LIST: active and inactive');
  const inactive = await mk({ title: 'Hidden Gem Product', slug: 'p4-hidden', productCode: 'HID-1', isActive: false });
  r = await api('GET', '/api/admin/products');
  ok('needs a login', r.status === 401, r.status);
  r = await api('GET', '/api/admin/products', { token: t1 });
  ok('needs an admin', r.status === 403, r.status);
  r = await A('GET', '/api/admin/products?limit=50');
  ok('default = all (shows the inactive one)', r.status === 200 && r.json.items.some((i) => i._id === String(inactive._id)) && r.json.counts.all === r.json.counts.active + r.json.counts.inactive, r.json?.counts);
  ok('rows carry code, status, image, taxonomy', r.json.items.every((i) => 'productCode' in i && typeof i.isActive === 'boolean') && !!r.json.items[0].petType?.name, r.json.items[0]);
  r = await A('GET', '/api/admin/products?status=inactive');
  ok('inactive tab shows only inactive products', r.json.items.length >= 1 && r.json.items.every((i) => i.isActive === false) && r.json.total === r.json.counts.inactive, r.json?.counts);
  r = await A('GET', '/api/admin/products?status=active&limit=50');
  ok('active tab hides inactive products', r.json.items.every((i) => i.isActive) && !r.json.items.some((i) => i._id === String(inactive._id)));
  r = await A('GET', '/api/admin/products?q=hid-1');
  ok('search by code (part, any case)', r.json.items.length === 1 && r.json.items[0].productCode === 'HID-1', r.json);
  r = await A('GET', '/api/admin/products?q=hidden%20gem');
  ok('search by name', r.json.items.length === 1 && r.json.items[0]._id === String(inactive._id));
  r = await A('GET', '/api/admin/products?q=(');
  ok('search text is not treated as a pattern', r.status === 200 && r.json.items.length === 0, r.status);
  r = await A('GET', '/api/admin/products?page=2&limit=3');
  ok('paging', r.json.items.length === 3 && r.json.page === 2 && r.json.totalPages >= 2, [r.json.page, r.json.totalPages]);
  r = await A('GET', `/api/admin/products?ids=${inactive._id},${auto1._id},nothex,${new mongoose.Types.ObjectId()}`);
  ok('?ids= returns exactly the existing ones (picker)', r.json.items.length === 2, r.json);
  ok('the public shop still hides the inactive product', (await api('GET', `/api/products/${inactive._id}`)).status === 404 && !(await api('GET', '/api/products?q=Hidden')).json.items?.some((i) => i._id === String(inactive._id)));

  /* ===================================================================== */
  section('ADMIN PRODUCT DETAIL (edit form) and related products');
  r = await A('GET', `/api/admin/products/${inactive._id}`);
  ok('an inactive product opens for editing', r.status === 200 && r.json.product.isActive === false && r.json.product.productCode === 'HID-1', r.status);
  ok('bad id -> 400, unknown -> 404', (await A('GET', '/api/admin/products/zzz')).status === 400 && (await A('GET', `/api/admin/products/${new mongoose.Types.ObjectId()}`)).status === 404);

  const main = await mk({ title: 'Main With Related', slug: 'p4-main', productCode: 'MAIN-1', relatedProducts: [inactive._id, auto1._id, typed._id] });
  r = await A('GET', `/api/admin/products/${main._id}`);
  ok('related products come back, in the saved order, with code + status', r.json.product.relatedProducts.map((x) => x.productCode).join() === `HID-1,${auto1.productCode},P4-TYPED-1` && r.json.product.relatedProducts[0].isActive === false, r.json.product.relatedProducts);
  // the edit form sends back what it loaded: related products must survive
  const sent = r.json.product.relatedProducts.map((x) => x._id);
  r = await A('PUT', `/api/admin/products/${main._id}`, { title: 'Main With Related (edited)', relatedProducts: sent });
  ok('saving the edit form keeps related products', r.status === 200 && (await Product.findById(main._id)).relatedProducts.length === 3, r.json);

  /* ===================================================================== */
  section('THE CODE IS LOCKED AFTER CREATION');
  r = await A('PUT', `/api/admin/products/${main._id}`, { productCode: 'OTHER-9' });
  ok('changing the code is refused', r.status === 400 && /can't be changed/.test(r.json?.error || ''), r.json);
  ok('...and nothing was saved', (await Product.findById(main._id)).productCode === 'MAIN-1');
  r = await A('PUT', `/api/admin/products/${main._id}`, { productCode: 'main-1', title: 'Main With Related' });
  ok('sending the same code back is harmless', r.status === 200 && (await Product.findById(main._id)).productCode === 'MAIN-1', r.json);

  /* ===================================================================== */
  section('DELETE removes the product from collections and related lists');
  const coll = await Collection.create({ name: 'P4 Manual', slug: 'p4-manual', mode: 'manual', productIds: [main._id, typed._id] });
  r = await A('DELETE', `/api/admin/products/${typed._id}`);
  ok('delete works', r.status === 200, r.json);
  ok('removed from the manual collection', (await Collection.findById(coll._id)).productIds.map(String).join() === String(main._id));
  ok('removed from related lists', !(await Product.findById(main._id)).relatedProducts.map(String).includes(String(typed._id)));
  r = await A('PUT', `/api/admin/collections/${coll._id}`, { productIds: [String(main._id)] });
  ok('the collection can still be saved', r.status === 200, r.json);
  const gone = await mk({ title: 'Inactive To Delete', slug: 'p4-gone', isActive: false });
  ok('an inactive product can be deleted too', (await A('DELETE', `/api/admin/products/${gone._id}`)).status === 200 && !(await Product.findById(gone._id)));

  /* ===================================================================== */
  section('BULK IMPORT: related_codes');
  const upload = async (ref) => ({ url: ref.value || 'https://img.test/x.jpg', publicId: `pid-${Math.random()}` });
  const deps = { upload, destroy: async () => {}, afterRun: () => {} };
  const row = (n, cells) => ({ row: n, cells });
  const prod = (code, title, extra = {}) => ({ product_code: code, title, description: 'A test product description', price: '499', animal: pet.name, category: cat.name, image_1: 'https://img.test/a.jpg', stock: '5', ...extra });
  const run = async (sheets, mode = 'A', approve = 'all') => {
    sheets = Object.fromEntries(Object.entries(sheets).map(([k, rows]) => [k, { rows }]));
    const snapshot = await loadSnapshot(sheets);
    const plan = validate({ sheets, snapshot, images: openZip(null), mode, updateStock: false, fileIssues: [] });
    const res = await runImport({ items: plan.items, mode, approve, deps });
    return { plan, res, byId: Object.fromEntries(plan.items.map((i) => [i.id, i])) };
  };
  const statusOf = (o, code) => o.plan.items.find((i) => i.kind === 'product' && i.data?.productCode === code);

  let o = await run({ products: [
    row(5, prod('BLK-A', 'Bulk Alpha Product', { related_codes: 'BLK-B|MAIN-1' })),
    row(6, prod('BLK-B', 'Bulk Beta Product', { related_codes: 'BLK-A' }))
  ] });
  const bA = await Product.findOne({ productCode: 'BLK-A' }).lean();
  const bB = await Product.findOne({ productCode: 'BLK-B' }).lean();
  ok('both new products are created', !!bA && !!bB, o.plan.items.map((i) => `${i.status}/${i.action}`));
  ok('related codes link to a product created later in the same file AND to an existing one', bA.relatedProducts.length === 2 && String(bA.relatedProducts[0]) === String(bB._id) && String(bA.relatedProducts[1]) === String(main._id), bA.relatedProducts);
  ok('a code can point back to a product created earlier', bB.relatedProducts.length === 1 && String(bB.relatedProducts[0]) === String(bA._id));

  o = await run({ products: [row(5, prod('BLK-C', 'Bulk Gamma Product', { related_codes: 'NOPE-1|blk-a' }))] });
  const errItem = o.plan.items.find((i) => i.kind === 'product');
  ok('an unknown related code is an error that names the code', errItem.status === 'error' && errItem.issues.some((i) => i.field === 'related_codes' && /NOPE-1/.test(i.message)), errItem.issues);
  ok('...and that product is not created', !(await Product.exists({ productCode: 'BLK-C' })));

  o = await run({ products: [row(5, prod('BLK-D', 'Bulk Delta Product', { related_codes: Array.from({ length: 13 }, (_, i) => `X${i}`).join('|') }))] });
  ok('more than 12 related codes is an error', o.plan.items[0].issues.some((i) => /too many/.test(i.message)), o.plan.items[0].issues);

  o = await run({ products: [row(5, prod('BLK-E', 'Bulk Epsilon Product', { related_codes: 'BLK-E|BLK-A' }))] });
  const selfItem = o.plan.items[0];
  ok('a product listed as related to itself: warning, ignored', selfItem.status !== 'error' && selfItem.issues.some((i) => i.level === 'warning' && /itself/.test(i.message)), selfItem.issues);
  ok('...and only the other code is linked', (await Product.findOne({ productCode: 'BLK-E' }).lean()).relatedProducts.length === 1);

  o = await run({ products: [row(5, prod('VT-7777', 'Reserved Prefix Product'))] });
  ok('a NEW product cannot use a VT- code', o.plan.items[0].status === 'error' && o.plan.items[0].issues.some((i) => /VT-/.test(i.message)), o.plan.items[0].issues);

  /* modes: existing product */
  const existingCode = (await Product.findById(auto1._id).lean()).productCode;
  o = await run({ products: [row(5, { product_code: existingCode, related_codes: 'BLK-A|BLK-B' })] }, 'A');
  ok('mode A never changes an existing product', (await Product.findById(auto1._id).lean()).relatedProducts.length === 0 && o.plan.items[0].action !== 'update', o.plan.items[0]);
  o = await run({ products: [row(5, { product_code: existingCode, related_codes: 'BLK-A|BLK-B' })] }, 'B', []);
  const upd = o.plan.items.find((i) => i.kind === 'product');
  ok('mode B shows related products as before -> after, for review', upd.action === 'update' && upd.changes?.some((c) => c.field === 'relatedProducts'), upd.changes);
  ok('...and nothing is written until approved', (await Product.findById(auto1._id).lean()).relatedProducts.length === 0);
  o = await run({ products: [row(5, { product_code: existingCode, related_codes: 'BLK-A|BLK-B' })] }, 'B', 'all');
  ok('approved: related products are set, in order', (await Product.findById(auto1._id).lean()).relatedProducts.map(String).join() === [bA._id, bB._id].map(String).join());
  o = await run({ products: [row(5, { product_code: existingCode, price: '555' })] }, 'C');
  ok('a blank related_codes cell leaves related products alone', (await Product.findById(auto1._id).lean()).relatedProducts.length === 2);
  o = await run({ products: [row(5, { product_code: existingCode, related_codes: 'BLK-A|BLK-B' })] }, 'C');
  ok('the same list again = no change', !o.plan.items[0].changes?.some((c) => c.field === 'relatedProducts'), o.plan.items[0].changes);
  o = await run({ products: [row(5, { product_code: 'VT-0001', related_codes: 'BLK-A' })] }, 'C');
  ok('an existing VT- code is accepted for updating', o.plan.items[0].action === 'update' && !o.plan.items[0].issues.some((i) => /generated automatically/.test(i.message)), o.plan.items[0]);

  /* ===================================================================== */
  section('BULK TEMPLATE: Existing products / Existing variants / Lists');
  await mk({ title: 'Variant Holder', slug: 'p4-var', productCode: 'VAR-1', variants: [{ color: { name: 'Red', hex: '#ff0000' }, size: { label: 'M' }, sku: 'VAR-1-RED-M', inventory: 4, price: 120000 }] }).catch(() => null);
  const catalog = { animals: await PetType.find().lean(), categories: await Category.find().lean(), products: await Product.find({ category: { $type: 'objectId' } }).lean() };
  const buf = Buffer.from(await buildWorkbook(catalog));
  const parsed = await parseWorkbook(buf);
  ok('the template parses back with no problems (reference tabs are ignored)', !parsed.issues.some((i) => i.level === 'error'), parsed.issues);
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
  ok('tabs: Existing products and Existing variants present, Lists hidden', ['Existing products', 'Existing variants'].every((n) => wb.getWorksheet(n)) && wb.getWorksheet('Lists').state === 'hidden', wb.worksheets.map((w) => w.name));
  const ep = wb.getWorksheet('Existing products');
  const codes = [];
  ep.eachRow((rw, n) => { if (n > 1) codes.push(rw.getCell(1).value); });
  ok('Existing products lists every product (active and inactive) with its code', codes.includes('HID-1') && codes.includes('MAIN-1') && codes.length === catalog.products.length, codes.length);
  ok('Existing variants lists the options with sku + stock', (() => { let hit = false; wb.getWorksheet('Existing variants').eachRow((rw) => { if (rw.getCell(5).value === 'VAR-1-RED-M' && rw.getCell(6).value === 4 && rw.getCell(7).value === 1200) hit = true; }); return hit; })());
  const dv = wb.getWorksheet('Products').dataValidations.model;
  const byCell = (a) => Object.entries(dv).find(([k]) => k.startsWith(a))?.[1];
  const catDv = Object.values(dv).find((v) => /MATCH\(\$F5&"\|\*"/.test(v.formulae?.[0] || ''));
  ok('category dropdown is filtered by the animal on the same row and blocks other values', !!catDv && catDv.errorStyle === 'stop', catDv);
  ok('animal / subcategory / variant code dropdowns block too', Object.values(dv).filter((v) => v.type === 'list' && /Lists!/.test(v.formulae?.[0] || '')).every((v) => v.errorStyle === 'stop'));
  const zip = (await import('adm-zip')).default;
  const names = new zip(buildCsvZip(catalog)).getEntries().map((e) => e.entryName);
  ok('CSV zip carries existing_products.csv and existing_variants.csv', names.includes('existing_products.csv') && names.includes('existing_variants.csv'), names);
  ok('the template route works for an admin', (await fetch(`${(await import('./lib.mjs')).BASE}/api/admin/import/template`, { headers: { Authorization: `Bearer ${admin}` } })).status === 200);
}
