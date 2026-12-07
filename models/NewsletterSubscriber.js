// backend/models/NewsletterSubscriber.js
import mongoose from 'mongoose';

const schema = new mongoose.Schema(
    {
        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
            maxlength: 254,
        },
        source: {
            type: String,
            default: 'storefront',
            maxlength: 40,
        },
    },
    { timestamps: true }
);

export default mongoose.model('NewsletterSubscriber', schema);