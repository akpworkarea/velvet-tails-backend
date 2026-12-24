import express from 'express';
import mongoose from 'mongoose';
import Product from '../models/Product.js';
import Discount from '../models/Discount.js';
import TaxConfig from '../models/TaxConfig.js';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import cloudinary from '../config/cloudinary.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import { createShipmentFromOrder, createReturnPickup } from '../services/shiprocket.js';
import { sendShippingNotificationEmail, sendRefundApprovalEmail, sendRefundRejectionEmail } from '../services/emailService.js';
import { generateInvoicePDF, generateInvoiceNumber } from '../services/invoiceService.js';
import { voidOrderHolds } from '../utils/inventory.js';
import { resolveTaxonomy, TaxonomyError } from '../utils/taxonomy.js';
import { clearCache } from '../utils/cache.js';
import { parseContentFields } from '../utils/productContent.js';
import { OrderError } from '../utils/errors.js';
import Settings from '../models/Settings.js';
import Collection from '../models/Collection.js';
import { normalizeCode, typedCodeError } from '../utils/productCode.js';
import { formatProductDetail } from '../utils/productFormat.js';
import { getSettingsCached } from '../utils/settingsCache.js';
import { POP, MIGRATED } from '../utils/productQuery.js';


// Admin API expects price in RUPEES (decimal)

const router = express.Router();

// All admin routes require authentication + admin role
router.use(authenticate, requireAdmin);

// form-data helpers: tags/badges arrive as "a,b,c", JSON, or repeated fields; booleans as "true"/"false"
const parseTags = (value) => {
  if (!value) return [];
  if (Array.isArray(value)) return value.flatMap(parseTags);
  const t = String(value).trim();
  if (!t) return [];
  try {
    const parsed = JSON.parse(t);
    return Array.isArray(parsed) ? parsed.map(String).map(x => x.trim()).filter(Boolean) : [t];
  } catch {
    return t.split(',').map(x => x.trim()).filter(Boolean);
  }
};
const toBool = (v) => v === true || v === 'true' || v === '1' || v === 1;

/** Small product card used by the admin list and the product picker (active AND inactive). */
const summary = (p) => {
  const variants = (p.variants || []).filter((v) => v.isActive !== false);
  return {
    _id: p._id,
    productCode: p.productCode || '',
    title: p.title,
    isActive: p.isActive !== false,
    image: p.images?.[0]?.url || null,
    price: p.price,
    priceFrom: variants.some((v) => (v.price ?? p.price) < p.price) ? Math.min(...variants.map((v) => v.price ?? p.price)) : null,
    inventory: p.inventory,
    lowStock: p.inventory > 0 && p.inventory <= 5,
    variantCount: variants.length,
    isFeatured: !!p.isFeatured,
    isBestseller: !!p.isBestseller,
    petType: p.petType?.name ? { name: p.petType.name } : null,
    category: p.category?.name ? { name: p.category.name } : null,
    subcategory: p.subcategory?.name ? { name: p.subcategory.name } : null
  };
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * GET /api/admin/products?status=all|active|inactive&q=&page=&limit=
 * q matches part of the title or product code. ?ids=a,b,c returns exactly those products (for the picker).
 */
router.get('/products', async (req, res) => {
  try {
    if (req.query.ids !== undefined) {
      const ids = String(req.query.ids).split(',').filter((i) => /^[0-9a-fA-F]{24}$/.test(i)).slice(0, 200);
      const found = ids.length ? await Product.find({ _id: { $in: ids }, ...MIGRATED }).populate(POP).lean() : [];
      return res.json({ items: found.map(summary) });
    }

    const status = ['active', 'inactive'].includes(req.query.status) ? req.query.status : 'all';
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const q = String(req.query.q || '').trim().slice(0, 100);

    const search = { ...MIGRATED };
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      search.$or = [{ title: rx }, { productCode: rx }];
    }
    const byStatus = { all: {}, active: { isActive: { $ne: false } }, inactive: { isActive: false } };
    const filter = { ...search, ...byStatus[status] };

    const [docs, total, all, inactive] = await Promise.all([
      Product.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).populate(POP).lean(),
      Product.countDocuments(filter),
      Product.countDocuments(search),
      Product.countDocuments({ ...search, isActive: false })
    ]);
    res.json({
      items: docs.map(summary),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      counts: { all, active: all - inactive, inactive }
    });
  } catch (err) {
    console.error('Admin list products error:', err);
    res.status(500).json({ error: 'Failed to fetch products' });
  }
});

/** GET /api/admin/products/:id : everything the edit form needs, for active AND inactive products */
router.get('/products/:id', async (req, res) => {
  try {
    if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid product ID format' });
    const p = await Product.findOne({ _id: req.params.id, ...MIGRATED }).populate(POP).lean();
    if (!p) return res.status(404).json({ error: 'Product not found' });

    // keep the saved order; ids of products that no longer exist are dropped
    const wanted = (p.relatedProducts || []).map(String);
    const related = wanted.length ? await Product.find({ _id: { $in: wanted } }).populate(POP).lean() : [];
    const byId = new Map(related.map((r) => [String(r._id), r]));

    const settings = await getSettingsCached();
    res.json({
      product: {
        ...formatProductDetail(p, settings),
        relatedProducts: wanted.map((i) => byId.get(i)).filter(Boolean).map(summary)
      }
    });
  } catch (err) {
    console.error('Admin get product error:', err);
    res.status(500).json({ error: 'Failed to fetch product' });
  }
});

/**
 * Products CRUD for admin
 */
