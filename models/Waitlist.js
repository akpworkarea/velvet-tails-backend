import mongoose from 'mongoose';

/** "Notify me when it's back": one entry per (product, option, email). */
const WaitlistSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  variantId: { type: mongoose.Schema.Types.ObjectId, default: null },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  email: { type: String, required: true, lowercase: true, trim: true, match: [/^\S+@\S+\.\S+$/, 'Invalid email address'] },
  notifiedAt: { type: Date, default: null }
}, { timestamps: true });

WaitlistSchema.index({ productId: 1, variantId: 1, email: 1 }, { unique: true });
WaitlistSchema.index({ notifiedAt: 1, createdAt: 1 });
WaitlistSchema.index({ userId: 1 });

export default mongoose.model('Waitlist', WaitlistSchema);
