import Product from '../models/Product.js';
import { buildConditions, matchFor } from './productQuery.js';

/** The base filter a collection contributes to the shared product query. */
export const collectionScope = async (collection) =>
  collection.type === 'manual'
    ? { baseConds: {}, manualIds: (collection.productIds || []).map((id) => id) }
    : { baseConds: await buildConditions({ ...(collection.rules || {}) }), manualIds: null };

export const collectionProductCount = async (collection) => {
  const { baseConds, manualIds } = await collectionScope(collection);
  const conds = { ...Object.fromEntries(Object.entries(baseConds).map(([k, v]) => [`base:${k}`, v])) };
  if (manualIds) conds['base:manual'] = { _id: { $in: manualIds } };
  return Product.countDocuments(matchFor(conds));
};
