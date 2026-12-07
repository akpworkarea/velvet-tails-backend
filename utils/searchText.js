import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import Collection from '../models/Collection.js';
import Product from '../models/Product.js';
import { memo } from './cache.js';

/** lower-case, letters/digits/spaces only, collapsed; null if too short/long to be a real search */
export const normalizeTerm = (q) => {
  const t = String(q ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  return t.length >= 2 && t.length <= 60 ? t : null;
};

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Damerau-Levenshtein (adjacent swaps count as one edit) with an early exit
const distance = (a, b, max) => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
};

const words = (text) => String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);

/** Every word the shop actually uses (animals, categories, collections, product titles/tags) with how often it appears. */
const vocabulary = () => memo('search:vocab', 300_000, async () => {
  const [pets, cats, cols, prods] = await Promise.all([
    PetType.find({ isActive: true }).select('name').lean(),
    Category.find({ isActive: true }).select('name').lean(),
    Collection.find({ isActive: true }).select('name').lean(),
    Product.find({ isActive: { $ne: false }, category: { $type: 'objectId' } }).select('title tags').limit(3000).lean()
  ]);
  const freq = new Map();
  const add = (w, n = 1) => freq.set(w, (freq.get(w) || 0) + n);
  for (const x of [...pets, ...cats, ...cols]) words(x.name).forEach((w) => add(w, 3));
  for (const p of prods) { words(p.title).forEach((w) => add(w)); (p.tags || []).forEach((t) => words(t).forEach((w) => add(w))); }
  return freq;
});

/**
 * "colar" -> "collar". Returns the corrected whole query, or null when every word is already known
 * (or no close word exists). Only words that are not in the shop's vocabulary are corrected.
 */
export const didYouMean = async (q) => {
  const tokens = String(q ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!tokens.length) return null;
  const vocab = await vocabulary();
  let changed = false;
  const out = tokens.map((t) => {
    if (t.length < 4 || vocab.has(t)) return t;
    const max = t.length <= 5 ? 1 : 2;
    let best = null;
    for (const [w, n] of vocab) {
      const dist = distance(t, w, max);
      if (dist <= max && (!best || dist < best.dist || (dist === best.dist && n > best.n))) best = { w, dist, n };
    }
    if (best) { changed = true; return best.w; }
    return t;
  });
  return changed ? out.join(' ') : null;
};
