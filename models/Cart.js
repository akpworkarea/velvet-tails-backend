import mongoose from 'mongoose';

/**
 * One cart per user. Guests keep their cart in the browser and call POST /api/cart/merge after login.
 * Lines store only references + choices; prices/stock are always re-read live when the cart is viewed.
 */
const CartItemSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  variantId: { type: mongoose.Schema.Types.ObjectId, default: null },
  qty: { type: Number, required: true, min: 1, validate: Number.isInteger },
  personalization: { lines: [String] },
  savedForLater: { type: Boolean, default: false },
  addedAt: { type: Date, default: Date.now }
});

const CartSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  items: [CartItemSchema],
  discountCode: { type: String, uppercase: true, trim: true }
}, { timestamps: true });

export default mongoose.model('Cart', CartSchema);
