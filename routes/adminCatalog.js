import express from 'express';
import mongoose from 'mongoose';
import slugify from 'slugify';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import cloudinary from '../config/cloudinary.js';
import { uploadCatalog } from '../middleware/upload.js';
import { clearCache } from '../utils/cache.js';

/**
 * Admin catalog management: Animals (PetType) and Categories/Subcategories.
 * Mounted at /api/admin/catalog behind authenticate + requireAdmin (see server.js).
 */
const router = express.Router();

const isId = (v) => mongoose.Types.ObjectId.isValid(v) && String(v).length === 24;
const bool = (v, d) => (v === undefined ? d : v === true || v === 'true' || v === '1' || v === 1);
const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const toSlug = (s) => slugify(String(s), { lower: true, strict: true });

const destroyImage = async (img) => {
  if (!img?.publicId) return;
  try { await cloudinary.uploader.destroy(img.publicId); }
  catch (e) { console.error(`Cloudinary cleanup failed for ${img.publicId}:`, e.message); }
};

const fail = (res, err, fallback) => {
  if (err.code === 11000) return res.status(409).json({ error: 'That name/slug already exists here. Choose a different one.' });
  if (err.name === 'ValidationError') {
    return res.status(400).json({ error: `Validation failed: ${Object.values(err.errors).map((e) => e.message).join(', ')}` });
  }
  if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid ID format' });
  console.error(fallback, err);
  return res.status(500).json({ error: fallback });
};

const afterChange = () => clearCache('catalog:') || clearCache('products:');

/* ============================== ANIMALS (PetType) ============================== */

// GET /pet-types  (includes inactive; with category + product counts)
router.get('/pet-types', async (req, res) => {
  try {
    const pets = await PetType.find().sort({ sortOrder: 1, name: 1 }).lean();
    const [catCounts, prodCounts] = await Promise.all([
      Category.aggregate([{ $group: { _id: '$petType', n: { $sum: 1 } } }]),
      Product.aggregate([{ $group: { _id: '$petType', n: { $sum: 1 } } }])
    ]);
    const cc = new Map(catCounts.map((r) => [String(r._id), r.n]));
    const pc = new Map(prodCounts.map((r) => [String(r._id), r.n]));
    res.json({
      petTypes: pets.map((p) => ({ ...p, categoryCount: cc.get(String(p._id)) || 0, productCount: pc.get(String(p._id)) || 0 }))
    });
  } catch (err) { fail(res, err, 'Failed to fetch animals'); }
});

router.post('/pet-types', uploadCatalog.single('image'), async (req, res) => {
  try {
    const { name, description, sortOrder, isActive, slug } = req.body;
    if (!name || name.trim().length < 2) return res.status(400).json({ error: 'Name must be at least 2 characters' });

    const doc = await PetType.create({
      name: name.trim(),
      slug: slug ? toSlug(slug) : undefined,
      description: description?.trim() || '',
      sortOrder: num(sortOrder, 0),
      isActive: bool(isActive, true),
      image: req.file ? { url: req.file.path, publicId: req.file.filename } : undefined
    });
    afterChange();
    res.status(201).json({ petType: doc });
  } catch (err) {
    if (req.file) await destroyImage({ publicId: req.file.filename });
    fail(res, err, 'Failed to create animal');
  }
});

router.put('/pet-types/:id', uploadCatalog.single('image'), async (req, res) => {
  let saved = false;
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    const pet = await PetType.findById(req.params.id);
    if (!pet) {
      if (req.file) await destroyImage({ publicId: req.file.filename });
      return res.status(404).json({ error: 'Animal not found' });
    }

    const { name, description, sortOrder, isActive, slug, removeImage } = req.body;
    const nameChanged = name !== undefined && name.trim() !== pet.name;
    if (name !== undefined) pet.name = name.trim();
    if (slug !== undefined && slug) pet.slug = toSlug(slug);
    if (description !== undefined) pet.description = description.trim();
    if (sortOrder !== undefined) pet.sortOrder = num(sortOrder, pet.sortOrder);
    if (isActive !== undefined) pet.isActive = bool(isActive, pet.isActive);

    // copy the values: pet.image is a live reference that changes when reassigned
    const oldImage = pet.image ? { url: pet.image.url, publicId: pet.image.publicId } : null;
    if (req.file) pet.image = { url: req.file.path, publicId: req.file.filename };
    else if (bool(removeImage, false)) pet.image = undefined;

    await pet.save();
    saved = true;
    if (req.file || bool(removeImage, false)) await destroyImage(oldImage);
    if (nameChanged) await Product.rebuildSearchText({ petType: pet._id });
    afterChange();
    res.json({ petType: pet });
  } catch (err) {
    if (req.file && !saved) await destroyImage({ publicId: req.file.filename });
    fail(res, err, 'Failed to update animal');
  }
});

