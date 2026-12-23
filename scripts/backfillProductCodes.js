// Gives every product that has no productCode an automatic one (VT-0001, ...), oldest first.
//   node scripts/backfillProductCodes.js            dry run (writes nothing)
//   node scripts/backfillProductCodes.js --apply    write the codes
// Safe to run again: products that already have a code are never touched.
import 'dotenv/config';
import mongoose from 'mongoose';
import Product from '../models/Product.js';
import { nextProductCode } from '../utils/productCode.js';

const APPLY = process.argv.includes('--apply');
if (!process.env.MONGO_URI) { console.error('Set MONGO_URI first.'); process.exit(1); }

await mongoose.connect(process.env.MONGO_URI);
const missing = await Product.collection
  .find({ $or: [{ productCode: { $exists: false } }, { productCode: null }, { productCode: '' }] }, { projection: { title: 1 } })
  .sort({ createdAt: 1, _id: 1 })
  .toArray();

console.log(`Database: ${mongoose.connection.name}. Products without a code: ${missing.length}`);
for (const p of missing) {
  if (!APPLY) { console.log(`  would add a code to: ${p.title}`); continue; }
  const code = await nextProductCode();
  // native write: no hooks, and nothing else on the product changes
  await Product.collection.updateOne({ _id: p._id }, { $set: { productCode: code } });
  console.log(`  ${code}  ${p.title}`);
}
if (!APPLY && missing.length) console.log('Dry run only. Re-run with --apply to write.');
await mongoose.disconnect();
