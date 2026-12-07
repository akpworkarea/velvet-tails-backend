/**
 * Tiny in-memory TTL cache for hot public read endpoints (menu, product lists).
 * Per-process: with several server instances each has its own copy, which is fine
 * for a short TTL. Admin writes call clearCache() so the instance that handled the
 * write is instantly fresh; other instances catch up within the TTL.
 */
const store = new Map();
const MAX_KEYS = 300;

export const memo = async (key, ttlMs, producer) => {
  const hit = store.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;

  const value = await producer();
  if (store.size >= MAX_KEYS) store.delete(store.keys().next().value);
  store.set(key, { value, expires: Date.now() + ttlMs });
  return value;
};

export const clearCache = (prefix = '') => {
  for (const k of store.keys()) {
    if (k.startsWith(prefix)) store.delete(k);
  }
};
