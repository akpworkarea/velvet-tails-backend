import mongoose from 'mongoose';

/** An unfinished newsletter. Saved as the admin types, so nothing is required. */
const schema = new mongoose.Schema(
    {
        subject: { type: String, default: '', maxlength: 150 },
        message: { type: String, default: '', maxlength: 10000 },
        // pictures: a banner, a group, and "![](url)" lines in the message (10 in total).
        // `imageUrl`, `imageBanner` and layout "grid" are only read from older records.
        bannerUrl: { type: String, default: '' },
        bannerShape: { type: String, enum: ['2:1', '3:1', 'original'], default: '2:1' },
        images: { type: [String], default: [] },
        imageLayout: { type: String, enum: ['stack', 'two', 'three', 'onetwo', 'grid'], default: 'stack' },
        imageBanner: { type: Boolean, default: true },
        imageUrl: { type: String, default: '', maxlength: 2000 },
        buttonText: { type: String, default: '', maxlength: 40 },
        buttonUrl: { type: String, default: '', maxlength: 2000 },
    },
    { timestamps: true }
);
schema.index({ updatedAt: -1 });

export default mongoose.model('NewsletterDraft', schema);
