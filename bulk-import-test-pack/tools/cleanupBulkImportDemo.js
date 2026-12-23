/**
 * Removes everything the bulk-import TEST PACK created, so you can run the tests again from a clean state.
 *
 *   node scripts/cleanupBulkImportDemo.js            dry run: only lists what would be removed
 *   node scripts/cleanupBulkImportDemo.js --apply    really delete it
 *
 * What it removes
 *   1. Every animal / category / subcategory / product that an import job RECORDED AS CREATED, for jobs whose
 *      workbook is one of the pack files (01_master_..., 02_update_..., 03_update_..., 04_image_links, 05_excel_quirks, 06_codes_and_related_products).
 *   2. Every product whose productCode starts with "BIT-" (also covers jobs that were already deleted).
 *   3. The import jobs of those pack files.
 *   4. Their pictures on Cloudinary (failures are only reported).
 * It also puts back the description of the SEEDED category "Dog Health & Wellness", which file 02 changes on purpose.
 *
 * What it never touches: your seeded demo catalog, and any animal/category that still has products it did not create.
 * Safety: refuses to write unless the database name looks like dev/test/demo/staging/local (override: --any-db).
 * Flags:  --apply   --any-db   --keep-jobs   --keep-images
 */
import dns from 'node:dns';
import 'dotenv/config';
import mongoose from 'mongoose';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import ImportJob from '../models/ImportJob.js';
import { destroyCloudinary } from '../utils/bulkImport/images.js';
import { CATEGORIES, PRODUCTS, DEMO_TAG } from './lib/demoCatalogData.js';

const args = new Set(process.argv.slice(2));
const APPLY = args.has('--apply');
const PACK_FILE = /^0[1-6]_.*\.xlsx$/i;
const CODE_PREFIX = /^BIT-/;

try { dns.setServers(['8.8.8.8', '1.1.1.1']); } catch { /* optional */ }
await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
const dbName = mongoose.connection.name;
console.log(`Database: ${dbName}${APPLY ? '' : '  (dry run, nothing is deleted)'}`);
if (APPLY && !args.has('--any-db') && !/dev|test|demo|staging|local/i.test(dbName)) {
  console.error(`Refusing to delete from "${dbName}": its name does not look like a dev/test database.\nIf this really is the one you want, re-run with --any-db.`);
  await mongoose.disconnect(); process.exit(1);
}

/* ---- 1. collect what the pack's jobs created ---- */
const jobs = (await ImportJob.find({}).select('fileNames results status').lean()).filter((j) => (j.fileNames || []).some((n) => PACK_FILE.test(n)));
const ids = { animals: new Set(), categories: new Set(), subcategories: new Set(), products: new Set() };
for (const j of jobs) for (const r of Object.values(j.results || {})) if (r.outcome === 'created' && r.docId && ids[r.sheet]) ids[r.sheet].add(String(r.docId));

/* ---- 2. products by code (covers expired jobs) ---- */
const byCode = await Product.find({ productCode: CODE_PREFIX }).select('_id').lean();
byCode.forEach((p) => ids.products.add(String(p._id)));

const products = await Product.find({ _id: { $in: [...ids.products] } }).lean();
const cats = await Category.find({ _id: { $in: [...ids.categories, ...ids.subcategories] } }).lean();
const animals = await PetType.find({ _id: { $in: [...ids.animals] } }).lean();
const productIds = new Set(products.map((p) => String(p._id)));

/* ---- 3. safety: keep anything that still holds products we did not create ---- */
const foreignProducts = await Product.find({ _id: { $nin: [...productIds] } }).select('category subcategory petType').lean();
const usedCat = new Set(); const usedAnimal = new Set();
for (const p of foreignProducts) { if (p.category) usedCat.add(String(p.category)); if (p.subcategory) usedCat.add(String(p.subcategory)); if (p.petType) usedAnimal.add(String(p.petType)); }
const allCats = await Category.find({}).select('_id parent petType').lean();
const doomedCats = new Set(cats.map((c) => String(c._id)));
// a category is also kept if a surviving category is its child
for (const c of allCats) if (c.parent && !doomedCats.has(String(c._id))) { usedCat.add(String(c.parent)); }
const keepCats = cats.filter((c) => usedCat.has(String(c._id)));
const delCats = cats.filter((c) => !usedCat.has(String(c._id)));
const delAnimals = animals.filter((a) => !usedAnimal.has(String(a._id)) && !allCats.some((c) => String(c.petType) === String(a._id) && !doomedCats.has(String(c._id))));
const keepAnimals = animals.filter((a) => !delAnimals.includes(a));

