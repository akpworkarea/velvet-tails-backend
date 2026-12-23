// Builds bulk-import-test-pack/excel/06_codes_and_related_products.xlsx from the CURRENT template builder, so the sheet always has the
// current tabs (Existing products, Existing variants, filtered dropdowns) and the demo products' real codes (DEMO-001 ...).
//   node scripts/buildTestSheet06.js           (reads your database for the "Existing ..." tabs; writes nothing to it)
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import { buildWorkbook } from '../utils/bulkImport/template.js';

const OUT = path.resolve(process.argv[2] || 'bulk-import-test-pack/excel/06_codes_and_related_products.xlsx');
await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);

const base = { animal: 'Dogs', category: 'Dog Collars & Leashes', price: '499', stock: '10', image_1: 'shared-ok.jpg', description: 'Test product for codes and related products.' };
const P = (code, title, extra = {}) => ({ product_code: code, title, ...base, ...extra });
const thirteen = Array.from({ length: 13 }, (_, i) => `DEMO-${String(i + 1).padStart(3, '0')}`).join('|');

// id, tab, what it tests, expected in the check (mode A), what happens on import
const PLAN = [];
const add = (id, tab, cells, what, expectA, onImport) => { PLAN.push({ id, tab, cells, what, expectA, onImport }); };

const products = [
  ['PR-01', P('BIT-REL-001', 'Related Test One', { stock: '', related_codes: 'DEMO-001|DEMO-002' }), 'NEW product linked to two EXISTING products by their codes.', 'READY (will be created)', 'Created. Open it in the admin: "Complete the look" shows Velvet Plush Collar and Night Walk Reflective Leash.'],
  ['PR-02', P('BIT-REL-002', 'Related Test Two', { related_codes: 'BIT-REL-001|DEMO-013' }), 'NEW product linked to a product created in the SAME file (BIT-REL-001) and to an INACTIVE existing product (DEMO-013).', 'READY (will be created)', 'Created, both linked. The inactive one is linked but customers never see it on the shop.'],
  ['PR-03', P('BIT-REL-003', 'Related Test Three', { related_codes: 'NOPE-999' }), 'Related code that exists nowhere.', 'ERROR - related_codes: no product has the code "NOPE-999"', 'Skipped (not created).'],
  ['PR-04', P('BIT-REL-004', 'Related Test Four', { related_codes: thirteen }), 'THIRTEEN related codes (maximum is 12).', 'ERROR - related_codes: 13 related products is too many', 'Skipped.'],
  ['PR-05', P('BIT-REL-005', 'Related Test Five', { related_codes: 'BIT-REL-005|DEMO-003' }), 'A product listing ITSELF as related.', 'READY with a WARNING (its own code is ignored)', 'Created, linked only to DEMO-003.'],
  ['PR-06', P('VT-9001', 'Reserved Prefix Test'), 'NEW product that tries a code starting with VT- (those are generated automatically).', 'ERROR - product_code: codes starting with VT- are generated automatically', 'Skipped.'],
  ['PR-07', P('BIT-REL-007', 'Related Test Seven', { related_codes: 'BIT-REL-003' }), 'Related to a product in this file that has an ERROR (PR-03), so it will not exist.', 'READY (the check cannot know PR-03 fails at import)', 'Created, but its result carries a note: "these related codes could not be linked (not imported): BIT-REL-003".'],
  ['PR-08', { product_code: 'DEMO-001', related_codes: 'DEMO-002|DEMO-003' }, 'EXISTING product (found by its code), only related_codes filled. Everything else blank = unchanged.', 'Mode A: EXISTS (left alone).  Mode B/C: READY, update, shown as related products before -> after', 'Mode A: nothing. Mode B: updated only if approved. Mode C: updated at once. Restored by cleanupBulkImportDemo.js.'],
  ['PR-09', P('BIT-MKY-001', 'Monkey Toy Test', { animal: 'Demo Monkeys', category: 'Demo Monkey Toys' }), 'NEW animal + NEW category typed on their own tabs, then used here (the "pet monkey" case).', 'READY (animal and category are defined in this same file)', 'Created together with the animal and the category.']
];
products.forEach(([id, cells, what, expectA, onImport], i) => add(id, 'Products', { row: 5 + i, cells }, what, expectA, onImport));

const variants = [
  ['VA-01', { product_code: 'BIT-REL-001', color: 'Red', size: 'M', stock: '5' }, 'Option of a NEW product.', 'READY', 'Created. Product stock becomes the total of its options.'],
  ['VA-02', { product_code: 'BIT-REL-001', color: 'Red', size: 'L', stock: '3' }, 'Second option of the same new product.', 'READY', 'Created.'],
  ['VA-03', { product_code: 'DEMO-001', color: 'Teal', size: 'XS', stock: '4' }, 'NEW option for an EXISTING product (its code is on the Products tab, row PR-08).', 'Mode A: EXISTS (the product DEMO-001 is left alone, so nothing is added). Mode B/C: READY (new option)', 'Mode A: nothing. Mode B: added if approved. Mode C: added at once.']
];
variants.forEach(([id, cells, what, expectA, onImport], i) => add(id, 'Variants', { row: 5 + i, cells }, what, expectA, onImport));
add('AN-01', 'Animals', { row: 5, cells: { animal_name: 'Demo Monkeys' } }, 'NEW animal.', 'READY (will be created)', 'Created.');
add('CA-01', 'Categories', { row: 5, cells: { animal: 'Demo Monkeys', category_name: 'Demo Monkey Toys', group: 'toys' } }, 'NEW category inside the NEW animal.', 'READY (will be created)', 'Created.');

const byTab = { animals: [], categories: [], subcategories: [], products: [], variants: [] };
for (const p of PLAN) byTab[p.tab.toLowerCase()].push(p.cells);

const catalog = { animals: await PetType.find().lean(), categories: await Category.find().lean(), products: await Product.find({ category: { $type: 'objectId' } }).lean() };
const addPlanTab = (wb) => {
  const ws = wb.addWorksheet('Test Plan');
  ws.columns = [{ width: 8 }, { width: 11 }, { width: 10 }, { width: 70 }, { width: 62 }, { width: 70 }];
  ws.addRow(['TEST PLAN for 06_codes_and_related_products.xlsx  (ignored by the importer; safe to leave in)']).font = { bold: true, size: 13 };
  ws.addRow(['Use with images.zip. Run it on the freshly seeded demo data (seedDemoCatalog.js --apply). It needs the demo codes DEMO-001 ... DEMO-013.']);
  ws.addRow([]);
  ws.addRow(['ID', 'Tab', 'Excel row', 'What it tests', 'Expected in the check', 'What happens on Import']).font = { bold: true };
  for (const p of PLAN) ws.addRow([p.id, p.tab, p.cells.row, p.what, p.expectA, p.onImport]);
  ws.eachRow((r) => { r.alignment = { wrapText: true, vertical: 'top' }; });
};
const buf = await buildWorkbook(catalog, byTab, addPlanTab);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.from(buf));
console.log(`Wrote ${OUT} (${PLAN.length} rows)`);
await mongoose.disconnect();
