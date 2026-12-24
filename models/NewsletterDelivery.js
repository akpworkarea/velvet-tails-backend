import mongoose from 'mongoose';

/** One row per campaign per subscriber, so nobody gets the same newsletter twice. */
const schema = new mongoose.Schema({
    campaign: { type: mongoose.Schema.Types.ObjectId, ref: 'NewsletterCampaign', required: true },
    subscriber: { type: mongoose.Schema.Types.ObjectId, ref: 'NewsletterSubscriber', required: true },
    status: { type: String, enum: ['queued', 'sending', 'sent', 'failed', 'skipped'], default: 'queued' },
    // when the attempt was made; drives the 24 hour limit
    sentAt: { type: Date, default: null },
    error: { type: String, default: '' },
});
schema.index({ campaign: 1, subscriber: 1 }, { unique: true });
schema.index({ campaign: 1, status: 1 });
schema.index({ status: 1, sentAt: 1 });

export default mongoose.model('NewsletterDelivery', schema);
