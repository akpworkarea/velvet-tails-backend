import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const AddressSchema = new mongoose.Schema({
  label: { type: String, trim: true, maxlength: 30, default: 'Home' },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  phone: { type: String, required: true, trim: true },
  street: { type: String, required: true, trim: true, maxlength: 200 },
  city: { type: String, required: true, trim: true, maxlength: 60 },
  state: { type: String, required: true, trim: true, maxlength: 60 },
  pincode: { type: String, required: true, trim: true },
  country: { type: String, trim: true, default: 'India' },
  isDefault: { type: Boolean, default: false }
}, { timestamps: true });

const UserSchema = new mongoose.Schema({
  name: {
    type: String,
    trim: true,
    minlength: 2,
    maxlength: 50
  },
  email: { type: String, unique: true, required: true, lowercase: true, trim: true, match: [/^\S+@\S+\.\S+$/, 'Invalid email address'], },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  phone: { type: String, trim: true, default: '' },
  addresses: [AddressSchema],
  // Password reset (only the SHA-256 of the emailed token is stored) and session invalidation
  passwordReset: { type: new mongoose.Schema({ tokenHash: String, expiresAt: Date }, { _id: false }), select: false },
  passwordChangedAt: Date,                         // informational
  tokenVersion: { type: Number, default: 0 }       // bumped on password change/reset: tokens carrying an older number stop working

}, { timestamps: true });


UserSchema.pre('save', async function (next) {
  // Only hash if password is NEW or MODIFIED, and not already hashed
  if (!this.isModified('passwordHash') || this.passwordHash.startsWith('$2')) {
    return next();
  }
  this.passwordHash = await bcrypt.hash(this.passwordHash, 10);
  next();
});


// Method to compare password with hash
UserSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.passwordHash);
};


// Override toJSON to exclude sensitive fields from API responses
UserSchema.methods.toJSON = function () {
  const user = this.toObject();
  delete user.passwordHash;
  delete user.passwordReset;
  delete user.__v;
  return user;
};

export default mongoose.model('User', UserSchema);


