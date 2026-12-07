// backend/scripts/migrateCatalog.js
//
// One-time (and safely re-runnable) migration from the old free-text product.category + tags
// to the new Animal -> Category -> Subcategory structure.
//
// Usage:
//   node scripts/migrateCatalog.js                  dry run: prints what WOULD happen, writes nothing
//   node scripts/migrateCatalog.js --apply          write changes (refuses in production without --i-know-this-is-prod)
//   node scripts/migrateCatalog.js --tree path.json use a different seed tree (default scripts/catalog-tree.json)
//   node scripts/migrateCatalog.js --skip-tree      don't create animals/categories, only migrate products
//
// What it does
//   1. Creates any missing Animals / Categories / Subcategories from the seed tree (never deletes or edits).
//   2. For every product that still has a string `category`:
//        - animal:    from tags (dog/cat) -> else from words in the old category/title
//        - category:  old string matched to a category of that animal (name / slug / "Dog Toys" == "Toys")
//        - subcategory: matched from title/tags when the category has children
//      The old string is kept in `legacyCategory`. Products it cannot place are LISTED, not guessed,
//      in scripts/out/catalog-unassigned-<timestamp>.json so you can assign them in the admin panel.
//   3. Backs up the touched products first (scripts/out/catalog-backup-<timestamp>.json).
//   4. Rebuilds search text and syncs indexes (replaces the old text index).

import 'dotenv/config';
import fs from 'fs';
import mongoose from 'mongoose';
import slugify from 'slugify';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const val = (f, d) => (has(f) ? args[args.indexOf(f) + 1] : d);
const APPLY = has('--apply');

if (APPLY && process.env.NODE_ENV === 'production' && !has('--i-know-this-is-prod')) {
  console.error('Refusing to write in production without --i-know-this-is-prod');
  process.exit(1);
}

const lc = (v) => String(v ?? '').toLowerCase().trim();
const slug = (s) => slugify(String(s), { lower: true, strict: true });
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasWord = (text, w) => new RegExp('(^|[^a-z0-9])' + esc(lc(w)) + '(s)?([^a-z0-9]|$)').test(lc(text));
const say = (...m) => console.log(APPLY ? '' : '[dry-run]', ...m);

// "Dog Toys" / "Cat Toys" / "Toys" all reduce to "toys" so old plain names still match
const core = (name, petName) => {
  const n = lc(name).replace(/&/g, 'and');
  const p = lc(petName).replace(/s$/, '');
  return n.replace(new RegExp('^' + esc(p) + 's?\\s+'), '').replace(/\s+/g, ' ').trim();
};

await mongoose.connect(process.env.MONGO_URI);
const out = { createdPets: 0, createdCats: 0, migrated: 0, unassigned: [] };

/* ------------------------------------------------ 1. seed the tree */
// In a dry run nothing is written, so "created" animals/categories are simulated in memory
// (same shape as DB docs) and the product matching below previews exactly what --apply will do.
const virtualPets = [];
const virtualCats = [];
const newId = () => new mongoose.Types.ObjectId();

if (!has('--skip-tree')) {
  const tree = JSON.parse(fs.readFileSync(val('--tree', 'scripts/catalog-tree.json'), 'utf8'));

  for (const [pi, p] of tree.petTypes.entries()) {
    const pSlug = p.slug || slug(p.name);
    let pet = await PetType.findOne({ slug: pSlug });
    if (!pet) {
      say(`+ animal "${p.name}"`);
      out.createdPets++;
      if (APPLY) pet = await PetType.create({ name: p.name, slug: pSlug, sortOrder: p.sortOrder ?? pi });
      else { pet = { _id: newId(), name: p.name, slug: pSlug }; virtualPets.push(pet); }
    }

    for (const [ci, c] of p.categories.entries()) {
      let cat = await Category.findOne({ petType: pet._id, slug: slug(c.name) });
      if (!cat) {
        say(`  + category "${c.name}" under ${pet.name}`);
        out.createdCats++;
        if (APPLY) cat = await Category.create({ petType: pet._id, name: c.name, group: c.group || '', sortOrder: ci });
        else { cat = { _id: newId(), petType: pet._id, parent: null, name: c.name, slug: slug(c.name), group: c.group || '' }; virtualCats.push(cat); }
      }
      for (const [si, childName] of (c.children || []).entries()) {
        if (await Category.exists({ petType: pet._id, slug: slug(childName) })) continue;
        say(`    + subcategory "${childName}" under ${c.name}`);
        out.createdCats++;
        if (APPLY) await Category.create({ petType: pet._id, parent: cat._id, name: childName, sortOrder: si });
        else virtualCats.push({ _id: newId(), petType: pet._id, parent: cat._id, name: childName, slug: slug(childName) });
      }
    }
  }
}

/* ------------------------------------------------ 2. migrate products */
const pets = [...(await PetType.find().lean()), ...virtualPets];
const cats = [...(await Category.find().lean()), ...virtualCats];
const petBySlug = (s) => pets.find((p) => p.slug === s);

// raw read: products still holding the OLD string category (ObjectId means already migrated)
const raw = await Product.collection.find({ category: { $type: 'string' } }).toArray();
console.log(`\n${raw.length} products still use the old text category.`);