const seedCat = CATEGORIES.find((c) => c.slug === 'dog-health-wellness');
const hw = await Category.findOne({ slug: 'dog-health-wellness' });
const seedDesc = seedCat?.description ?? '';
const hwChanged = hw && seedCat && (hw.description ?? '') !== seedDesc;

const pics = [];
for (const p of products) for (const i of p.images || []) pics.push(i.publicId);
for (const d of [...delCats, ...delAnimals]) if (d.image?.publicId) pics.push(d.image.publicId);

console.log(`\nImport jobs of the test pack : ${jobs.length}`);
console.log(`Products to delete           : ${products.length}`);
console.log(`Subcategories/categories     : ${delCats.length}${keepCats.length ? `  (keeping ${keepCats.length} that still hold other products: ${keepCats.map((c) => c.name).join(', ')})` : ''}`);
console.log(`Animals                      : ${delAnimals.length}${keepAnimals.length ? `  (keeping ${keepAnimals.length}: ${keepAnimals.map((a) => a.name).join(', ')})` : ''}`);
console.log(`Pictures on Cloudinary       : ${args.has('--keep-images') ? 0 : pics.length}`);
console.log(`Restore "Dog Health & Wellness" description: ${hwChanged ? 'yes' : 'not needed'}`);
if (delAnimals.length) console.log('  animals :', delAnimals.map((a) => a.name).join(' | '));
if (!APPLY) { console.log('\nDry run only. Add --apply to delete.'); await mongoose.disconnect(); process.exit(0); }

/* ---- 4. delete: products, then subcategories, categories, animals ---- */
const r1 = await Product.deleteMany({ _id: { $in: products.map((p) => p._id) } });
// products that were linked to the deleted ones (file 06) lose those links, and file 06's one update to a SEEDED product
// (DEMO-001: related_codes) is put back to the seeded list
await Product.updateMany({ relatedProducts: { $in: products.map((p) => p._id) } }, { $pull: { relatedProducts: { $in: products.map((p) => p._id) } } });
{
  const first = PRODUCTS[0];
  const seeded = await Product.findOne({ title: first.title, tags: DEMO_TAG }).select('_id').lean();
  if (seeded && first.rel?.length) {
    const byTitle = new Map((await Product.find({ tags: DEMO_TAG }).select('title').lean()).map((p) => [p.title, p._id]));
    const want = first.rel.map((k) => byTitle.get(PRODUCTS.find((p) => p.key === k)?.title)).filter(Boolean);
    await Product.updateOne({ _id: seeded._id }, { $set: { relatedProducts: want } });
  }
}
const subs = delCats.filter((c) => c.parent); const tops = delCats.filter((c) => !c.parent);
const r2 = await Category.deleteMany({ _id: { $in: subs.map((c) => c._id) } });
const r3 = await Category.deleteMany({ _id: { $in: tops.map((c) => c._id) } });
const r4 = await PetType.deleteMany({ _id: { $in: delAnimals.map((a) => a._id) } });
if (hwChanged) { hw.description = seedDesc; await hw.save(); }
let r5 = { deletedCount: 0 };
if (!args.has('--keep-jobs')) r5 = await ImportJob.deleteMany({ _id: { $in: jobs.map((j) => j._id) } });
if (!args.has('--keep-images')) for (const id of pics) await destroyCloudinary(id);
console.log(`\nDeleted: ${r1.deletedCount} products, ${r2.deletedCount + r3.deletedCount} categories, ${r4.deletedCount} animals, ${r5.deletedCount} import jobs.`);
await mongoose.disconnect();
