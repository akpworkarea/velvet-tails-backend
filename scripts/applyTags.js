// backend/scripts/applyTags.js
// Usage: 
//   node scripts/applyTags.js (dry run)
//   node scripts/applyTags.js --apply (write; refuses in production without --i-know-this-is-prod)
//   node scripts/applyTags.js --rollback scripts/out/tag-backup-XXXX.json [--apply]

import 'dotenv/config';
import fs from 'fs';
import mongoose from 'mongoose';
import Product from '../models/Product.js';

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const val = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
const APPLY = has('--apply');

if (APPLY && process.env.NODE_ENV === 'production' && !has('--i-know-this-is-prod')) {
  console.error('Refusing to write in production without --i-know-this-is-prod');
  process.exit(1);
}

const lc = (v) => String(v ?? '').toLowerCase().trim();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasWord = (text, w) => new RegExp('(^|[^a-z0-9])' + esc(lc(w)) + '(s)?([^a-z0-9]|$)').test(lc(text));
const anyWord = (text, list = []) => list.some((w) => hasWord(text, w));

await mongoose.connect(process.env.MONGO_URI);
const col = Product.collection; // native driver: no hooks, no timestamps

if (has('--rollback')) {
  const backup = JSON.parse(fs.readFileSync(val('--rollback'), 'utf8'));
  console.log(`${APPLY ? 'Restoring' : 'Would restore'} tags on ${backup.length} products`);
  if (APPLY) {
    for (const b of backup) {
      await col.updateOne({ _id: new mongoose.Types.ObjectId(b.id) }, { $set: { tags: b.tags } });
    }
  }
  await mongoose.disconnect();
  process.exit(0);
}

const { rules } = JSON.parse(fs.readFileSync(val('--rules', 'scripts/tag-rules.json'), 'utf8'));
const items = await Product.find({}).select('+legacyCategory').populate('category', 'name').lean();
// category is now a reference; the rules' categoryWords match its name (or the pre-migration text)
for (const p of items) p.category = p.category?.name || p.legacyCategory || '';
const changes = [];

for (const p of items) {
  const have = new Set((p.tags || []).map(lc));
  const toAdd = new Set();
  for (const r of rules) {
    const w = r.when || {};
    const hit = anyWord(p.category, w.categoryWords) || 
                anyWord(p.title, w.titleWords) || 
                (w.tagWords || []).some((x) => have.has(lc(x)));
    if (hit) {
      r.add.forEach((t) => {
        if (!have.has(lc(t))) toAdd.add(lc(t));
      });
    }
  }
  if (toAdd.size) {
    changes.push({ id: String(p._id), title: p.title, before: p.tags || [], add: [...toAdd] });
  }
}

console.log(`${changes.length} of ${items.length} products would receive tags`);
changes.slice(0, 40).forEach((c) => console.log(` - ${c.title}: +${c.add.join(', ')}`));

if (APPLY && changes.length) {
  fs.mkdirSync('scripts/out', { recursive: true });
  const file = `scripts/out/tag-backup-${Date.now()}.json`;
  fs.writeFileSync(file, JSON.stringify(changes.map((c) => ({ id: c.id, tags: c.before })), null, 2));
  console.log('Backup written:', file);

  for (const c of changes) {
    await col.updateOne(
      { _id: new mongoose.Types.ObjectId(c.id) },
      { $addToSet: { tags: { $each: c.add } } }
    );
  }
  console.log('Applied.');
} else if (!APPLY) {
  console.log('Dry run only. Re-run with --apply to write.');
}

await mongoose.disconnect();