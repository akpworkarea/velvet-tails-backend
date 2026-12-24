// Background sending of newsletter campaigns, within the daily limit from Store settings.
import NewsletterCampaign from '../models/NewsletterCampaign.js';
import NewsletterDelivery from '../models/NewsletterDelivery.js';
import NewsletterSubscriber from '../models/NewsletterSubscriber.js';
import Settings from '../models/Settings.js';
import { sendBulkMail } from './emailService.js';
import { newsletterCampaignEmail } from './mailTemplates.js';
import { unsubscribeUrl } from './newsletter.js';
import { signId } from '../utils/signedToken.js';

const BATCH = 20;
const RETRY_MS = 30 * 60 * 1000;
const STALE_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const delay = () => new Promise((r) => setTimeout(r, Number(process.env.NEWSLETTER_SEND_DELAY_MS ?? 1000)));

export const dailyUsage = async () => {
    const limit = (await Settings.get()).newsletterDailyLimit;
    const used = await NewsletterDelivery.countDocuments({
        status: { $in: ['sent', 'sending'] },
        sentAt: { $gte: new Date(Date.now() - DAY_MS) },
    });
    return { limit, used, remaining: Math.max(limit - used, 0) };
};

export const buildMail = (campaign, subscriberId, email) => {
    const id = String(subscriberId);
    const link = unsubscribeUrl(id);
    const api = process.env.BACKEND_URL;
    return {
        to: email,
        ...newsletterCampaignEmail({ ...campaign, unsubscribeUrl: link }),
        // lets inbox apps show their own "Unsubscribe" button
        ...(api && {
            headers: {
                'List-Unsubscribe': `<${api}/api/newsletter/one-click?id=${id}&token=${signId(`nl-unsub:${id}`)}>`,
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            },
        }),
    };
};

/** True only when the server rejected this one address. Limits, login and network errors are not that. */
const badRecipient = (err) =>
    err?.command === 'RCPT TO' && err?.responseCode >= 500 && !/5\.4\.5|5\.7\.|limit|quota/i.test(err.response || err.message);

const finishIfDone = async (campaignId) => {
    if (await NewsletterDelivery.exists({ campaign: campaignId, status: { $in: ['queued', 'sending'] } })) return false;
    await NewsletterCampaign.updateOne(
        { _id: campaignId, status: 'sending' },
        { $set: { status: 'sent', finishedAt: new Date(), retryAt: null, pausedReason: '' } }
    );
    return true;
};

let running = false;

export const processQueue = async ({ send = sendBulkMail } = {}) => {
    if (running) return;
    running = true;
    try {
        // a restart mid-send leaves rows in 'sending'. They may have gone out, so never send them again.
        await NewsletterDelivery.updateMany(
            { status: 'sending', sentAt: { $lt: new Date(Date.now() - STALE_MS) } },
            { $set: { status: 'failed', error: 'Interrupted by a restart' } }
        );

        for (let attempts = 0; attempts < BATCH; ) {
            const campaign = await NewsletterCampaign.findOne({ status: 'sending' }).sort({ createdAt: 1 }).lean();
            if (!campaign || (campaign.retryAt && campaign.retryAt > new Date())) break;
            if ((await dailyUsage()).remaining === 0) break;

            const row = await NewsletterDelivery.findOneAndUpdate(
                { campaign: campaign._id, status: 'queued' },
                { $set: { status: 'sending', sentAt: new Date() } },
                { new: true }
            );
            if (!row) {
                if (await finishIfDone(campaign._id)) continue;
                break;
            }

            const sub = await NewsletterSubscriber.findById(row.subscriber).lean();
            if (sub?.status !== 'subscribed') {
                await NewsletterDelivery.updateOne({ _id: row._id }, { $set: { status: 'skipped', sentAt: null } });
                await finishIfDone(campaign._id);
                continue;
            }

            attempts++;
            try {
                await send(buildMail(campaign, sub._id, sub.email));
                await NewsletterDelivery.updateOne({ _id: row._id }, { $set: { status: 'sent' } });
                await NewsletterCampaign.updateOne({ _id: campaign._id }, { $set: { retryAt: null, pausedReason: '' } });
            } catch (err) {
                const message = String(err?.message || err).slice(0, 200);
                console.error('Newsletter send failed:', message);
                if (!badRecipient(err)) {
                    await NewsletterDelivery.updateOne({ _id: row._id }, { $set: { status: 'queued', sentAt: null } });
                    await NewsletterCampaign.updateOne(
                        { _id: campaign._id },
                        { $set: { retryAt: new Date(Date.now() + RETRY_MS), pausedReason: message } }
                    );
                    break;
                }
                await NewsletterDelivery.updateOne({ _id: row._id }, { $set: { status: 'failed', sentAt: null, error: message } });
            }
            await finishIfDone(campaign._id);
            await delay();
        }
    } finally {
        running = false;
    }
};

export const kickQueue = () => {
    if (process.env.NEWSLETTER_WORKER === 'off') return;
    setImmediate(() => processQueue().catch((e) => console.error('Newsletter queue error:', e)));
};
