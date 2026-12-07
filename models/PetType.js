import mongoose from 'mongoose';
import slugify from 'slugify';

/**
 * Top level of the catalog: the animal (Dog, Cat, ...).
 * Admin-managed. Drives the mega menu columns and the /dogs, /cats landing pages.
 */
const PetTypeSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 40 },
  slug: { type: String, unique: true, lowercase: true, trim: true },
  description: { type: String, trim: true, maxlength: 500, default: '' },
  image: {
    url: String,
    publicId: String
  },
  sortOrder: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

PetTypeSchema.pre('validate', function (next) {
  if (!this.slug && this.name) {
    this.slug = slugify(this.name, { lower: true, strict: true });
  }
  next();
});

PetTypeSchema.index({ sortOrder: 1, name: 1 });

export default mongoose.model('PetType', PetTypeSchema);