router.post('/products', upload.array('images', 5), async (req, res) => {
  try {
    const {
      title, description, price, petType, category, subcategory, tags, inventory = 0, size, color, dimensions,
      originalPrice, lifeStage, material, isFeatured, isBestseller, isActive, badges
    } = req.body;

    // Validate required fields
    if (!title || title.trim().length < 3) {
      return res.status(400).json({ error: 'Title must be at least 3 characters' });
    }
    if (!description || description.trim().length < 10) {
      return res.status(400).json({ error: 'Description must be at least 10 characters' });
    }
    if (price == null || price === '' || Number(price) < 0 || Number.isNaN(Number(price))) {
      return res.status(400).json({ error: 'Price is required and must be non-negative' });
    }
    // optional code typed by the admin; left blank, the model generates one
    const productCode = normalizeCode(req.body.productCode);
    if (productCode) {
      const codeError = typedCodeError(productCode)
        || ((await Product.exists({ productCode })) ? `Product code ${productCode} is already used` : null);
      if (codeError) {
        for (const f of req.files || []) await cloudinary.uploader.destroy(f.filename).catch(() => {});
        return res.status(/already used/.test(codeError) ? 409 : 400).json({ error: codeError });
      }
    }
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'At least one image is required' });
    }

    // Animal -> Category -> Subcategory (validated as a consistent chain)
    const taxonomy = await resolveTaxonomy({ petType, category, subcategory });

    const content = parseContentFields(req.body);   // shortDescription, brandLine, highlights, sections, relatedProducts, personalization

    const productData = {
      ...content,
      title,
      description,
      price: Math.round(Number(price) * 100),
      images: req.files.map(file => ({ url: file.path, publicId: file.filename })),
      ...taxonomy,
      tags: parseTags(tags),
      inventory: Number(inventory) || 0
    };
    if (productCode) productData.productCode = productCode;

    if (originalPrice != null && originalPrice !== '') productData.originalPrice = Math.round(Number(originalPrice) * 100);
    if (lifeStage !== undefined) productData.lifeStage = lifeStage;
    if (material !== undefined) productData.material = material;
    if (isFeatured !== undefined) productData.isFeatured = toBool(isFeatured);
    if (isBestseller !== undefined) productData.isBestseller = toBool(isBestseller);
    if (isActive !== undefined) productData.isActive = toBool(isActive);
    if (badges !== undefined) productData.badges = parseTags(badges);
    if (size && size.trim()) productData.size = size.trim();
    if (color && color.trim()) productData.color = color.trim();
    if (dimensions) {
      try {
        productData.dimensions = typeof dimensions === 'string' ? JSON.parse(dimensions) : dimensions;
      } catch (e) {
        return res.status(400).json({ error: 'Invalid dimensions format' });
      }
    }

    const p = await Product.create(productData);
    clearCache('products:');
    res.status(201).json({ product: p });
  } catch (err) {
    if (err instanceof TaxonomyError || err instanceof OrderError) return res.status(err.statusCode).json({ error: err.message });
    console.error('Create product error:', err);

    if (err.name === 'ValidationError') {
      const messages = Object.values(err.errors).map(e => e.message);
      return res.status(400).json({ error: `Validation failed: ${messages.join(', ')}` });
    }
    if (err.code === 11000) {
      if (err.keyPattern?.productCode) return res.status(409).json({ error: 'That product code is already used' });
      return res.status(400).json({ error: 'Product with similar name already exists' });
    }
    res.status(500).json({ error: 'Failed to create product. Please try again.' });
  }
});



router.put(
  '/products/:id',
  upload.array('images', 5),
  async (req, res) => {
    let saved = false;
    try {
      const { id } = req.params;
      const updates = req.body || {};

      const parseList = (value) => {
        if (!value) return [];
        if (Array.isArray(value)) {
          return value.flatMap((entry) => parseList(entry));
        }
        if (typeof value === 'string') {
          const trimmed = value.trim();
          if (!trimmed) return [];

          try {
            return parseList(JSON.parse(trimmed));
          } catch {
            return trimmed.split(',').map((entry) => entry.trim()).filter(Boolean);
          }
        }
        return [value];
      };

      // Fetch product
      const product = await Product.findById(id);
      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }


      if (product.variants.length && updates.inventory !== undefined) {
        return res.status(400).json({ error: 'This product has variants: change stock per variant (POST /api/admin/inventory with variantId, or the variants endpoints)' });
      }
      // the code is permanent: sending the same value is harmless, anything else is refused
      if (updates.productCode !== undefined && normalizeCode(updates.productCode) !== (product.productCode || '')) {
        for (const f of req.files || []) await cloudinary.uploader.destroy(f.filename).catch(() => {});
        return res.status(400).json({ error: "The product code can't be changed after the product is created" });
      }

      Object.assign(product, parseContentFields(req.body, { selfId: product._id }));

      if (updates.price != null) {
        updates.price = Math.round(Number(updates.price) * 100);
      }
      if (updates.originalPrice != null && updates.originalPrice !== '') {
        updates.originalPrice = Math.round(Number(updates.originalPrice) * 100);
      }

      if (updates.tags !== undefined) updates.tags = parseTags(updates.tags);
      if (updates.badges !== undefined) updates.badges = parseTags(updates.badges);
      for (const f of ['isFeatured', 'isBestseller', 'isActive']) {
        if (updates[f] !== undefined) updates[f] = toBool(updates[f]);
      }

      // Taxonomy: only re-validate when any part of it is being changed
      if (['petType', 'category', 'subcategory'].some(k => updates[k] !== undefined)) {
        const taxonomy = await resolveTaxonomy({
          petType: updates.petType ?? product.petType,
          category: updates.category ?? product.category,
          // changing the category without sending a subcategory clears the old one
          subcategory: updates.subcategory !== undefined
            ? (updates.subcategory || null)
            : (updates.category !== undefined || updates.petType !== undefined ? null : product.subcategory)
        });
        Object.assign(product, taxonomy);
      }

      const removeImages = parseList(updates.removeImages);

      // Only images that belong to this product can be removed. They are dropped from the
      // product now, but deleted from Cloudinary only AFTER the product saves successfully.
      const ownImageIds = new Set(product.images.map(img => img.publicId));
      const imagesToDestroy = removeImages.filter(pid => ownImageIds.has(pid));
      if (imagesToDestroy.length > 0) {
        product.images = product.images.filter(
          img => !imagesToDestroy.includes(img.publicId)
        );
      }


      if (req.files && req.files.length > 0) {
        const newImages = req.files.map(file => ({
          url: file.path,
          publicId: file.filename
        }));

        product.images.push(...newImages);
      }


      if (product.images.length === 0) {
        return res.status(400).json({
          error: 'Product must have at least one image'
        });
      }



      const allowed = ['title', 'description', 'price', 'originalPrice', 'tags', 'badges', 'inventory', 'size', 'color',
        'lifeStage', 'material', 'isFeatured', 'isBestseller', 'isActive'];
      allowed.forEach(field => {
        if (updates[field] !== undefined) {
          product[field] = updates[field];
        }
      });

      // Handle dimensions separately (needs JSON parsing)
      if (updates.dimensions) {
        try {
          product.dimensions = typeof updates.dimensions === 'string'
            ? JSON.parse(updates.dimensions)
            : updates.dimensions;
        } catch (e) {
          return res.status(400).json({ error: 'Invalid dimensions format' });
        }
      }

      await product.save();
      saved = true;
      clearCache('products:');

      // Safe now: the database no longer references these images
      for (const publicId of imagesToDestroy) {
        try {
          await cloudinary.uploader.destroy(publicId);
        } catch (err) {
          console.error(`Cloudinary cleanup failed for ${publicId}, skipping...`);
        }
      }

      res.json({ product });

    } catch (err) {
      if (err instanceof TaxonomyError || err instanceof OrderError) return res.status(err.statusCode).json({ error: err.message });
      console.error('Update product error:', err);

      if (err.name === 'ValidationError') {
        return res.status(400).json({ error: `Validation failed: ${Object.values(err.errors).map(e => e.message).join(', ')}` });
      }

      if (err.name === 'CastError') {
        return res.status(400).json({ error: 'Invalid product ID format' });
      }

      res.status(500).json({ error: 'Failed to update product' });
    } finally {
      // Newly uploaded files that never made it into the database are orphans: remove them
      if (!saved && req.files && req.files.length) {
        for (const f of req.files) {
          try {
            await cloudinary.uploader.destroy(f.filename);
          } catch (e) {
            console.error(`Cloudinary cleanup failed for ${f.filename}:`, e.message);
          }
        }
      }
    }
  }
);