const guessPet = (p) => {
  const tags = (p.tags || []).map(lc);
  const text = `${p.category} ${p.title}`;
  const dog = tags.includes('dog') || tags.includes('dogs') || anyWord(text, ['dog', 'puppy', 'canine']);
  const cat = tags.includes('cat') || tags.includes('cats') || anyWord(text, ['cat', 'kitten', 'feline']);
  if (dog && !cat) return petBySlug('dogs');
  if (cat && !dog) return petBySlug('cats');
  return null; // neither or both: don't guess
};
const anyWord = (text, list) => list.some((w) => hasWord(text, w));

const plan = [];
for (const p of raw) {
  const pet = guessPet(p);
  if (!pet) { out.unassigned.push({ id: String(p._id), title: p.title, oldCategory: p.category, reason: 'animal unclear (no/both dog+cat signals)' }); continue; }

  const top = cats.filter((c) => String(c.petType) === String(pet._id) && !c.parent);
  const want = core(p.category, pet.name);
  const hit = top.find((c) => core(c.name, pet.name) === want || c.slug === slug(p.category));
  if (!hit) { out.unassigned.push({ id: String(p._id), title: p.title, oldCategory: p.category, animal: pet.name, reason: 'no matching category' }); continue; }

  const subs = cats.filter((c) => String(c.parent) === String(hit._id));
  const titleTags = `${p.title} ${(p.tags || []).join(' ')}`;
  const sub = subs.find((s) => hasWord(titleTags, core(s.name, pet.name).replace(/s$/, ''))); // singular; hasWord allows a trailing 's'
  plan.push({ _id: p._id, petType: pet._id, category: hit._id, subcategory: sub?._id || null, legacy: p.category, snapshot: p });
}

console.log(`  can place:    ${plan.length}`);
console.log(`  cannot place: ${out.unassigned.length}  (listed in the report; assign them in the admin panel)`);

/* ------------------------------------------------ 3. write */
fs.mkdirSync('scripts/out', { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

if (out.unassigned.length) {
  const f = `scripts/out/catalog-unassigned-${stamp}.json`;
  fs.writeFileSync(f, JSON.stringify(out.unassigned, null, 2));
  console.log(`  unassigned report -> ${f}`);
}

if (APPLY && (plan.length || out.unassigned.length)) {
  const backup = `scripts/out/catalog-backup-${stamp}.json`;
  const touchedIds = new Set([...plan.map((x) => String(x._id)), ...out.unassigned.map((u) => u.id)]);
  fs.writeFileSync(backup, JSON.stringify(raw.filter((r) => touchedIds.has(String(r._id))), null, 2));
  console.log(`  backup of touched products -> ${backup}  (restore by writing these docs back)`);

  // Products we could not place keep no half-migrated state: they are HIDDEN until an admin assigns
  // animal/category (the old text moves to legacyCategory). Nothing is guessed, nothing is deleted.
  if (out.unassigned.length) {
    await Product.collection.bulkWrite(out.unassigned.map((u) => {
      const orig = raw.find((r) => String(r._id) === u.id);
      return {
        updateOne: {
          filter: { _id: orig._id },
          update: { $set: { legacyCategory: orig.category, isActive: false }, $unset: { category: '' } }
        }
      };
    }));
    console.log(`  ${out.unassigned.length} unplaceable products hidden (isActive=false) until assigned in the admin panel`);
  }
}

if (APPLY && plan.length) {

  await Product.collection.bulkWrite(plan.map((x) => ({
    updateOne: {
      filter: { _id: x._id },
      update: { $set: { petType: x.petType, category: x.category, subcategory: x.subcategory, legacyCategory: x.legacy, isActive: true } }
    }
  })));
  out.migrated = plan.length;

  // everything else gets defaults for the new fields
  await Product.collection.updateMany({ isActive: { $exists: false } }, { $set: { isActive: true } });
  await Product.collection.updateMany({ isFeatured: { $exists: false } }, { $set: { isFeatured: false, isBestseller: false, badges: [] } });

  const n = await Product.rebuildSearchText({});
  console.log(`  rebuilt search text for ${n} products`);
} else if (!APPLY) {
  for (const x of plan.slice(0, 15)) {
    const c = cats.find((c) => String(c._id) === String(x.category));
    const s = cats.find((c) => String(c._id) === String(x.subcategory));
    console.log(`  "${x.snapshot.title}"  ${x.legacy}  ->  ${pets.find((p) => String(p._id) === String(x.petType)).name} / ${c.name}${s ? ' / ' + s.name : ''}`);
  }
  if (plan.length > 15) console.log(`  ... and ${plan.length - 15} more`);
  console.log('\nDry run only. Re-run with --apply to write.');
}

if (APPLY) {
  await Product.syncIndexes(); // replaces the old text index with the new weighted one
  await Category.syncIndexes();
  await PetType.syncIndexes();
  console.log('  indexes synced');
}

console.log(`\nSummary: +${out.createdPets} animals, +${out.createdCats} categories/subcategories, ${out.migrated} products migrated, ${out.unassigned.length} need manual assignment.`);
await mongoose.disconnect();
