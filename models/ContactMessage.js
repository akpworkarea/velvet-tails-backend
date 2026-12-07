import mongoose from 'mongoose';

export const TOPICS = ['order', 'shipping', 'returns', 'product', 'sizing', 'other'];

const ContactMessageSchema = new mongoose.Schema({
  reference: { type: String, unique: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  email: { type: String, required: true, lowercase: true, trim: true, match: [/^\S+@\S+\.\S+$/, 'Invalid email address'] },
  phone: { type: String, trim: true, maxlength: 20, default: '' },
  topic: { type: String, enum: TOPICS, default: 'other' },
  orderNumber: { type: String, trim: true, uppercase: true, maxlength: 30, default: '' },
  message: { type: String, required: true, trim: true, minlength: 10, maxlength: 3000 },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  status: { type: String, enum: ['new', 'read', 'resolved'], default: 'new' },
  adminNote: { type: String, trim: true, maxlength: 2000, default: '' }
}, { timestamps: true });

ContactMessageSchema.pre('validate', function (next) {
  if (!this.reference) this.reference = `VT-C-${this._id.toString().slice(-6).toUpperCase()}`;
  next();
});
ContactMessageSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model('ContactMessage', ContactMessageSchema);