// DELETE /admin/products/:id - Delete a product
router.delete('/products/:id', async (req, res) => {
  try {
    const { id } = req.params;

    // Find and delete the product
    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    // Delete images from Cloudinary
    if (product.images && product.images.length > 0) {
      for (const image of product.images) {
        if (image.publicId) {
          try {
            await cloudinary.uploader.destroy(image.publicId);
          } catch (cloudinaryError) {
            console.error('Failed to delete image from Cloudinary:', cloudinaryError);
            // Continue with product deletion even if image deletion fails
          }
        }
      }
    }

    // Delete the product
    await Product.findByIdAndDelete(id);

    // nothing may keep pointing at it (a manual collection holding a missing id could not be saved again)
    await Promise.all([
      Collection.updateMany({ productIds: product._id }, { $pull: { productIds: product._id } }),
      Product.updateMany({ relatedProducts: product._id }, { $pull: { relatedProducts: product._id } })
    ]);
    clearCache('products:');
    clearCache('collections:');
    clearCache('content:');

    res.json({ message: 'Product deleted successfully', productId: id });
  } catch (err) {
    console.error('Delete product error:', err);
    res.status(500).json({ error: 'Failed to delete product' });
  }
});

/**
 * GET /api/admin/refunds/count
 * Get count of refund requests (lightweight for polling)
 */
router.get('/refunds/count', async (req, res) => {
  try {
    const { status = 'requested' } = req.query;

    const count = await Order.countDocuments({
      refundStatus: status
    });

    res.json({ count });
  } catch (err) {
    console.error('Admin refund count error:', err);
    res.status(500).json({ error: 'Failed to fetch refund count' });
  }
});

/**
 * GET /api/admin/orders/count
 * Lightweight endpoint for polling order counts
 */
router.get('/orders/count', async (req, res) => {
  try {
    const { status } = req.query;

    const filter = {};
    if (status) {
      filter.status = status;
    }

    const count = await Order.countDocuments(filter);

    res.json({ count });
  } catch (err) {
    console.error('Get order count error:', err);
    res.status(500).json({ error: 'Failed to get order count' });
  }
});

/**
 * GET /api/admin/refunds
 * List all refund requests
 */

router.get('/refunds', async (req, res) => {
  try {
    const { status = 'requested' } = req.query;

    const refunds = await Order.find({
      refundStatus: status
    })
      .populate('userId', 'name email')
      .sort({ refundRequestedAt: -1 })
      .select({
        orderNumber: 1,
        userId: 1,
        amount: 1,
        discount: 1,
        refundStatus: 1,
        refundRequestedAt: 1,
        refundReason: 1,
        payment: 1,
        createdAt: 1
      });

    res.json({
      count: refunds.length,
      refunds
    });
  } catch (err) {
    console.error('Admin refund list error:', err);
    res.status(500).json({ error: 'Failed to fetch refund requests' });
  }
});


// Inventory update (bulk)
router.post('/inventory', async (req, res) => {
  try {
    const { updates } = req.body; // [{id, inventory}]

    if (!Array.isArray(updates)) {
      return res.status(400).json({ error: 'Updates must be an array of {id, inventory} objects' });
    }

    const results = [];
    const errors = [];

    for (const u of updates) {
      try {
        if (!u.id || u.inventory == null) {
          errors.push({ id: u.id, error: 'Missing id or inventory' });
          continue;
        }

        if (!Number.isInteger(Number(u.inventory)) || Number(u.inventory) < 0) {
          errors.push({ id: u.id, error: 'inventory must be a whole number of 0 or more' });
          continue;
        }
        const qty = Number(u.inventory);

        const item = await Product.findById(u.id);
        if (!item) {
          errors.push({ id: u.id, error: 'Product not found' });
          continue;
        }

        if (item.variants.length) {
          // variant products: stock lives on the variant; the product total is recomputed on save
          if (!u.variantId) {
            errors.push({ id: u.id, error: 'This product has variants: send variantId (stock is per variant)' });
            continue;
          }
          const v = item.variants.id(u.variantId);
          if (!v) {
            errors.push({ id: u.id, error: 'Variant not found' });
            continue;
          }
          v.inventory = qty;
          await item.save();
          results.push({ id: item._id, variantId: v._id, inventory: v.inventory, productInventory: item.inventory });
        } else {
          if (u.variantId) {
            errors.push({ id: u.id, error: 'This product has no variants' });
            continue;
          }
          item.inventory = qty;
          await item.save();
          results.push({ id: item._id, inventory: item.inventory });
        }
      } catch (err) {
        errors.push({ id: u.id, error: err.message });
      }
    }

    clearCache('products:');
    res.json({
      results,
      errors: errors.length > 0 ? errors : undefined,
      summary: `${results.length} updated, ${errors.length} failed`
    });
  } catch (err) {
    console.error('Bulk inventory update error:', err);
    res.status(500).json({ error: 'Failed to update inventory. Please try again.' });
  }
});

