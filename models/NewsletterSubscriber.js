// backend/models/NewsletterSubscriber.js
import mongoose from 'mongoose';

/**
 * One record per email. Records saved before double opt-in have no `status` in the database:
 * treat anything that is not 'subscribed' or 'unsubscribed' as pending.
 */
const schema = new mongoose.Schema(
    {
        email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
        status: { type: String, enum: ['pending', 'subscribed', 'unsubscribed'], default: 'pending' },
        source: { type: String, default: 'storefront', maxlength: 40 },
        confirmedAt: { type: Date, default: null },
        unsubscribedAt: { type: Date, default: null },
        // last confirm / unsubscribe-link email, used for the resend cooldown
        lastEmailSentAt: { type: Date, default: null },
    },
    { timestamps: true }
);

schema.index({ status: 1, createdAt: -1 });

export default mongoose.model('NewsletterSubscriber', schema);
