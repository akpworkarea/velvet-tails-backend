import express from 'express';
import Product from '../models/Product.js';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import { memo } from '../utils/cache.js';

const router = express.Router();

const img = (i) => (i?.url ? { url: i.url } : null);
const publicPet = (p) => ({ id: p._id, name: p.name, slug: p.slug, description: p.description, image: img(p.image) });
const publicCat = (c) => ({ id: c._id, name: c.name, slug: c.slug, description: c.description, image: img(c.image), group: c.group || null });

// product counts by field for one animal (only visible products)
const countsBy = async (field, petType) => {
  const rows = await Product.aggregate([
    { $match: { petType, isActive: { $ne: false } } },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } }
  ]);
  return new Map(rows.filter((r) => r._id).map((r) => [String(r._id), r.count]));
};

/**
 * GET /api/catalog/menu
 * The whole tree in one call: powers the header mega menu (and footer links).
 * { petTypes: [{ name, slug, image, categories: [{ name, slug, image, children: [{ name, slug }] }] }] }
 */
router.get('/menu', async (req, res) => {
  try {
    const body = await memo('catalog:menu', 60_000, async () => {
      const [pets, cats] = await Promise.all([
        PetType.find({ isActive: true }).sort({ sortOrder: 1, name: 1 }).lean(),
        Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 }).lean()
      ]);

      const childrenOf = new Map();
      for (const c of cats.filter((c) => c.parent)) {
        const k = String(c.parent);
        if (!childrenOf.has(k)) childrenOf.set(k, []);
        childrenOf.get(k).push(c);
      }

      return {
        petTypes: pets.map((p) => ({
          ...publicPet(p),
          categories: cats
            .filter((c) => !c.parent && String(c.petType) === String(p._id))
            .map((c) => ({
              ...publicCat(c),
              children: (childrenOf.get(String(c._id)) || []).map(publicCat)
            }))
        }))
      };
    });
    res.json(body);
  } catch (err) {
    console.error('Catalog menu error:', err);
    res.status(500).json({ error: 'Failed to load menu' });
  }
});

// GET /api/catalog/pets  -> [{ name, slug, image, productCount }]
router.get('/pets', async (req, res) => {
  try {
    const pets = await PetType.find({ isActive: true }).sort({ sortOrder: 1, name: 1 }).lean();
    const counts = await Promise.all(pets.map((p) => Product.countDocuments({ petType: p._id, isActive: { $ne: false } })));
    res.json({ pets: pets.map((p, i) => ({ ...publicPet(p), productCount: counts[i] })) });
  } catch (err) {
    console.error('Catalog pets error:', err);
    res.status(500).json({ error: 'Failed to load animals' });
  }
});

/**
 * GET /api/catalog/pets/:petSlug
 * Landing page data for /dogs, /cats: the animal + its top-level categories (with product counts)
 * -> the "Shop Dogs by Category" tile grid.
 */
router.get('/pets/:petSlug', async (req, res) => {
  try {
    const pet = await PetType.findOne({ slug: req.params.petSlug.toLowerCase(), isActive: true }).lean();
    if (!pet) return res.status(404).json({ error: 'Animal not found' });

    const [cats, catCounts] = await Promise.all([
      Category.find({ petType: pet._id, isActive: true, parent: null }).sort({ sortOrder: 1, name: 1 }).lean(),
      countsBy('category', pet._id)
    ]);

    res.json({
      pet: publicPet(pet),
      productCount: [...catCounts.values()].reduce((a, b) => a + b, 0),
      categories: cats.map((c) => ({ ...publicCat(c), productCount: catCounts.get(String(c._id)) || 0 }))
    });
  } catch (err) {
    console.error('Catalog pet error:', err);
    res.status(500).json({ error: 'Failed to load animal' });
  }
});

/**
 * GET /api/catalog/pets/:petSlug/categories/:categorySlug
 * Category (or subcategory) page data: header, breadcrumb, child tiles with counts.
 * Then fetch products with GET /api/products?pet=<petSlug>&category=<slug>  (or &subcategory=<slug>).
 */
router.get('/pets/:petSlug/categories/:categorySlug', async (req, res) => {
  try {
    const pet = await PetType.findOne({ slug: req.params.petSlug.toLowerCase(), isActive: true }).lean();
    if (!pet) return res.status(404).json({ error: 'Animal not found' });

    const cat = await Category.findOne({ petType: pet._id, slug: req.params.categorySlug.toLowerCase(), isActive: true }).lean();
    if (!cat) return res.status(404).json({ error: 'Category not found' });

    const parent = cat.parent ? await Category.findById(cat.parent).lean() : null;
    const isSub = !!parent;

    const [children, subCounts, ownCount] = await Promise.all([
      isSub ? [] : Category.find({ parent: cat._id, isActive: true }).sort({ sortOrder: 1, name: 1 }).lean(),
      isSub ? new Map() : countsBy('subcategory', pet._id),
      Product.countDocuments({ [isSub ? 'subcategory' : 'category']: cat._id, isActive: { $ne: false } })
    ]);

    const breadcrumb = [
      { type: 'pet', label: pet.name, pet: pet.slug },
      ...(parent ? [{ type: 'category', label: parent.name, pet: pet.slug, category: parent.slug }] : []),
      { type: isSub ? 'subcategory' : 'category', label: cat.name, pet: pet.slug, category: cat.slug }
    ];

    res.json({
      pet: publicPet(pet),
      category: { ...publicCat(cat), isSubcategory: isSub, productCount: ownCount, parent: parent ? publicCat(parent) : null },
      children: children.map((c) => ({ ...publicCat(c), productCount: subCounts.get(String(c._id)) || 0 })),
      breadcrumb
    });
  } catch (err) {
    console.error('Catalog category error:', err);
    res.status(500).json({ error: 'Failed to load category' });
  }
});

export default router;
