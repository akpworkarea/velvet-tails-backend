import mongoose from 'mongoose';
import slugify from 'slugify';
import PetType from './PetType.js';
import Category from './Category.js';
import { nextProductCode } from '../utils/productCode.js';

const NEW_ARRIVAL_DAYS = 30;


/**
 * A purchasable option of a product (colour and/or size). When a product has active variants,
 * the customer MUST pick one; stock and (optionally) price live on the variant.
 * Product.inventory is kept equal to the sum of the active variants' stock.
 */
const VariantSchema = new mongoose.Schema({
  sku: { type: String, trim: true, uppercase: true },
  color: {
    name: { type: String, trim: true, maxlength: 40 },
    hex: { type: String, trim: true, match: [/^#[0-9a-fA-F]{6}$/, 'Colour must be a hex value like #5C3975'] }
  },
  size: {
    label: { type: String, trim: true, maxlength: 20 },   // XS / S / M / L
    range: { type: String, trim: true, maxlength: 40 }    // 8" – 11"
  },
  price: { type: Number, min: 0, validate: { validator: (v) => v == null || Number.isInteger(v), message: 'Variant price must be integer paise' } },
  originalPrice: { type: Number, min: 0, validate: { validator: (v) => v == null || Number.isInteger(v), message: 'Variant originalPrice must be integer paise' } },
  inventory: { type: Number, min: 0, default: 0, validate: { validator: Number.isInteger, message: 'Variant inventory must be a whole number' } },
  imagePublicId: { type: String, trim: true },            // which product image to show for this variant
  isActive: { type: Boolean, default: true }
});

const ProductSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, minlength: 3, maxlength: 200 },
  slug: { type: String, unique: true },
  // Stable human-friendly code ("COL-001" or automatic "VT-0001"). Shown in the admin; the bulk import uses it to
  // recognise an existing product. Set at creation and never changed.
  productCode: { type: String, trim: true, uppercase: true, maxlength: 30 },
  description: { type: String, required: true, trim: true, minlength: 10, maxlength: 2000 },
  price: {
    type: Number,
    required: true,
    min: 0,
    validate: {
      validator: Number.isInteger,
      message: 'Price must be an integer value in paise'
    }
  },
  images: {
    type: [{
      url: { type: String, required: true },
      publicId: { type: String, required: true }
    }],
    validate: {
      validator: v => Array.isArray(v) && v.length > 0,
      message: 'Product must have at least one image'
    }
  },

  // ---- Catalog position: Animal -> Category -> (optional) Subcategory ----
  petType: { type: mongoose.Schema.Types.ObjectId, ref: 'PetType', required: true },
  category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true }, // always the TOP-level category
  subcategory: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
  legacyCategory: { type: String, select: false }, // original free-text category, kept by the migration for reference

  // Denormalised "Cat Cat Accessories Cat Collars" so text search finds products by animal/category words
  searchText: { type: String, select: false, default: '' },

  tags: [String],
  inventory: { type: Number, required: true, min: 0, default: 0 },
  isActive: { type: Boolean, default: true },     // admin can hide a product without deleting it

  // MRP / original price for showing strikethrough pricing (paise)
  originalPrice: { type: Number, min: 0, default: 0 },

  // Merchandising
  isFeatured: { type: Boolean, default: false },
  isBestseller: { type: Boolean, default: false },
  badges: [{ type: String, trim: true }],         // free labels e.g. "Handcrafted", "Atelier"

  // ---- Product page content ----
  shortDescription: { type: String, trim: true, maxlength: 300, default: '' },  // one-liner on cards
  brandLine: { type: String, trim: true, maxlength: 80, default: '' },          // "THE VELVET TAILS ATELIER" / "FELINE SIGNATURE"
  highlights: [{ label: { type: String, trim: true, maxlength: 80, required: true }, icon: { type: String, trim: true, maxlength: 40 }, _id: false }], // chips under Add to Cart
  sections: [{                                                                  // accordions: Materials, Size & Fit, Care, Shipping…
    key: { type: String, trim: true, maxlength: 40 },
    title: { type: String, trim: true, maxlength: 120, required: true },
    body: { type: String, trim: true, maxlength: 4000, default: '' },
    _id: false
  }],
  relatedProducts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],  // hand-picked "Complete the look"

  // ---- Engraving / personalisation ----
  personalization: {
    enabled: { type: Boolean, default: false },
    label: { type: String, trim: true, maxlength: 40, default: 'Engraving' },
    maxLines: { type: Number, min: 1, max: 6, default: 2 },
    maxCharsPerLine: { type: Number, min: 1, max: 60, default: 20 },
    fee: { type: Number, min: 0, default: 0, validate: { validator: Number.isInteger, message: 'Personalisation fee must be integer paise' } }, // per unit, 0 = included
    required: { type: Boolean, default: false },
    instructions: { type: String, trim: true, maxlength: 300, default: '' }
  },

  // ---- Variants (colour / size) ----
  variants: [VariantSchema],
  colors: [String],  // denormalised from variants (or the single `color`) for filters/facets
  sizes: [String],   // denormalised from variants (or the single `size`)

  // Rating distribution, index 0 = 1 star … index 4 = 5 stars (maintained by the reviews code)
  ratingCounts: { type: [Number], default: [0, 0, 0, 0, 0] },

  // Review / rating fields (aggregated)
  rating: { type: Number, min: 0, max: 5, default: 0 },
  reviewCount: { type: Number, min: 0, default: 0 },
  soldCount: { type: Number, min: 0, default: 0 },

  // Filtering fields
  lifeStage: { type: String, enum: ['puppy', 'kitten', 'adult', 'senior', ''], default: '' },
  material: { type: String, trim: true, default: '' },  // e.g., "Organic Cotton", "Leather"

  // Product attributes
  size: { type: String, trim: true },  // e.g., "Small", "Medium", "Large"
  color: { type: String, trim: true }, // e.g., "Red", "Blue", "Black"

  // Physical dimensions for Shiprocket shipping
  dimensions: {
    length: { type: Number, default: 10, min: 0 },  // cm
    breadth: { type: Number, default: 10, min: 0 }, // cm (width)
    height: { type: Number, default: 10, min: 0 },  // cm
    weight: { type: Number, default: 0.5, min: 0 }  // kg
  }
}, { timestamps: true });

