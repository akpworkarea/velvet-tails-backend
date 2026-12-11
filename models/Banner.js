import mongoose from 'mongoose';

export const PLACEMENTS = [
  'announcement',      // thin top bar: "Free shipping on orders over {freeShipping}"
  'hero',              // homepage hero
  'promo_carousel',    // "UP TO 30% OFF" slider under the trust strip
  'menu_promo',        // card inside the Shop mega menu ("Atelier Selection")
  'category_tile',     // homepage "Shop by category" tiles
  'home_banner'        // full-width strips ("Pamper Your Pet With Our New Arrivals")
];

const isSafeLink = (v) => !v || /^\/(?!\/)/.test(v) || /^https:\/\//i.test(v);

const BannerSchema = new mongoose.Schema({
  placement: { type: String, enum: PLACEMENTS, required: true },
  eyebrow: { type: String, trim: true, maxlength: 60, default: '' },         // "SPECIAL OFFER"
  title: { type: String, required: true, trim: true, maxlength: 160 },
  titleAccent: { type: String, trim: true, maxlength: 80, default: '' },      // hero only: words shown in the gold highlight block after the title
  subtitle: { type: String, trim: true, maxlength: 200, default: '' },
  body: { type: String, trim: true, maxlength: 500, default: '' },
  ctaLabel: { type: String, trim: true, maxlength: 40, default: '' },
  ctaUrl: { type: String, trim: true, maxlength: 300, default: '', validate: { validator: isSafeLink, message: 'Link must be a site path like /cats or an https:// URL' } },
  image: { url: String, publicId: String },
  imageAlt: { type: String, trim: true, maxlength: 140, default: '' },
  sortOrder: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
  startsAt: Date,
  endsAt: Date
}, { timestamps: true });

BannerSchema.index({ placement: 1, isActive: 1, sortOrder: 1 });

export default mongoose.model('Banner', BannerSchema);