router.delete('/pet-types/:id', async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    const pet = await PetType.findById(req.params.id);
    if (!pet) return res.status(404).json({ error: 'Animal not found' });

    const [cats, prods] = await Promise.all([
      Category.countDocuments({ petType: pet._id }),
      Product.countDocuments({ petType: pet._id })
    ]);
    if (cats || prods) {
      return res.status(409).json({
        error: `Cannot delete "${pet.name}": it still has ${cats} categories and ${prods} products. Deactivate it instead, or move/delete them first.`
      });
    }
    await pet.deleteOne();
    await destroyImage(pet.image);
    afterChange();
    res.json({ ok: true, message: 'Animal deleted' });
  } catch (err) { fail(res, err, 'Failed to delete animal'); }
});

// POST /pet-types/reorder   { items: [{ id, sortOrder }] }
router.post('/pet-types/reorder', async (req, res) => {
  try {
    const items = req.body.items;
    if (!Array.isArray(items) || !items.every((i) => isId(i.id) && Number.isFinite(Number(i.sortOrder)))) {
      return res.status(400).json({ error: 'items must be [{ id, sortOrder }]' });
    }
    await PetType.bulkWrite(items.map((i) => ({ updateOne: { filter: { _id: i.id }, update: { $set: { sortOrder: Number(i.sortOrder) } } } })));
    afterChange();
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'Failed to reorder'); }
});

/* ========================= CATEGORIES / SUBCATEGORIES ========================= */

// GET /categories?petType=<id>&parent=<id|root>   (includes inactive; with counts)
router.get('/categories', async (req, res) => {
  try {
    const filter = {};
    if (req.query.petType) {
      if (!isId(req.query.petType)) return res.status(400).json({ error: 'Invalid petType id' });
      filter.petType = req.query.petType;
    }
    if (req.query.parent === 'root') filter.parent = null;
    else if (req.query.parent) {
      if (!isId(req.query.parent)) return res.status(400).json({ error: 'Invalid parent id' });
      filter.parent = req.query.parent;
    }

    const cats = await Category.find(filter).populate('petType', 'name slug').sort({ sortOrder: 1, name: 1 }).lean();
    const [byCat, bySub] = await Promise.all([
      Product.aggregate([{ $group: { _id: '$category', n: { $sum: 1 } } }]),
      Product.aggregate([{ $match: { subcategory: { $ne: null } } }, { $group: { _id: '$subcategory', n: { $sum: 1 } } }])
    ]);
    const counts = new Map([...byCat, ...bySub].map((r) => [String(r._id), r.n]));
    res.json({ categories: cats.map((c) => ({ ...c, productCount: counts.get(String(c._id)) || 0 })) });
  } catch (err) { fail(res, err, 'Failed to fetch categories'); }
});

router.post('/categories', uploadCatalog.single('image'), async (req, res) => {
  try {
    const { name, petType, parent, description, sortOrder, isActive, group, slug } = req.body;
    if (!name || name.trim().length < 2) return res.status(400).json({ error: 'Name must be at least 2 characters' });
    if (!isId(petType)) return res.status(400).json({ error: 'petType (animal id) is required' });

    const pet = await PetType.findById(petType).lean();
    if (!pet) return res.status(404).json({ error: 'Animal not found' });

    let parentId = null;
    if (parent) {
      if (!isId(parent)) return res.status(400).json({ error: 'Invalid parent id' });
      const p = await Category.findById(parent).lean();
      if (!p) return res.status(404).json({ error: 'Parent category not found' });
      if (p.parent) return res.status(400).json({ error: 'Categories can only be nested 2 levels deep (category → subcategory)' });
      if (String(p.petType) !== String(pet._id)) return res.status(400).json({ error: 'Parent category belongs to a different animal' });
      parentId = p._id;
    }

    const doc = await Category.create({
      name: name.trim(),
      slug: slug ? toSlug(slug) : undefined,
      petType: pet._id,
      parent: parentId,
      description: description?.trim() || '',
      sortOrder: num(sortOrder, 0),
      isActive: bool(isActive, true),
      group: group?.trim().toLowerCase() || '',
      image: req.file ? { url: req.file.path, publicId: req.file.filename } : undefined
    });
    afterChange();
    res.status(201).json({ category: doc });
  } catch (err) {
    if (req.file) await destroyImage({ publicId: req.file.filename });
    fail(res, err, 'Failed to create category');
  }
});