/**
 * Discounts CRUD
 */
router.post('/discounts', async (req, res) => {
  try {
    if (req.body.type === 'fixed') {
      req.body.value = Math.round(req.body.value * 100);
    }

    if (req.body.type === 'percentage' || req.body.type == null) {
      if (!(req.body.value > 0 && req.body.value <= 100)) {
        return res.status(400).json({ error: 'Percentage discount must be greater than 0 and at most 100' });
      }
    }

    if (req.body.minOrderValue != null) {
      req.body.minOrderValue = Math.round(req.body.minOrderValue * 100);
    }

    if (req.body.maxDiscountAmount != null) {
      req.body.maxDiscountAmount = Math.round(req.body.maxDiscountAmount * 100);
    }

    const doc = await Discount.create(req.body);
    res.status(201).json({ discount: doc });
  } catch (err) {
    console.error('Create discount error:', err);

    if (err.name === 'ValidationError') {
      const messages = Object.values(err.errors).map(e => e.message);
      return res.status(400).json({ error: `Validation failed: ${messages.join(', ')}` });
    }

    if (err.code === 11000) {
      return res.status(400).json({ error: 'Discount code already exists' });
    }

    res.status(500).json({ error: 'Failed to create discount. Please try again.' });
  }
});

router.get('/discounts', async (req, res) => {
  try {
    const all = await Discount.find().sort({ createdAt: -1 });
    res.json({ discounts: all });
  } catch (err) {
    console.error('Get discounts error:', err);
    res.status(500).json({ error: 'Failed to fetch discounts. Please try again.' });
  }
});

router.get('/discounts/:id', async (req, res) => {
  try {
    const d = await Discount.findById(req.params.id);
    if (!d) return res.status(404).json({ error: 'Discount not found' });
    res.json({ discount: d });
  } catch (err) {
    console.error('Get discount error:', err);

    if (err.name === 'CastError') {
      return res.status(400).json({ error: 'Invalid discount ID format' });
    }

    res.status(500).json({ error: 'Failed to fetch discount. Please try again.' });
  }
});

router.put('/discounts/:id', async (req, res) => {
  try {

    const existing = await Discount.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Discount not found' });
    }

    const discountType = req.body.type || existing.type;

    if (discountType === 'fixed' && req.body.value != null) {
      req.body.value = Math.round(req.body.value * 100);
    }
    if (discountType === 'percentage' && req.body.value != null && !(req.body.value > 0 && req.body.value <= 100)) {
      return res.status(400).json({ error: 'Percentage discount must be greater than 0 and at most 100' });
    }

    if (req.body.minOrderValue != null) {
      req.body.minOrderValue = Math.round(req.body.minOrderValue * 100);
    }

    if (req.body.maxDiscountAmount != null) {
      req.body.maxDiscountAmount = Math.round(req.body.maxDiscountAmount * 100);
    }

    const d = await Discount.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    );

    if (!d) return res.status(404).json({ error: 'Discount not found' });
    res.json({ discount: d });
  } catch (err) {
    console.error('Update discount error:', err);

    if (err.name === 'ValidationError') {
      const messages = Object.values(err.errors).map(e => e.message);
      return res.status(400).json({ error: `Validation failed: ${messages.join(', ')}` });
    }

    if (err.name === 'CastError') {
      return res.status(400).json({ error: 'Invalid discount ID format' });
    }

    res.status(500).json({ error: 'Failed to update discount. Please try again.' });
  }
});

router.delete('/discounts/:id', async (req, res) => {
  try {
    const d = await Discount.findByIdAndDelete(req.params.id);

    if (!d) {
      return res.status(404).json({ error: 'Discount not found' });
    }

    res.json({ ok: true, message: 'Discount deleted successfully' });
  } catch (err) {
    console.error('Delete discount error:', err);

    if (err.name === 'CastError') {
      return res.status(400).json({ error: 'Invalid discount ID format' });
    }

    res.status(500).json({ error: 'Failed to delete discount. Please try again.' });
  }
});

/**
 * Tax config (single resource)
 */
router.get('/tax', async (req, res) => {
  try {
    let t = await TaxConfig.findOne();
    if (!t) {
      t = await TaxConfig.create({ name: 'GST', rate: 0, inclusive: false, isActive: true });
    }
    res.json({ tax: t });
  } catch (err) {
    console.error('Get tax config error:', err);
    res.status(500).json({ error: 'Failed to fetch tax configuration. Please try again.' });
  }
});
router.put('/tax', async (req, res) => {
  try {
    let t = await TaxConfig.findOne();

    if (!t) {
      t = await TaxConfig.create(req.body);
    } else {
      t = await TaxConfig.findByIdAndUpdate(
        t._id,
        req.body,
        { new: true, runValidators: true }
      );
    }

    res.json({ tax: t });
  } catch (err) {
    console.error('Update tax config error:', err);

    if (err.name === 'ValidationError') {
      const messages = Object.values(err.errors).map(e => e.message);
      return res.status(400).json({ error: `Validation failed: ${messages.join(', ')}` });
    }

    res.status(500).json({ error: 'Failed to update tax configuration. Please try again.' });
  }
});


/**
 * PATCH /api/admin/orders/:id/status
 * Update order status (admin only)
 */



router.get('/orders', async (req, res) => {
  try {
    const {
      status,
      paymentStatus,
      page = 1,
      limit = 20
    } = req.query;

    const query = {};

    if (status) query.status = status;
    if (paymentStatus) query['payment.status'] = paymentStatus;

    const skip = (Number(page) - 1) * Number(limit);

    const [orders, total] = await Promise.all([
      Order.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .select('-payment.rawResponse')
        .populate('userId', 'email')
        .lean(),
      Order.countDocuments(query)
    ]);

    res.json({
      page: Number(page),
      limit: Number(limit),
      total,
      orders
    });
  } catch (err) {
    console.error('Admin list orders error:', err);
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

/* =====================================================
   GET /api/admin/orders/:id
   Get full order (admin view)
===================================================== */
router.get('/orders/:id', async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid order ID format' });
    }

    const order = await Order.findById(id)
      .populate('userId', 'email')
      .lean();

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    res.json({ order });
  } catch (err) {
    console.error('Admin get order error:', err);
    res.status(500).json({ error: 'Failed to fetch order' });
  }
});