/** "Cat Cat Accessories Cat Collars" built from the product's taxonomy names */
export const buildSearchText = async (petTypeId, categoryId, subcategoryId) => {
  const ids = [categoryId, subcategoryId].filter(Boolean);
  const [pet, cats] = await Promise.all([
    petTypeId ? PetType.findById(petTypeId).select('name').lean() : null,
    ids.length ? Category.find({ _id: { $in: ids } }).select('name').lean() : []
  ]);
  return [pet?.name, ...cats.map(c => c.name)].filter(Boolean).join(' ');
};

/**
 * Recompute searchText for products matching `filter` (used after a category/animal is renamed
 * and by the migration). Writes with the native driver so hooks/timestamps are skipped.
 */
ProductSchema.statics.rebuildSearchText = async function (filter = {}) {
  // only products already on the new structure (category is an ObjectId)
  const cursor = this.find({ $and: [filter, { category: { $type: 'objectId' } }] }).select('petType category subcategory').lean().cursor();
  let n = 0;
  for await (const p of cursor) {
    const searchText = await buildSearchText(p.petType, p.category, p.subcategory);
    await this.collection.updateOne({ _id: p._id }, { $set: { searchText } });
    n++;
  }
  return n;
};

ProductSchema.pre('save', async function (next) {
  try {
    // Generate slug for new products or when title changes
    if (this.isNew || this.isModified('title')) {
      const baseSlug = slugify(this.title, { lower: true, strict: true });
      this.slug = `${baseSlug}-${this._id.toString().slice(-6)}`;
    }
    // every new product gets a code (typed by the admin / the file, or generated)
    if (this.isNew && !this.productCode) this.productCode = await nextProductCode();
    // Variants: unique options + SKUs, auto SKU, and keep inventory/colors/sizes in step
    if (this.variants?.length) {
      const seenCombo = new Set();
      const seenSku = new Set();
      const base = this._id.toString().slice(-6).toUpperCase();
      for (const v of this.variants) {
        if (!v.color?.name && !v.size?.label) throw new Error('Each variant needs a colour and/or a size');
        const combo = `${(v.color?.name || '').toLowerCase()}|${(v.size?.label || '').toLowerCase()}`;
        if (seenCombo.has(combo)) throw new Error(`Duplicate variant: ${v.color?.name || ''} ${v.size?.label || ''}`.trim());
        seenCombo.add(combo);
        if (!v.sku) {
          const part = (t) => String(t || '').replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase();
          v.sku = ['VT', base, part(v.color?.name), part(v.size?.label)].filter(Boolean).join('-');
        }
        if (seenSku.has(v.sku)) throw new Error(`Duplicate SKU: ${v.sku}`);
        seenSku.add(v.sku);
      }
      const active = this.variants.filter((v) => v.isActive !== false);
      this.inventory = active.reduce((n, v) => n + (v.inventory || 0), 0);
      this.colors = [...new Set(active.map((v) => v.color?.name).filter(Boolean))];
      this.sizes = [...new Set(active.map((v) => v.size?.label).filter(Boolean))];
    } else {
      this.colors = this.color ? [this.color] : [];
      this.sizes = this.size ? [this.size] : [];
    }
    if (this.isNew || this.isModified('petType') || this.isModified('category') || this.isModified('subcategory')) {
      this.searchText = await buildSearchText(this.petType, this.category, this.subcategory);
    }
    next();
  } catch (err) {
    next(err);
  }
});