router.put('/categories/:id', uploadCatalog.single('image'), async (req, res) => {
  let saved = false;
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    const cat = await Category.findById(req.params.id);
    if (!cat) {
      if (req.file) await destroyImage({ publicId: req.file.filename });
      return res.status(404).json({ error: 'Category not found' });
    }

    const { name, description, sortOrder, isActive, group, slug, removeImage, petType, parent } = req.body;

    // Moving a category to another animal / parent would orphan its products' taxonomy
    const movesPet = petType !== undefined && String(petType) !== String(cat.petType);
    const movesParent = parent !== undefined && String(parent || '') !== String(cat.parent || '');
    if (movesPet || movesParent) {
      const used = await Product.countDocuments({ $or: [{ category: cat._id }, { subcategory: cat._id }] });
      if (used) return res.status(409).json({ error: `Cannot move "${cat.name}": ${used} products use it. Re-assign them first.` });
      if (movesPet) {
        if (!isId(petType) || !(await PetType.exists({ _id: petType }))) return res.status(400).json({ error: 'Animal not found' });
        if (await Category.exists({ parent: cat._id })) return res.status(409).json({ error: 'Move or delete its subcategories first' });
        cat.petType = petType;
      }
      if (movesParent || movesPet) {
        const newParent = parent === undefined ? cat.parent : (parent || null);
        if (newParent) {
          const p = await Category.findById(newParent).lean();
          if (!p || p.parent) return res.status(400).json({ error: 'Parent must be an existing top-level category' });
          if (String(p.petType) !== String(cat.petType)) return res.status(400).json({ error: 'Parent belongs to a different animal' });
          if (String(p._id) === String(cat._id)) return res.status(400).json({ error: 'A category cannot be its own parent' });
          if (await Category.exists({ parent: cat._id })) return res.status(400).json({ error: 'A category with subcategories cannot become a subcategory' });
        }
        cat.parent = newParent;
      }
    }

    const nameChanged = name !== undefined && name.trim() !== cat.name;
    if (name !== undefined) cat.name = name.trim();
    if (slug !== undefined && slug) cat.slug = toSlug(slug);
    if (description !== undefined) cat.description = description.trim();
    if (sortOrder !== undefined) cat.sortOrder = num(sortOrder, cat.sortOrder);
    if (isActive !== undefined) cat.isActive = bool(isActive, cat.isActive);
    if (group !== undefined) cat.group = group.trim().toLowerCase();

    // copy the values: cat.image is a live reference that changes when reassigned
    const oldImage = cat.image ? { url: cat.image.url, publicId: cat.image.publicId } : null;
    if (req.file) cat.image = { url: req.file.path, publicId: req.file.filename };
    else if (bool(removeImage, false)) cat.image = undefined;

    await cat.save();
    saved = true;
    if (req.file || bool(removeImage, false)) await destroyImage(oldImage);
    if (nameChanged) await Product.rebuildSearchText({ $or: [{ category: cat._id }, { subcategory: cat._id }] });
    afterChange();
    res.json({ category: cat });
  } catch (err) {
    if (req.file && !saved) await destroyImage({ publicId: req.file.filename });
    fail(res, err, 'Failed to update category');
  }
});

router.delete('/categories/:id', async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    const cat = await Category.findById(req.params.id);
    if (!cat) return res.status(404).json({ error: 'Category not found' });

    const [children, prods] = await Promise.all([
      Category.countDocuments({ parent: cat._id }),
      Product.countDocuments({ $or: [{ category: cat._id }, { subcategory: cat._id }] })
    ]);
    if (children || prods) {
      return res.status(409).json({
        error: `Cannot delete "${cat.name}": it has ${children} subcategories and ${prods} products. Deactivate it instead, or move/delete them first.`
      });
    }
    await cat.deleteOne();
    await destroyImage(cat.image);
    afterChange();
    res.json({ ok: true, message: 'Category deleted' });
  } catch (err) { fail(res, err, 'Failed to delete category'); }
});

// POST /categories/reorder   { items: [{ id, sortOrder }] }
router.post('/categories/reorder', async (req, res) => {
  try {
    const items = req.body.items;
    if (!Array.isArray(items) || !items.every((i) => isId(i.id) && Number.isFinite(Number(i.sortOrder)))) {
      return res.status(400).json({ error: 'items must be [{ id, sortOrder }]' });
    }
    await Category.bulkWrite(items.map((i) => ({ updateOne: { filter: { _id: i.id }, update: { $set: { sortOrder: Number(i.sortOrder) } } } })));
    afterChange();
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'Failed to reorder'); }
});

export default router;


