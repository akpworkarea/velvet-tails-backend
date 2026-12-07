import mongoose from 'mongoose';
import slugify from 'slugify';

/**
 * Two-level category tree that always belongs to ONE animal:
 *
 *   PetType (Cat)
 *     └─ Category (parent = null)        e.g. "Cat Accessories"
 *          └─ Category (parent = above)  e.g. "Cat Collars"  (subcategory)
 *
 * Max depth is 2 (enforced in the admin routes). Slugs are unique per animal,
 * so "toys" can exist under both Dogs and Cats.
 */
const CategorySchema = new mongoose.Schema({
  petType: { type: mongoose.Schema.Types.ObjectId, ref: 'PetType', required: true, index: true },
  parent: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null, index: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  slug: { type: String, lowercase: true, trim: true },
  description: { type: String, trim: true, maxlength: 500, default: '' },
  image: {
    url: String,
    publicId: String
  },
  // Optional cross-animal grouping key (e.g. "toys") so the "Shop All" page can show one "Toys" pill
  // that covers Dog Toys + Cat Toys.
  group: { type: String, lowercase: true, trim: true, default: '' },
  sortOrder: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

CategorySchema.pre('validate', function (next) {
  if (!this.slug && this.name) {
    this.slug = slugify(this.name, { lower: true, strict: true });
  }
  next();
});

CategorySchema.index({ petType: 1, slug: 1 }, { unique: true });
CategorySchema.index({ petType: 1, parent: 1, sortOrder: 1 });
CategorySchema.index({ group: 1 });

export default mongoose.model('Category', CategorySchema);