// Instance methods
ProductSchema.methods.isInStock = function () {
  return this.inventory > 0;
};

ProductSchema.methods.getPriceInRupees = function () {
  return (this.price / 100).toFixed(2);
};

ProductSchema.methods.reduceStock = function (quantity) {
  if (this.inventory < quantity) {
    throw new Error('Insufficient stock');
  }
  this.inventory -= quantity;
  return this.save();
};

ProductSchema.methods.hasEnoughStock = function (quantity) {
  return this.inventory >= quantity;
};

// Virtuals (also re-implemented in utils/productFormat.js for .lean() results)
ProductSchema.virtual('priceRupees').get(function () {
  return (this.price / 100).toFixed(2);
});
ProductSchema.virtual('inStock').get(function () {
  return this.inventory > 0;
});
ProductSchema.virtual('lowStock').get(function () {
  return this.inventory > 0 && this.inventory <= 5;
});
ProductSchema.virtual('discountPercent').get(function () {
  if (this.originalPrice && this.originalPrice > this.price) {
    return Math.round(((this.originalPrice - this.price) / this.originalPrice) * 100);
  }
  return 0;
});
ProductSchema.virtual('saveAmount').get(function () {
  return this.originalPrice > this.price ? this.originalPrice - this.price : 0;
});
// (not named "isNew": that is a reserved Mongoose document property)
ProductSchema.virtual('isNewArrival').get(function () {
  return !!this.createdAt && Date.now() - new Date(this.createdAt).getTime() < NEW_ARRIVAL_DAYS * 86400000;
});

ProductSchema.set('toJSON', { virtuals: true });
ProductSchema.set('toObject', { virtuals: true });

// Indexes
ProductSchema.index(
  { title: 'text', tags: 'text', searchText: 'text', description: 'text' },
  { name: 'product_text', weights: { title: 10, tags: 5, searchText: 4, description: 1 } }
);
ProductSchema.index({ petType: 1, category: 1, subcategory: 1 });
ProductSchema.index({ category: 1 });
ProductSchema.index({ subcategory: 1 });
ProductSchema.index({ price: 1 });
ProductSchema.index({ 'variants.sku': 1 }, { unique: true, sparse: true });
ProductSchema.index({ productCode: 1 }, { unique: true, sparse: true });
ProductSchema.index({ colors: 1 });
ProductSchema.index({ sizes: 1 });
ProductSchema.index({ lifeStage: 1 });
ProductSchema.index({ material: 1 });
ProductSchema.index({ isFeatured: -1, soldCount: -1 });
ProductSchema.index({ soldCount: -1 });
ProductSchema.index({ createdAt: -1 });

export { NEW_ARRIVAL_DAYS };
export default mongoose.model('Product', ProductSchema);
