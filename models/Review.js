import mongoose from 'mongoose';

const ReviewSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },     // the purchase that made it "verified"
  rating: { type: Number, required: true, min: 1, max: 5, validate: { validator: Number.isInteger, message: 'Rating must be a whole number 1-5' } },
  title: { type: String, trim: true, maxlength: 100, default: '' },
  body: { type: String, required: true, trim: true, minlength: 10, maxlength: 2000 },
  petName: { type: String, trim: true, maxlength: 40, default: '' },
  petBreed: { type: String, trim: true, maxlength: 60, default: '' },
  variantLabel: { type: String, trim: true, maxlength: 120, default: '' }, // e.g. "Royal Purple" shown under the reviewer
  verified: { type: Boolean, default: false },
  status: { type: String, enum: ['approved', 'pending', 'rejected'], default: 'approved' }
}, { timestamps: true });

ReviewSchema.index({ productId: 1, userId: 1 }, { unique: true });          // one review per user per product
ReviewSchema.index({ productId: 1, status: 1, createdAt: -1 });
ReviewSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model('Review', ReviewSchema);
