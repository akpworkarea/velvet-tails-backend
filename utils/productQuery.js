import Product from '../models/Product.js';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import { NEW_ARRIVAL_DAYS } from '../models/Product.js';
import { formatProduct } from './productFormat.js';

/* ------------------------------------------------------------------ helpers */
export const toList = (v) =>
  (v == null ? [] : Array.isArray(v) ? v : String(v).split(','))
    .map((s) => String(s).trim())
    .filter(Boolean);

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactCI = (list) => list.map((v) => new RegExp(`^${esc(v)}$`, 'i'));
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(v);
export const NO_MATCH = { _id: { $in: [] } };
// Products not yet migrated to the animal/category structure (category still free text) are skipped
// instead of breaking populate: they reappear as soon as the migration assigns them.
export const MIGRATED = { category: { $type: 'objectId' } };

export const SORTS = {
  featured: { isFeatured: -1, soldCount: -1, createdAt: -1, _id: -1 },
  newest: { createdAt: -1, _id: -1 },
  price_asc: { price: 1, _id: 1 },
  price_desc: { price: -1, _id: -1 },
  bestselling: { soldCount: -1, _id: -1 },
  rating: { rating: -1, reviewCount: -1, _id: -1 }
};

export const POP = [
  { path: 'petType', select: 'name slug' },
  { path: 'category', select: 'name slug' },
  { path: 'subcategory', select: 'name slug' }
];

/**
 * Turns the query string into named Mongo conditions. Keeping them named lets the facet
 * counters leave out the filter they are counting (so ticking "Collars" doesn't make every
 * other category show 0).
 */
export const buildConditions = async (query) => {
  const conds = {};
  const {
    pet, category, subcategory, group, lifeStage, material, size, color,
    tag, badge, availability, minPrice, maxPrice, featured, q
  } = query;

  // --- taxonomy (slugs or ids) ---
  const petSlugs = toList(pet).map((s) => s.toLowerCase());
  let petIds = [];
  if (petSlugs.length) {
    petIds = (await PetType.find({ slug: { $in: petSlugs } }).select('_id').lean()).map((p) => p._id);
    conds.pet = petIds.length ? { petType: { $in: petIds } } : NO_MATCH;
  }

  const catKeys = toList(category);
  const groupKeys = toList(group).map((s) => s.toLowerCase());
  if (catKeys.length || groupKeys.length) {
    const or = [];
    const slugs = catKeys.filter((k) => !isId(k)).map((s) => s.toLowerCase());
    const ids = catKeys.filter(isId);
    if (slugs.length) or.push({ slug: { $in: slugs } });
    if (ids.length) or.push({ _id: { $in: ids } });
    if (groupKeys.length) or.push({ group: { $in: groupKeys } });
    const filter = { parent: null, $or: or };
    if (petIds.length) filter.petType = { $in: petIds };
    const found = await Category.find(filter).select('_id').lean();
    conds.category = found.length ? { category: { $in: found.map((c) => c._id) } } : NO_MATCH;
  }

  const subKeys = toList(subcategory);
  if (subKeys.length) {
    const or = [];
    const slugs = subKeys.filter((k) => !isId(k)).map((s) => s.toLowerCase());
    const ids = subKeys.filter(isId);
    if (slugs.length) or.push({ slug: { $in: slugs } });
    if (ids.length) or.push({ _id: { $in: ids } });
    const filter = { parent: { $ne: null }, $or: or };
    if (petIds.length) filter.petType = { $in: petIds };
    const found = await Category.find(filter).select('_id').lean();
    conds.subcategory = found.length ? { subcategory: { $in: found.map((c) => c._id) } } : NO_MATCH;
  }

  // --- attribute filters (multi-value, case-insensitive exact) ---
  if (toList(lifeStage).length) conds.lifeStage = { lifeStage: { $in: toList(lifeStage).map((s) => s.toLowerCase()) } };
  if (toList(material).length) conds.material = { material: { $in: exactCI(toList(material)) } };
  // size/colour: variant-derived arrays (sizes/colors), or the single legacy field on simple products
  if (toList(size).length) { const r = exactCI(toList(size)); conds.size = { $or: [{ sizes: { $in: r } }, { size: { $in: r } }] }; }
  if (toList(color).length) { const r = exactCI(toList(color)); conds.color = { $or: [{ colors: { $in: r } }, { color: { $in: r } }] }; }
  if (toList(tag).length) conds.tag = { tags: { $in: exactCI(toList(tag)) } };

  // --- price range (paise) ---
  const min = parseInt(minPrice);
  const max = parseInt(maxPrice);
  if (!Number.isNaN(min) || !Number.isNaN(max)) {
    const price = {};
    if (!Number.isNaN(min)) price.$gte = min;
    if (!Number.isNaN(max)) price.$lte = max;
    conds.price = { price };
  }

  // --- badges (OR between the chosen ones) ---
  const badges = toList(badge).map((s) => s.toLowerCase());
  if (badges.length) {
    const or = [];
    if (badges.includes('bestseller')) or.push({ isBestseller: true });
    if (badges.includes('new')) or.push({ createdAt: { $gte: new Date(Date.now() - NEW_ARRIVAL_DAYS * 86400000) } });
    if (badges.includes('sale')) or.push({ $expr: { $gt: ['$originalPrice', '$price'] } });
    if (badges.includes('featured')) or.push({ isFeatured: true });
    conds.badge = or.length ? { $or: or } : NO_MATCH;
  }

  // --- availability ---
  // 'waitlist' = the "Atelier Waitlist" filter: sold-out items people can ask to be notified about
  const avail = toList(availability).map((s) => s.toLowerCase());
  const wantIn = avail.includes('in_stock');
  const wantOut = avail.includes('out_of_stock') || avail.includes('waitlist');
  if (wantIn && !wantOut) conds.availability = { inventory: { $gt: 0 } };
  else if (wantOut && !wantIn) conds.availability = { inventory: { $lte: 0 } };

  if (featured === 'true' || featured === '1') conds.featured = { isFeatured: true };
  if (q && String(q).trim()) conds.q = { $text: { $search: String(q).trim().slice(0, 100) } };

  return conds;
};

