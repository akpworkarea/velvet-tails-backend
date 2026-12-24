import mongoose from 'mongoose';

const schema = new mongoose.Schema(
    {
        subject: { type: String, required: true, trim: true, maxlength: 150 },
        message: { type: String, required: true, trim: true, maxlength: 10000 },
        // up to 6 pictures; `imageUrl` below is only read from records saved before this
        images: { type: [String], default: [] },
        imageLayout: { type: String, enum: ['stack', 'grid'], default: 'stack' },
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
