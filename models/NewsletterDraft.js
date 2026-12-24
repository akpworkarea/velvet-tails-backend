import mongoose from 'mongoose';

/** An unfinished newsletter. Saved as the admin types, so nothing is required. */
const schema = new mongoose.Schema(
    {
        subject: { type: String, default: '', maxlength: 150 },
        message: { type: String, default: '', maxlength: 10000 },
        // up to 6 pictures; `imageUrl` below is only read from records saved before this
        images: { type: [String], default: [] },
        imageLayout: { type: String, enum: ['stack', 'grid'], default: 'stack' },
        imageBanner: { type: Boolean, default: true },
        imageUrl: { type: String, default: '', maxlength: 2000 },
        buttonText: { type: String, default: '', maxlength: 40 },
        buttonUrl: { type: String, default: '', maxlength: 2000 },
    },
    { timestamps: true }
);
schema.index({ updatedAt: -1 });

export default mongoose.model('NewsletterDraft', schema);
