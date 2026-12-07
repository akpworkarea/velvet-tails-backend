import mongoose from 'mongoose';
import slugify from 'slugify';

/**
 * A merchandising collection ("New Arrivals", "Sale / Offers", "Atelier Gift Sets", "Comfort & Rest"…).
 * Cross-animal and independent of the Animal > Category tree.
 *
 *  type 'rule'   : products are found by saved filters (rules), so the collection stays up to date by itself
 *  type 'manual' : an admin-ordered list of products (productIds)
 */
const ALLOWED_RULE_KEYS = ['pet', 'category', 'subcategory', 'group', 'badge', 'tag', 'lifeStage', 'material', 'size', 'color', 'minPrice', 'maxPrice', 'featured', 'availability'];

const CollectionSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  slug: { type: String, unique: true, lowercase: true, trim: true },
  description: { type: String, trim: true, maxlength: 500, default: '' },
  eyebrow: { type: String, trim: true, maxlength: 60, default: '' },       // "COLLECTION 01"
  image: { url: String, publicId: String },
  type: { type: String, enum: ['rule', 'manual'], default: 'rule' },
  rules: { type: mongoose.Schema.Types.Mixed, default: {} },                // same names as the /api/products query string
  productIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],   // manual collections, in display order
  badgeLabel: { type: String, trim: true, maxlength: 30, default: '' },     // "NEW", "Up to 30%"
  showInMenu: { type: Boolean, default: false },
  showOnHome: { type: Boolean, default: false },
  sortOrder: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
  startsAt: Date,                                                           // optional schedule (seasonal collections)
  endsAt: Date
}, { timestamps: true });

CollectionSchema.pre('validate', function (next) {
  if (!this.slug && this.name) this.slug = slugify(this.name, { lower: true, strict: true });
  next();
});

CollectionSchema.index({ isActive: 1, sortOrder: 1 });

export { ALLOWED_RULE_KEYS };
export default mongoose.model('Collection', CollectionSchema);
