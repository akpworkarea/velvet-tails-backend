import mongoose from 'mongoose';

/** One wishlist per user: ordered list of product ids (oldest first). */
const WishlistSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  productIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }]
}, { timestamps: true });

export default mongoose.model('Wishlist', WishlistSchema);