export const matchFor = (conds, exclude = []) => ({
  $and: [
    { isActive: { $ne: false } },
    MIGRATED,
    ...Object.entries(conds).filter(([k]) => !exclude.includes(k)).map(([, v]) => v)
  ]
});

/* ------------------------------------------------------------------- facets */
export const FACET_NAMES = ['petType', 'category', 'subcategory', 'lifeStage', 'material', 'size', 'color', 'availability', 'badges', 'price'];

const countBy = async (conds, field, exclude) => {
  const rows = await Product.aggregate([
    { $match: matchFor(conds, exclude) },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } }
  ]);
  return rows.filter((r) => r._id !== null && r._id !== '' && r._id !== undefined);
};

export const buildFacets = async (conds, wanted) => {
  const out = {};
  const tasks = [];
  const want = (n) => wanted.includes('all') || wanted.includes(n);

  // taxonomy facets resolve ids -> {name, slug}
  const taxo = [
    ['petType', PetType, ['pet']],
    ['category', Category, ['category']],
    ['subcategory', Category, ['subcategory']]
  ];
  for (const [name, Model, exclude] of taxo) {
    if (!want(name)) continue;
    tasks.push((async () => {
      const rows = await countBy(conds, name, exclude);
      const docs = await Model.find({ _id: { $in: rows.map((r) => r._id) } })
        .select('name slug sortOrder petType parent').lean();
      const byId = new Map(docs.map((d) => [String(d._id), d]));
      out[name] = rows
        .map((r) => {
          const d = byId.get(String(r._id));
          return d && { id: d._id, name: d.name, slug: d.slug, count: r.count, sortOrder: d.sortOrder ?? 0 };
        })
        .filter(Boolean)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
        .map(({ sortOrder, ...rest }) => rest);
    })());
  }

  for (const [plural, singular] of [['sizes', 'size'], ['colors', 'color']]) {
    if (!want(singular)) continue;
    tasks.push((async () => {
      const rows = await Product.aggregate([
        { $match: matchFor(conds, [singular]) },
        {
          $project: {
            vals: {
              $cond: [
                { $gt: [{ $size: { $ifNull: [`$${plural}`, []] } }, 0] },
                `$${plural}`,
                { $cond: [{ $ifNull: [`$${singular}`, false] }, [`$${singular}`], []] }
              ]
            }
          }
        },
        { $unwind: '$vals' },
        { $group: { _id: '$vals', count: { $sum: 1 } } }
      ]);
      out[singular] = rows.filter((r) => r._id).map((r) => ({ value: r._id, count: r.count })).sort((a, b) => b.count - a.count);
    })());
  }

  for (const field of ['lifeStage', 'material']) {
    if (!want(field)) continue;
    tasks.push((async () => {
      const rows = await countBy(conds, field, [field]);
      out[field] = rows.map((r) => ({ value: r._id, count: r.count })).sort((a, b) => b.count - a.count);
    })());
  }

  if (want('availability')) {
    tasks.push((async () => {
      const [row] = await Product.aggregate([
        { $match: matchFor(conds, ['availability']) },
        { $group: { _id: null, inStock: { $sum: { $cond: [{ $gt: ['$inventory', 0] }, 1, 0] } }, outOfStock: { $sum: { $cond: [{ $gt: ['$inventory', 0] }, 0, 1] } } } }
      ]);
      out.availability = { in_stock: row?.inStock || 0, out_of_stock: row?.outOfStock || 0, waitlist: row?.outOfStock || 0 };
    })());
  }

  if (want('badges')) {
    tasks.push((async () => {
      const since = new Date(Date.now() - NEW_ARRIVAL_DAYS * 86400000);
      const [row] = await Product.aggregate([
        { $match: matchFor(conds, ['badge']) },
        {
          $group: {
            _id: null,
            bestseller: { $sum: { $cond: ['$isBestseller', 1, 0] } },
            new: { $sum: { $cond: [{ $gte: ['$createdAt', since] }, 1, 0] } },
            sale: { $sum: { $cond: [{ $gt: ['$originalPrice', '$price'] }, 1, 0] } }
          }
        }
      ]);
      out.badges = { bestseller: row?.bestseller || 0, new: row?.new || 0, sale: row?.sale || 0 };
    })());
  }

  if (want('price')) {
    tasks.push((async () => {
      const [row] = await Product.aggregate([
        { $match: matchFor(conds, ['price']) },
        { $group: { _id: null, min: { $min: '$price' }, max: { $max: '$price' } } }
      ]);
      out.price = { min: row?.min ?? 0, max: row?.max ?? 0 }; // paise
    })());
  }

  await Promise.all(tasks);
  return out;
};

