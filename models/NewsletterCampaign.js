import mongoose from 'mongoose';

const schema = new mongoose.Schema(
    {
        subject: { type: String, required: true, trim: true, maxlength: 150 },
        message: { type: String, required: true, trim: true, maxlength: 10000 },
        // pictures: a banner, a group, and "![](url)" lines in the message (10 in total).
        // `imageUrl`, `imageBanner` and layout "grid" are only read from older records.
        bannerUrl: { type: String, default: '' },
        bannerShape: { type: String, enum: ['2:1', '3:1', 'original'], default: '2:1' },
        images: { type: [String], default: [] },
        imageLayout: { type: String, enum: ['stack', 'two', 'three', 'onetwo', 'grid'], default: 'stack' },
        imageBanner: { type: Boolean, default: true },
        imageUrl: { type: String, default: '' },
        buttonText: { type: String, default: '', maxlength: 40 },
        buttonUrl: { type: String, default: '' },
        status: { type: String, enum: ['sending', 'sent', 'stopped'], default: 'sending' },
        total: { type: Number, default: 0 },
        // set while the mail server is refusing us; sending resumes after retryAt
        retryAt: { type: Date, default: null },
        pausedReason: { type: String, default: '' },
        finishedAt: { type: Date, default: null },
    },
    { timestamps: true }
);
schema.index({ status: 1, createdAt: 1 });

export default mongoose.model('NewsletterCampaign', schema);
