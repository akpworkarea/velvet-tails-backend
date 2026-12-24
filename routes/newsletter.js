// backend/routes/newsletter.js  (mounted at /api/newsletter)
import express from 'express';
import NewsletterSubscriber from '../models/NewsletterSubscriber.js';
import { authenticate } from '../middleware/auth.js';
import { newsletterLimiter } from '../middleware/rateLimiter.js';
import {
  activate, findOrCreate, markUnsubscribed, sendConfirmation, sendUnsubscribeLink,
  verifyConfirmToken, verifyUnsubscribeToken
} from '../services/newsletter.js';

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const cleanEmail = (v) => String(v || '').trim().toLowerCase();
const cleanSource = (v) => String(v || 'storefront').slice(0, 40);
const validEmail = (e) => EMAIL_RE.test(e) && e.length <= 254;
const SEND_FAILED = 'We could not send the email. Please try again in a moment.';

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error('Newsletter error:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
};

/* ---------- guests (no login): confirmation by email ---------- */
router.post('/subscribe', newsletterLimiter, handle(async (req, res) => {
  const { email, website, source } = req.body || {};
  if (website) return res.json({ ok: true, status: 'check_inbox' }); // honeypot

  const e = cleanEmail(email);
  if (!validEmail(e)) return res.status(400).json({ error: 'Please enter a valid email address' });

  const sub = await findOrCreate(e, cleanSource(source));
  if (sub.status === 'subscribed') return res.json({ ok: true, status: 'already_subscribed' });
  if (sub.status === 'unsubscribed') {
    await NewsletterSubscriber.updateOne(
      { _id: sub._id },
      { $set: { status: 'pending', source: cleanSource(source), lastEmailSentAt: null } }
    );
  }
  const result = await sendConfirmation(sub);
  if (result === 'failed') return res.status(502).json({ error: SEND_FAILED });
  return res.json({ ok: true, status: 'check_inbox', resent: result === 'sent' });
}));

router.post('/confirm', handle(async (req, res) => {
  const { id, exp, token } = req.body || {};
  const invalid = () => res.status(400).json({ error: 'This link is not valid. Please subscribe again.' });
  if (!isId(id) || !verifyConfirmToken(id, exp, token)) return invalid();

  const sub = await NewsletterSubscriber.findById(id);
  if (!sub) return invalid();
  if (sub.status === 'subscribed') return res.json({ ok: true, already: true });
  // an old confirm link must not undo a later unsubscribe
  if (sub.status === 'unsubscribed') return invalid();
  if (!(Number(exp) > Date.now())) {
    return res.status(410).json({ error: 'This link has expired. Please subscribe again.' });
  }
  await activate(sub._id);
  return res.json({ ok: true, already: false });
}));

router.post('/unsubscribe', handle(async (req, res) => {
  const { id, token } = req.body || {};
  if (!isId(id) || !verifyUnsubscribeToken(id, token)) {
    return res.status(400).json({ error: 'This link is not valid.' });
  }
  await markUnsubscribed({ _id: id });
  return res.json({ ok: true });
}));

// "I lost the email": always the same answer, so it says nothing about who is on the list
router.post('/unsubscribe-request', newsletterLimiter, handle(async (req, res) => {
  const e = cleanEmail(req.body?.email);
  if (!validEmail(e)) return res.status(400).json({ error: 'Please enter a valid email address' });
  const sub = await NewsletterSubscriber.findOne({ email: e, status: 'subscribed' });
  if (sub && (await sendUnsubscribeLink(sub)) === 'failed') console.error('Unsubscribe link email failed for', String(sub._id));
  return res.json({ ok: true });
}));

// the inbox app's own unsubscribe button (List-Unsubscribe header)
router.post('/one-click', handle(async (req, res) => {
  const { id, token } = req.query;
  if (!isId(id) || !verifyUnsubscribeToken(id, token)) return res.status(400).json({ error: 'This link is not valid.' });
  await markUnsubscribed({ _id: id });
  return res.json({ ok: true });
}));

/* ---------- logged in: account email only, no confirmation ----------
 * `authenticate` (not optional) so an expired token is refreshed instead of being treated as a guest. */
router.get('/me', authenticate, handle(async (req, res) => {
  const sub = await NewsletterSubscriber.findOne({ email: cleanEmail(req.user.email) }).lean();
  const status = !sub ? 'none' : ['subscribed', 'unsubscribed'].includes(sub.status) ? sub.status : 'pending';
  res.json({ email: req.user.email, status });
}));

router.post('/me/subscribe', authenticate, handle(async (req, res) => {
  const sub = await findOrCreate(cleanEmail(req.user.email), cleanSource(req.body?.source));
  await activate(sub._id);
  res.json({ ok: true, status: 'subscribed' });
}));

router.post('/me/unsubscribe', authenticate, handle(async (req, res) => {
  await markUnsubscribed({ email: cleanEmail(req.user.email) });
  res.json({ ok: true, status: 'unsubscribed' });
}));

export default router;