/**
 * The one product-listing engine (filters, sort, paging, facets) behind /api/products and /api/collections/:slug.
 *
 *   query     – the request's query string (pet, category, sort, page, facets, q, …)
 *   baseConds – extra named conditions that ALWAYS apply (a collection's rules). They are never excluded from facet counts.
 *   manualIds – an ordered list of product ids (manual collection). sort=manual keeps that order.
 *   defaultSort – used when the request has no (valid) sort
 */
export const runProductQuery = async (query, { baseConds = {}, manualIds = null, defaultSort = 'featured' } = {}) => {
  const limit = Math.min(Math.max(parseInt(query.limit) || 20, 1), 100);
  const page = Math.max(parseInt(query.page) || 1, 1);

  const userConds = await buildConditions(query);
  const conds = { ...userConds };
  for (const [k, v] of Object.entries(baseConds)) conds[`base:${k}`] = v;
  if (manualIds) conds['base:manual'] = { _id: { $in: manualIds } };
  const match = matchFor(conds);

  let sortKey = String(query.sort || '') || defaultSort;
  if (sortKey === 'manual' && !manualIds) sortKey = 'featured';
  const hasText = !!userConds.q;
  const relevance = hasText && (!query.sort || query.sort === 'relevance');

  const wanted = toList(query.facets).filter((f) => f === 'all' || FACET_NAMES.includes(f));
  const skip = (page - 1) * limit;

  const fetchPage = async () => {
    if (sortKey === 'manual' && !relevance) {
      const rows = await Product.aggregate([
        { $match: match },
        { $addFields: { _pos: { $indexOfArray: [manualIds, '$_id'] } } },
        { $sort: { _pos: 1 } },
        { $skip: skip },
        { $limit: limit }
      ]);
      return Product.populate(rows, POP);
    }
    let finder = Product.find(match);
    finder = relevance
      ? finder.select({ score: { $meta: 'textScore' } }).sort({ score: { $meta: 'textScore' } })
      : finder.sort(SORTS[sortKey] || SORTS.featured);
    return finder.skip(skip).limit(limit).populate(POP).lean();
  };

  const [docs, total, facets] = await Promise.all([
    fetchPage(),
    Product.countDocuments(match),
    wanted.length ? buildFacets(conds, wanted) : null
  ]);

  const totalPages = Math.max(Math.ceil(total / limit), 1);
  const body = {
    items: docs.map(({ score, _pos, ...p }) => formatProduct(p)),
    total, page, limit, totalPages, hasMore: page < totalPages
  };
  if (facets) body.facets = facets;
  return body;
};
