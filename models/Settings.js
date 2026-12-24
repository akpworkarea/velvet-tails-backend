import mongoose from 'mongoose';

/**
 * Store-wide settings (singleton document).
 * Amounts are integer paise. Defaults are placeholders: set real values from
 * PUT /api/admin/settings.
 */
const SettingsSchema = new mongoose.Schema({
  freeShippingThreshold: { type: Number, default: 99900, min: 0, validate: Number.isInteger }, // order total (after discount) at/above which shipping is free
  flatShippingRate: { type: Number, default: 9900, min: 0, validate: Number.isInteger },       // charged below the threshold
  maxQtyPerItem: { type: Number, default: 10, min: 1 },
  dispatchCutoffHour: { type: Number, default: 14, min: 0, max: 23 },                           // used later for "order within X hrs" messaging
  deliveryDaysMin: { type: Number, default: 3, min: 0 },
  deliveryDaysMax: { type: Number, default: 5, min: 0 },
  timezone: { type: String, default: 'Asia/Kolkata' },                                           // for the "order within X hrs" cutoff
  maxCartLines: { type: Number, default: 40, min: 1 },
  reviewsRequirePurchase: { type: Boolean, default: true },                                      // only delivered-order buyers may review
  reviewsAutoApprove: { type: Boolean, default: true },
  // newsletter emails per rolling 24 hours; 0 pauses sending
  newsletterDailyLimit: { type: Number, default: 300, min: 0, validate: Number.isInteger },
  popularSearches: [{ type: String, trim: true, maxlength: 40 }]                                 // admin-pinned "Popular searches" (shown before the automatic ones)                                           // false = every review waits for admin approval
}, { timestamps: true });

SettingsSchema.statics.get = async function () {
  return this.findOneAndUpdate({}, {}, { upsert: true, new: true, setDefaultsOnInsert: true });
};

export default mongoose.model('Settings', SettingsSchema);
