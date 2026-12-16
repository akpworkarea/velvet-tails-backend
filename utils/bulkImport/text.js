import slugify from 'slugify';

/**
 * Helpers shared by the bulk-import parser, validator and runner.
 * Names are compared through their slug, exactly like the catalog models do,
 * so "Dog", "DOG" and " dog " are all the same animal.
 */

export const slugKey = (s) => slugify(String(s ?? ''), { lower: true, strict: true });

export const levenshtein = (a, b) => {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
};

const squash = (k) => k.replace(/-/g, '');

/**
 * Closest existing names for something the admin typed ("kang" -> Kangaroo, "Ca" -> Cat, "Dogg" -> Dog).
 * `candidates` is a list of display names. Returns up to `limit` names, best first.
 */
export const suggest = (input, candidates, limit = 3) => {
  const key = squash(slugKey(input));
  if (!key) return [];
  const scored = [];
  for (const name of candidates) {
    const ck = squash(slugKey(name));
    if (!ck || ck === key) continue;
    const dist = levenshtein(key, ck);
    let score = null;
    if (key.length >= 2 && ck.startsWith(key)) score = 1 + (ck.length - key.length) / 100;          // kang -> kangaroo
    else if (ck.length >= 3 && key.startsWith(ck) && key.length - ck.length <= 3) score = 2 + (key.length - ck.length) / 100; // kangaroos -> kangaroo
    else if (key.length >= 3 && ck.includes(key)) score = 3;                                          // contains
    else if (dist <= (Math.max(key.length, ck.length) <= 4 ? 1 : 2)) score = 4 + dist;                // typo
    if (score !== null) scored.push({ name, score });
  }
  scored.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
  return [...new Set(scored.map((s) => s.name))].slice(0, limit);
};

/**
 * For a NEW name the admin wants to create: which existing/other names does it look suspiciously like?
 * (Same rules as suggest, but stricter so that normal new names do not trigger warnings.)
 */
export const similarTo = (input, candidates, limit = 3) => {
  const key = squash(slugKey(input));
  if (key.length < 2) return [];
  const out = [];
  for (const name of candidates) {
    const ck = squash(slugKey(name));
    if (!ck || ck === key) continue;
    const shorter = key.length <= ck.length ? key : ck;
    const longer = key.length <= ck.length ? ck : key;
    const prefixRelated = shorter.length >= 2 && longer.startsWith(shorter);   // Ca -> Cat, Kang -> Kangaroo
    const oneOff = Math.min(key.length, ck.length) >= 3 && levenshtein(key, ck) <= 1;
    if (prefixRelated || oneOff) out.push(name);
  }
  return [...new Set(out)].slice(0, limit);
};

/* ---------- cell parsing ---------- */

export const parseBool = (raw) => {
  const v = String(raw ?? '').trim().toLowerCase();
  if (!v) return { blank: true };
  if (['true', 'yes', 'y', '1'].includes(v)) return { value: true };
  if (['false', 'no', 'n', '0'].includes(v)) return { value: false };
  return { error: 'Use TRUE or FALSE' };
};

export const parseWhole = (raw, { min = 0, max = 1e9 } = {}) => {
  const v = String(raw ?? '').trim();
  if (!v) return { blank: true };
  if (!/^-?\d+$/.test(v)) return { error: `"${v}" is not a whole number. Type digits only, like 15` };
  const n = Number(v);
  if (n < min || n > max) return { error: `Must be between ${min} and ${max}` };
  return { value: n };
};

/** Rupees as typed in the sheet -> integer paise. Digits and an optional decimal point only. */
export const parseMoney = (raw, { max = 10000000 } = {}) => {
  const v = String(raw ?? '').trim();
  if (!v) return { blank: true };
  if (!/^\d+(\.\d{1,2})?$/.test(v)) {
    return { error: `"${v}" is not a valid amount. Type digits only (up to 2 decimals), without ₹, commas or letters, like 899 or 899.50` };
  }
  const n = Number(v);
  if (n > max) return { error: `Amount is too large (maximum ${max})` };
  return { value: Math.round(n * 100) };
};

export const parseDecimal = (raw, { min = 0, max = 100000 } = {}) => {
  const v = String(raw ?? '').trim();
  if (!v) return { blank: true };
  if (!/^\d+(\.\d+)?$/.test(v)) return { error: `"${v}" is not a number. Type digits only, like 12.5` };
  const n = Number(v);
  if (n < min || n > max) return { error: `Must be between ${min} and ${max}` };
  return { value: n };
};

/** "a|b|c" -> ['a','b','c'] (trimmed, de-duplicated case-insensitively, blanks removed) */
export const splitList = (raw) => {
  const seen = new Set();
  const out = [];
  for (const part of String(raw ?? '').split('|')) {
    const t = part.trim();
    if (!t) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
};

export const isUrl = (s) => /^https?:\/\//i.test(String(s ?? '').trim());

export const ALLOWED_IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp'];
export const extOf = (name) => {
  const m = /\.([a-z0-9]+)$/i.exec(String(name ?? '').trim());
  return m ? m[1].toLowerCase() : '';
};
export const baseName = (p) => String(p ?? '').replace(/\\/g, '/').split('/').pop().trim();

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