/**
 * POST /api/admin/orders/:id/ship
 * Create Shiprocket shipment and mark order as shipped
 */
router.post('/orders/:id/ship', async (req, res) => {
  try {
    const { id } = req.params;

    // 1. Validate order ID
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid order ID format' });
    }

    // 2. Fetch order with user data
    const order = await Order.findById(id).populate('userId', 'email');
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    // 3. Business validations
    if (order.status !== 'processing') {
      return res.status(400).json({
        error: 'Only processing orders can be shipped',
        currentStatus: order.status
      });
    }

    if (order.logistics?.awb) {
      return res.status(409).json({
        error: 'Order already shipped',
        awb: order.logistics.awb
      });
    }

    if (order.payment.status !== 'paid') {
      return res.status(400).json({
        error: 'Cannot ship unpaid order'
      });
    }

    // 4. Create shipment via Shiprocket (or mock in development)
    let shiprocketResponse;

    if (process.env.SHIPROCKET_MOCK_MODE === 'true') {
      // Mock mode for testing without Shiprocket account
      console.log('🧪 MOCK MODE: Simulating Shiprocket shipment creation');
      await new Promise(resolve => setTimeout(resolve, 1000)); // Simulate API delay

      shiprocketResponse = {
        shipment_id: Math.floor(Math.random() * 100000),
        order_id: Math.floor(Math.random() * 100000),
        awb_code: `MOCK${Date.now()}`,
        courier_name: 'MockCourier (Test)',
        courier_id: 1
      };

      console.log('🧪 Mock Shiprocket Response:', shiprocketResponse);
    } else {
      // Real Shiprocket API call - pass user email for billing
      const userEmail = order.userId?.email || 'noreply@thevelvettails.com';
      shiprocketResponse = await createShipmentFromOrder(order, userEmail);
    }

    // Defensive checks - only shipment_id is required, AWB may be pending
    if (!shiprocketResponse?.shipment_id) {
      return res.status(502).json({
        error: 'Invalid response from Shiprocket - missing shipment_id',
        shiprocketResponse
      });
    }

    // Determine status based on whether AWB was assigned
    const logisticsStatus = shiprocketResponse.awb_code ? 'in_transit' : 'created';

    // 5. Save logistics info
    order.logistics = {
      provider: 'shiprocket',
      shipmentId: shiprocketResponse.shipment_id,
      orderId: shiprocketResponse.order_id,
      awb: shiprocketResponse.awb_code || null,
      courierName: shiprocketResponse.courier_name || 'Pending',
      status: logisticsStatus,
      shippedAt: new Date()
    };

    // 6. Update order status - shipped even if AWB pending (can be assigned from Shiprocket dashboard)
    order.status = 'shipped';

    await order.save();

    // Send shipping notification email
    try {
      console.log('Attempting to send shipping email for order:', order.orderNumber);
      console.log('User ID:', order.userId);

      const user = await User.findById(order.userId);
      console.log('User found:', user ? user.email : 'No user found');

      if (user) {
        await sendShippingNotificationEmail(order, user);
        console.log('[SUCCESS] Shipping email sent successfully to:', user.email);
      } else {
        console.error('[ERROR] User not found for userId:', order.userId);
      }
    } catch (emailError) {
      console.error('[ERROR] Email sending failed (non-critical):', emailError);
      console.error('Error details:', emailError.message);
    }

    res.json({
      success: true,
      message: 'Order shipped successfully',
      order,
      logistics: order.logistics
    });
  } catch (err) {
    console.error('Admin ship order error:', err);

    res.status(500).json({
      error: 'Failed to ship order',
      details: err.response?.data || err.message
    });
  }
});


/**
 * GET /api/admin/orders/:id/invoice
 * Download invoice PDF for a paid order (admin)
 */
