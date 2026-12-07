
import 'dotenv/config';
import fs from 'fs';
import mongoose from 'mongoose';
import Product from '../models/Product.js';

const lc = (v) => String(v ?? '').toLowerCase().trim();
const inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
const ranked = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));

await mongoose.connect(process.env.MONGO_URI);

const items = await Product.find({}).select('+legacyCategory').populate('category', 'name').lean();
for (const p of items) p.category = p.category?.name || p.legacyCategory || '';
const cats = new Map(), tags = new Map(), sizes = new Map(), colors = new Map();
let noImage = 0, noTags = 0, noSize = 0, noColor = 0, soldOut = 0, withPet = 0;
let minP = Infinity, maxP = 0, oldest = null, newest = null;
const untaggedPet = [];
const PET = ['dog', 'dogs', 'cat', 'cats'];

for (const p of items) {
  inc(cats, lc(p.category) || '(none)');
  const t = (p.tags || []).map(lc);
  t.forEach((x) => inc(tags, x));
  if (p.size) inc(sizes, lc(p.size)); else noSize++;
  if (p.color) inc(colors, lc(p.color)); else noColor++;
  if (!p.images || !p.images.length) noImage++;
  if (!t.length) noTags++;
  if (p.inventory <= 0) soldOut++;
  minP = Math.min(minP, p.price);
  maxP = Math.max(maxP, p.price);
  if (PET.some((x) => t.includes(x))) withPet++;
  else untaggedPet.push({ id: String(p._id), title: p.title, category: p.category });
  const d = new Date(p.createdAt);
  if (!oldest || d < oldest) oldest = d;
  if (!newest || d > newest) newest = d;
}

const report = {
  generatedAt: new Date().toISOString(),
  total: items.length,
  mayExceedFetchCap: items.length >= 100, // true => approve BE-D3
  priceMinPaise: items.length ? minP : null,
  priceMaxPaise: items.length ? maxP : null,
  soldOut, noImage, noTags, noSize, noColor,
  withPetTag: withPet, withoutPetTag: items.length - withPet,
  createdRange: { oldest, newest },
  categories: ranked(cats), tags: ranked(tags), sizes: ranked(sizes), colors: ranked(colors),
  untaggedPetSample: untaggedPet.slice(0, 50),
};

fs.mkdirSync('scripts/out', { recursive: true });
fs.writeFileSync('scripts/out/catalog-audit.json', JSON.stringify(report, null, 2));

console.log(`Products: ${report.total} (BE-D3 needed: ${report.mayExceedFetchCap})`);
console.log(`With dog/cat tag: ${withPet} without: ${items.length - withPet}`);
console.log('Categories:', report.categories.map((c) => `${c.name}(${c.count})`).join(', '));
console.log('Tags:', report.tags.map((c) => `${c.name}(${c.count})`).join(', ') || '(none)');
console.log('Wrote scripts/out/catalog-audit.json');

await mongoose.disconnect();