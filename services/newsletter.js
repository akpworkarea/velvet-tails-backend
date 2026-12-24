import NewsletterSubscriber from '../models/NewsletterSubscriber.js';
import { sendMail } from './emailService.js';
import { newsletterConfirmEmail, newsletterWelcomeEmail, newsletterUnsubscribeEmail } from './mailTemplates.js';
import { signId, verifyId } from '../utils/signedToken.js';

export const CONFIRM_HOURS = 48;
export const RESEND_COOLDOWN_MS = 60 * 1000;

const frontend = () => process.env.FRONTEND_URL || 'http://localhost:5173';
const confirmKey = (id, exp) => `nl-confirm:${id}:${exp}`;
const unsubKey = (id) => `nl-unsub:${id}`;

export const verifyConfirmToken = (id, exp, token) => verifyId(confirmKey(id, exp), token);
export const verifyUnsubscribeToken = (id, token) => verifyId(unsubKey(id), token);
export const unsubscribeUrl = (id) => `${frontend()}/newsletter/unsubscribe?id=${id}&token=${signId(unsubKey(id))}`;
export const confirmUrl = (id, exp = Date.now() + CONFIRM_HOURS * 3600 * 1000) =>
    `${frontend()}/newsletter/confirm?id=${id}&exp=${exp}&token=${signId(confirmKey(id, exp))}`;

const devLog = (label, email, url) => {
    // development only: one-time links must never reach production logs
    if (process.env.NODE_ENV !== 'production') console.log(`\n[NEWSLETTER ${label} LINK FOR ${email}] ${url}\n`);
};

/**
 * Sends a link email unless one went out within the cooldown.
 * @returns {Promise<'sent'|'skipped'|'failed'>}
 */
const sendLink = async (sub, kind) => {
    const cutoff = new Date(Date.now() - RESEND_COOLDOWN_MS);
    // claim first, so a double click cannot send two emails
    const claim = await NewsletterSubscriber.updateOne(
        { _id: sub._id, $or: [{ lastEmailSentAt: null }, { lastEmailSentAt: { $lt: cutoff } }] },
        { $set: { lastEmailSentAt: new Date() } }
    );
    if (claim.modifiedCount !== 1) return 'skipped';

    const url = kind === 'confirm' ? confirmUrl(sub._id) : unsubscribeUrl(sub._id);
    devLog(kind.toUpperCase(), sub.email, url);
    const template = kind === 'confirm'
        ? newsletterConfirmEmail({ url, hours: CONFIRM_HOURS })
        : newsletterUnsubscribeEmail({ url });

    // sendMail reports failure by returning false
    if ((await sendMail({ to: sub.email, ...template })) === false) {
        await NewsletterSubscriber.updateOne({ _id: sub._id }, { $set: { lastEmailSentAt: null } });
        return 'failed';
    }
    return 'sent';
};

export const sendConfirmation = (sub) => sendLink(sub, 'confirm');
export const sendUnsubscribeLink = (sub) => sendLink(sub, 'unsubscribe');

/**
 * Marks a record subscribed and sends the welcome email exactly once per subscription.
 * A failed welcome email does not undo the subscription.
 */
export const activate = async (id) => {
    const sub = await NewsletterSubscriber.findOneAndUpdate(
        { _id: id, status: { $ne: 'subscribed' } },
        { $set: { status: 'subscribed', confirmedAt: new Date(), unsubscribedAt: null, lastEmailSentAt: null } },
        { new: true }
    );
    if (!sub) return false;
    const url = unsubscribeUrl(sub._id);
    devLog('UNSUBSCRIBE', sub.email, url);
    const sent = await sendMail({ to: sub.email, ...newsletterWelcomeEmail({ shopUrl: `${frontend()}/shop`, unsubscribeUrl: url }) });
    if (sent === false) console.error('Newsletter welcome email failed for subscriber', String(sub._id));
    return true;
};

export const markUnsubscribed = (filter) =>
    NewsletterSubscriber.findOneAndUpdate(
        filter,
        { $set: { status: 'unsubscribed', unsubscribedAt: new Date(), lastEmailSentAt: null } },
        { new: true }
    );

/** Finds the record for an email, creating a pending one if needed. */
export const findOrCreate = async (email, source) => {
    try {
        return await NewsletterSubscriber.findOneAndUpdate(
            { email },
            { $setOnInsert: { source, status: 'pending' } },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );
    } catch (err) {
        if (err?.code === 11000) return NewsletterSubscriber.findOne({ email }); // double-click race
        throw err;
    }
};