router.get('/orders/:id/invoice', async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid order ID format' });
    }

    const order = await Order.findById(id);

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    // Only paid orders have invoices
    if (order.payment.status !== 'paid') {
      return res.status(400).json({ error: 'Invoice is only available for paid orders' });
    }

    // Generate invoice number if not exists
    if (!order.invoiceNumber) {
      order.invoiceNumber = await generateInvoiceNumber(Order);
      order.invoiceGeneratedAt = new Date();
      await order.save();
    }

    // Get tax config for GST calculations
    const taxConfig = await TaxConfig.findOne({ isActive: true });

    // Generate PDF
    const pdfBuffer = await generateInvoicePDF(order, taxConfig);

    // Set headers for PDF download
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=Invoice-${order.invoiceNumber}.pdf`);
    res.setHeader('Content-Length', pdfBuffer.length);

    res.send(pdfBuffer);
  } catch (err) {
    console.error('Admin invoice download error:', err);
    res.status(500).json({ error: 'Failed to generate invoice. Please try again.' });
  }
});


router.patch('/orders/:id/status', async (req, res) => {
  try {
    const { status: newStatus } = req.body;

    const allowedTransitions = {
      pending: [], // handled by PayU only
      confirmed: ['processing', 'cancelled'],
      processing: ['shipped'],
      shipped: ['delivered'],
      delivered: [],
      cancelled: []
    };

    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const allowed = allowedTransitions[order.status] || [];

    if (!allowed.includes(newStatus)) {
      return res.status(400).json({
        error: `Invalid status transition from ${order.status} to ${newStatus}`
      });
    }

    if (newStatus === 'cancelled' && order.logistics?.awb) {
      return res.status(400).json({
        error: 'Cannot cancel an order after shipment has been created'
      });
    }


    order.status = newStatus;

    if (newStatus === 'delivered') {
  order.logistics = order.logistics || {};
  order.logistics.deliveredAt = order.logistics.deliveredAt || new Date();
}

    if (order.status === 'cancelled') {

      // give back stock + discount use (once only)
      await voidOrderHolds(order);
      if (order.payment.status === 'paid') {
        order.refundRequested = true;
        order.refundRequestedAt = new Date();
        order.refundStatus = 'requested';
      }
      order.cancelledBy = 'admin';
      order.cancelledAt = new Date();

    }
    await order.save();

    res.json({
      success: true,
      order
    });
  } catch (err) {
    console.error('Admin update order status error:', err);
    res.status(500).json({ error: 'Failed to update order status' });
  }
});








/**
 * POST /api/admin/refunds/:orderId/approve
 */

import axios from 'axios';
import crypto from 'crypto';

const initiatePayURefund = async ({ mihpayid, amountRupees }) => {
  const command = 'cancel_refund_transaction';

  // Refund Hash Sequence: key|command|var1|salt
  // var1 = mihpayid (PayU Transaction ID)
  // var2 and var3 are NOT in the hash!
  const hashString = `${process.env.PAYU_MERCHANT_KEY}|${command}|${mihpayid}|${process.env.PAYU_MERCHANT_SALT}`;
  const hash = crypto.createHash('sha512').update(hashString).digest('hex');

  // Generate unique token ID for this refund (max 23 chars)
  const tokenId = `REF${Date.now()}`.substring(0, 23);

  // PayU Web Services REQUIRES form-urlencoded, not JSON
  const params = new URLSearchParams();
  params.append('key', process.env.PAYU_MERCHANT_KEY);
  params.append('command', command);
  params.append('var1', mihpayid);      // PayU Transaction ID
  params.append('var2', tokenId);       // Unique Token ID for refund
  params.append('var3', amountRupees);  // Amount to refund
  params.append('hash', hash);

  const url = process.env.NODE_ENV === 'production'
    ? 'https://info.payu.in/merchant/postservice.php?form=2'
    : 'https://test.payu.in/merchant/postservice.php?form=2';

  const response = await axios.post(url, params, {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    }
  });

  return response.data;
};

// router.post('/refunds/:orderId/approve', async (req, res) => {
//   const order = await Order.findById(req.params.orderId);

//   if (!order) {
//     return res.status(404).json({ error: 'Order not found' });
//   }

//   if (order.refundStatus !== 'requested') {
//     return res.status(400).json({ error: 'Refund not in requested state' });
//   }

//   if (order.payment.status !== 'paid') {
//   return res.status(400).json({
//     error: 'Refund not allowed for unpaid orders'
//   });
// }

// if (order.refundStatus === 'processing') {
//   return res.status(400).json({ error: 'Refund already in processing state' });
// }


//   order.refundStatus = 'processing';
//   await order.save();

//   res.json({
//     success: true,
//     message: 'Refund approved and marked as processing',
//     orderId: order._id
//   });
// });


router.post('/refunds/:orderId/approve', async (req, res) => {
  try {
    const order = await Order.findById(req.params.orderId);

    // 1. Validations (Keep your existing checks)
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (order.refundStatus !== 'requested') return res.status(400).json({ error: 'Refund not in requested state' });
    if (order.refundStatus === 'processing') {
      return res.status(400).json({ error: 'Refund is already being processed.' });
    }
    if (order.payment.status !== 'paid') return res.status(400).json({ error: 'Refund not allowed for unpaid orders' });

    // 2. Get the transaction ID (mihpayid)
    const mihpayid = order.payment.payuPaymentId ||
      order.payment.attempts.find(a => a.status === 'success')?.mihpayid;

    if (!mihpayid) return res.status(400).json({ error: 'PayU Payment ID missing for this order' });

    // 3. Trigger actual PayU API call
    const amountRupees = (order.amount / 100).toFixed(2);

    const refundResult = await initiatePayURefund({ mihpayid, amountRupees });

    // 4. Handle PayU Response
    if (refundResult.status === 1) {
      // PayU success - update order to refunded
      order.refundStatus = 'refunded';
      order.payment.status = 'refunded';
      order.payment.refundAmount = order.amount;
      order.payment.refundedAt = new Date();

      // Log the successful refund in attempts
      order.payment.attempts.push({
        txnid: `REFUND_${order.orderNumber}`,
        status: 'success',
        rawResponse: refundResult,
        amountPaise: order.amount,
      });

      await order.save();

      // Send refund approval email
      try {
        const user = await User.findById(order.userId);
        if (user) {
          await sendRefundApprovalEmail(order, user);
        }
      } catch (emailError) {
        console.error('Email sending failed (non-critical):', emailError);
      }

      res.json({
        success: true,
        message: 'Refund successful at PayU and updated in DB',
        orderId: order._id,
        payuData: refundResult
      });
    } else {
      // PayU rejected - keep status as 'requested', don't save
      return res.status(400).json({
        error: 'PayU Gateway rejected refund',
        details: refundResult.msg
      });
    }
  } catch (err) {
    console.error('Approve refund error:', err);
    res.status(500).json({ error: 'Internal server error during refund processing' });
  }
});


/**
 * POST /api/admin/refunds/:orderId/reject
 * Reject a refund request (admin only)
 */

router.post('/refunds/:orderId/reject', async (req, res) => {
  try {
    const { reason } = req.body;
    const order = await Order.findById(req.params.orderId);

    if (!order) return res.status(404).json({ error: 'Order not found' });

    // Must be in requested state
    if (order.refundStatus !== 'requested') {
      return res.status(400).json({
        error: 'Refund cannot be rejected',
        message: `Current refund status is '${order.refundStatus}'`
      });
    }

    if (order.payment.status !== 'paid') {
      return res.status(400).json({
        error: 'Refund not allowed for unpaid orders'
      });
    }


    // Update state to close the request
    order.refundStatus = 'failed'; // Or 'failed' depending on your schema
    order.refundRequested = false;
    order.refundReason = reason || 'Rejected by admin';

    await order.save();

    // Send refund rejection email
    try {
      const user = await User.findById(order.userId);
      if (user) {
        await sendRefundRejectionEmail(order, user, reason);
      }
    } catch (emailError) {
      console.error('Email sending failed (non-critical):', emailError);
    }

    res.json({
      success: true,
      message: 'Refund request rejected successfully',
      orderNumber: order.orderNumber
    });
  } catch (err) {
    console.error('Reject refund error:', err);

    if (err.name === 'CastError') {
      return res.status(400).json({ error: 'Invalid order ID format' });
    }

    res.status(500).json({ error: 'Failed to reject refund request' });
  }
});


/**
 * GET /api/admin/dashboard/stats
 * Get high-level summary for the admin dashboard
 */
// router.get('/dashboard/stats', async (req, res) => {
//   try {
//     const startOfToday = new Date();
//     startOfToday.setHours(0, 0, 0, 0);

//     const stats = await Promise.all([
//       Order.countDocuments({ status: 'confirmed' }),       // Orders to fulfill
//       Order.countDocuments({ refundStatus: 'requested' }), // Refunds to approve
//       Product.countDocuments({ inventory: { $lte: 5 } }),  // Low stock alert

//       // Total Revenue (all time paid orders)
//       Order.aggregate([
//         { $match: { 'payment.status': 'paid' } },
//         { $group: { _id: null, total: { $sum: "$amount" } } }
//       ]),

//       // Today's Revenue (paid orders since midnight)
//       Order.aggregate([
//         { 
//           $match: { 
//             'payment.status': 'paid', 
//             'payment.paidAt': { $gte: startOfToday } 
//           } 
//         },
//         { $group: { _id: null, total: { $sum: "$amount" } } }
//       ])
//     ]);

//     // Extract totals safely (Mongoose aggregation returns an array)
//     const totalRevenue = stats[3].length > 0 ? stats[3][0].total : 0;
//     const todayRevenue = stats[4].length > 0 ? stats[4][0].total : 0;

//     res.json({
//       success: true,
//       stats: {
//         pendingOrders: stats[0],
//         pendingRefunds: stats[1],
//         lowStockAlerts: stats[2],
//         totalRevenueRupees: (totalRevenue / 100).toFixed(2),
//         todayRevenueRupees: (todayRevenue / 100).toFixed(2),
//         currency: 'INR'
//       }
//     });
//   } catch (err) {
//     console.error('Dashboard stats error:', err);
//     res.status(500).json({ error: 'Failed to fetch dashboard statistics' });
//   }
// });

router.get('/dashboard/stats', async (req, res) => {
  try {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [
      pendingOrders,
      pendingRefunds,
      lowStockAlerts,
      totalRevenueAgg,
      todayRevenueAgg,
      totalRefundAgg,
      todayRefundAgg
    ] = await Promise.all([
      Order.countDocuments({ status: 'confirmed' }),
      Order.countDocuments({ refundStatus: 'requested' }),
      Product.countDocuments({ inventory: { $lte: 5 } }),

      // Gross revenue
      Order.aggregate([
        { $match: { 'payment.status': 'paid' } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),

      // Gross revenue today
      Order.aggregate([
        {
          $match: {
            'payment.status': 'paid',
            'payment.paidAt': { $gte: startOfToday }
          }
        },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),

      // Total refunded amount
      Order.aggregate([
        { $match: { 'payment.status': 'refunded' } },
        { $group: { _id: null, total: { $sum: '$payment.refundAmount' } } }
      ]),

      // Refunded today
      Order.aggregate([
        {
          $match: {
            'payment.status': 'refunded',
            'payment.refundedAt': { $gte: startOfToday }
          }
        },
        { $group: { _id: null, total: { $sum: '$payment.refundAmount' } } }
      ])
    ]);

    const grossTotal = totalRevenueAgg[0]?.total || 0;
    const grossToday = todayRevenueAgg[0]?.total || 0;
    const refundedTotal = totalRefundAgg[0]?.total || 0;
    const refundedToday = todayRefundAgg[0]?.total || 0;

    res.json({
      success: true,
      stats: {
        pendingOrders,
        pendingRefunds,
        lowStockAlerts,

        grossRevenueRupees: (grossTotal / 100).toFixed(2),
        refundedRevenueRupees: (refundedTotal / 100).toFixed(2),
        netRevenueRupees: ((grossTotal - refundedTotal) / 100).toFixed(2),

        todayGrossRevenueRupees: (grossToday / 100).toFixed(2),
        todayRefundedRupees: (refundedToday / 100).toFixed(2),
        todayNetRevenueRupees: ((grossToday - refundedToday) / 100).toFixed(2),

        currency: 'INR'
      }
    });
  } catch (err) {
    console.error('Dashboard stats error:', err);
    res.status(500).json({ error: 'Failed to fetch dashboard statistics' });
  }
});


/**
 * RETURN MANAGEMENT ROUTES
 */

// GET /api/admin/returns/count - Get count of return requests
router.get('/returns/count', async (req, res) => {
  try {
    const { status = 'requested' } = req.query;

    const count = await Order.countDocuments({
      'returnRequest.status': status
    });

    res.json({ count });
  } catch (err) {
    console.error('Get return count error:', err);
    res.status(500).json({ error: 'Failed to get return count' });
  }
});

// GET /api/admin/returns - List all return requests
router.get('/returns', async (req, res) => {
  try {
    const { status } = req.query;

    const query = {
      'returnRequest.requested': true
    };

    // Optional status filter
    if (status) {
      query['returnRequest.status'] = status;
    }

    const returns = await Order.find(query)
      .populate('userId', 'name email')
      .sort({ 'returnRequest.requestedAt': -1 })
      .select('orderNumber returnRequest shippingAddress items amount status userId createdAt logistics')
      .lean();

    res.json({
      count: returns.length,
      returns
    });
  } catch (err) {
    console.error('Admin returns list error:', err);
    res.status(500).json({ error: 'Failed to fetch return requests' });
  }
});

// PUT /api/admin/returns/:orderId/approve - Approve return and schedule Shiprocket pickup
router.put('/returns/:orderId/approve', async (req, res) => {
  try {
    const { adminNotes } = req.body;
    const order = await Order.findById(req.params.orderId);

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (order.returnRequest?.status !== 'requested') {
      return res.status(400).json({
        error: 'Return request not in requested state',
        currentStatus: order.returnRequest?.status
      });
    }

    // Update return request
    order.returnRequest.status = 'approved';
    order.returnRequest.adminNotes = adminNotes || 'Approved by admin';
    order.returnRequest.processedAt = new Date();
    order.returnRequest.processedBy = req.user._id;

    // Try to create Shiprocket return pickup
    let shiprocketResponse = null;

    if (process.env.SHIPROCKET_MOCK_MODE === 'true') {
      console.log('🧪 MOCK MODE: Simulating Shiprocket return pickup creation');
      shiprocketResponse = {
        shipment_id: Math.floor(Math.random() * 100000),
        order_id: Math.floor(Math.random() * 100000),
        awb_code: `RET${Date.now()}`,
        courier_name: 'MockCourier (Return Test)'
      };
    } else {
      try {
        shiprocketResponse = await createReturnPickup(order);
      } catch (shipErr) {
        console.error('Shiprocket return pickup error:', shipErr);
        // Continue without failing - admin can manually arrange pickup
      }
    }

    if (shiprocketResponse?.shipment_id) {
      order.returnRequest.status = 'pickup_scheduled';
      order.returnRequest.returnShipmentId = shiprocketResponse.shipment_id?.toString();
      order.returnRequest.returnOrderId = shiprocketResponse.order_id?.toString();
      order.returnRequest.returnAwb = shiprocketResponse.awb_code;
      order.returnRequest.returnCourier = shiprocketResponse.courier_name;
    }

    await order.save();

    res.json({
      success: true,
      message: shiprocketResponse?.shipment_id
        ? 'Return approved and pickup scheduled'
        : 'Return approved (pickup to be arranged manually)',
      order,
      shiprocketResponse
    });

  } catch (err) {
    console.error('Approve return error:', err);
    res.status(500).json({ error: 'Failed to approve return request' });
  }
});

// PUT /api/admin/returns/:orderId/reject - Reject return request
router.put('/returns/:orderId/reject', async (req, res) => {
  try {
    const { adminNotes } = req.body;
    const order = await Order.findById(req.params.orderId);

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (order.returnRequest?.status !== 'requested') {
      return res.status(400).json({
        error: 'Return request not in requested state',
        currentStatus: order.returnRequest?.status
      });
    }

    // Update return request 
    order.returnRequest.status = 'rejected';
    order.returnRequest.adminNotes = adminNotes || 'Rejected by admin';
    order.returnRequest.processedAt = new Date();
    order.returnRequest.processedBy = req.user._id;

    await order.save();

    res.json({
      success: true,
      message: 'Return request rejected',
      order
    });

  } catch (err) {
    console.error('Reject return error:', err);
    res.status(500).json({ error: 'Failed to reject return request' });
  }
});

// PUT /api/admin/returns/:orderId/complete - Mark return as complete and process refund
router.put('/returns/:orderId/complete', async (req, res) => {
  try {
    const order = await Order.findById(req.params.orderId);

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const validStatuses = ['approved', 'pickup_scheduled', 'picked_up'];
    if (!validStatuses.includes(order.returnRequest?.status)) {
      return res.status(400).json({
        error: 'Return must be approved before completion',
        currentStatus: order.returnRequest?.status
      });
    }

    // Mark return as complete
    order.returnRequest.status = 'completed';
    order.returnRequest.processedAt = new Date();

    // Trigger refund request
    order.refundRequested = true;
    order.refundRequestedAt = new Date();
    order.refundReason = `Return completed - ${order.returnRequest.reason}`;
    order.refundStatus = 'requested';

    // Restore inventory
    if (!order.inventoryRestored) {
      for (const item of order.items) {
        await Product.findByIdAndUpdate(
          item.productId,
          { $inc: { inventory: item.qty } }
        );
      }
      order.inventoryRestored = true;
    }

    await order.save();

    res.json({
      success: true,
      message: 'Return completed. Refund request created.',
      order
    });

  } catch (err) {
    console.error('Complete return error:', err);
    res.status(500).json({ error: 'Failed to complete return' });
  }
});


/**
 * Store settings (shipping threshold/rate etc). All amounts in RUPEES here, paise in DB.
 */
const settingsToApi = (st) => ({
  ...st.toObject(),
  freeShippingThresholdRupees: (st.freeShippingThreshold / 100).toFixed(2),
  flatShippingRateRupees: (st.flatShippingRate / 100).toFixed(2)
});

router.get('/settings', async (req, res) => {
  try {
    res.json({ settings: settingsToApi(await Settings.get()) });
  } catch (err) {
    console.error('Get settings error:', err);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

router.put('/settings', async (req, res) => {
  try {
    const { freeShippingThreshold, flatShippingRate, maxQtyPerItem, dispatchCutoffHour, deliveryDaysMin, deliveryDaysMax, timezone, maxCartLines, reviewsRequirePurchase, reviewsAutoApprove, popularSearches, newsletterDailyLimit } = req.body;
    const update = {};
    if (freeShippingThreshold != null) update.freeShippingThreshold = Math.round(Number(freeShippingThreshold) * 100);
    if (flatShippingRate != null) update.flatShippingRate = Math.round(Number(flatShippingRate) * 100);
    if (maxQtyPerItem != null) update.maxQtyPerItem = Number(maxQtyPerItem);
    if (dispatchCutoffHour != null) update.dispatchCutoffHour = Number(dispatchCutoffHour);
    if (deliveryDaysMin != null) update.deliveryDaysMin = Number(deliveryDaysMin);
    if (deliveryDaysMax != null) update.deliveryDaysMax = Number(deliveryDaysMax);
    if (maxCartLines != null) update.maxCartLines = Number(maxCartLines);
    if (popularSearches != null) {
      const list = Array.isArray(popularSearches) ? popularSearches : String(popularSearches).split(',');
      const terms = [...new Set(list.map((t) => String(t).replace(/\s+/g, ' ').trim()).filter(Boolean))];
      if (terms.length > 12 || terms.some((t) => t.length > 40)) return res.status(400).json({ error: 'popularSearches: at most 12 terms of up to 40 characters' });
      update.popularSearches = terms;
      clearCache('search:');
    }
    if (reviewsRequirePurchase != null) update.reviewsRequirePurchase = toBool(reviewsRequirePurchase);
    if (reviewsAutoApprove != null) update.reviewsAutoApprove = toBool(reviewsAutoApprove);
    if (newsletterDailyLimit != null) {
      const n = Number(newsletterDailyLimit);
      if (String(newsletterDailyLimit).trim() === '' || !Number.isSafeInteger(n) || n < 0) {
        return res.status(400).json({ error: 'Daily newsletter limit must be a whole number, 0 or more' });
      }
      update.newsletterDailyLimit = n;
    }
    if (timezone != null) {
      try { new Intl.DateTimeFormat('en-GB', { timeZone: String(timezone) }); }
      catch { return res.status(400).json({ error: 'Unknown timezone (use an IANA name like Asia/Kolkata)' }); }
      update.timezone = String(timezone);
    }

    const current = await Settings.get();
    const st = await Settings.findByIdAndUpdate(current._id, update, { new: true, runValidators: true });
    clearCache('settings');
    clearCache('content:');   // the announcement bar quotes the free-shipping threshold
    res.json({ settings: settingsToApi(st) });
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({ error: `Validation failed: ${Object.values(err.errors).map(e => e.message).join(', ')}` });
    }
    console.error('Update settings error:', err);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

export default router;
