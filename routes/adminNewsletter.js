// backend/routes/adminNewsletter.js  (mounted at /api/admin/newsletter, admin only)
import express from 'express';
import NewsletterSubscriber from '../models/NewsletterSubscriber.js';
import User from '../models/User.js';
import { markUnsubscribed, sendConfirmation } from '../services/newsletter.js';
import campaigns from './adminNewsletterCampaigns.js';

const router = express.Router();
const BATCH = 50;
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const PENDING = { $nin: ['subscribed', 'unsubscribed'] };
const NEVER_EMAILED = { status: PENDING, lastEmailSentAt: null };
const statusOf = (s) => (['subscribed', 'unsubscribed'].includes(s) ? s : 'pending');

const buildFilter = ({ status, q }) => {
  const filter = {};
  if (status === 'pending') filter.status = PENDING;
  else if (status === 'subscribed' || status === 'unsubscribed') filter.status = status;
  const term = String(q || '').trim().toLowerCase().slice(0, 100);
  if (term) filter.email = { $regex: term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') };
  return filter;
};

/** Adds the account name when the email belongs to a registered user. */
const present = async (rows) => {
  const users = await User.find({ email: { $in: rows.map((r) => r.email) } }).select('name email').lean();
  const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));
  return rows.map((r) => ({
    id: r._id,
    email: r.email,
    status: statusOf(r.status),
    source: r.source,
    createdAt: r.createdAt,
    confirmedAt: r.confirmedAt || null,
    unsubscribedAt: r.unsubscribedAt || null,
    account: byEmail.has(r.email) ? { name: byEmail.get(r.email).name } : null
  }));
};

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error('Admin newsletter error:', err);
    res.status(500).json({ error: 'Newsletter request failed' });
  }
};

router.use(campaigns);

router.get('/', handle(async (req, res) => {
  const filter = buildFilter(req.query);
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const [rows, total, subscribed, unsubscribed, all, unasked] = await Promise.all([
    NewsletterSubscriber.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    NewsletterSubscriber.countDocuments(filter),
    NewsletterSubscriber.countDocuments({ status: 'subscribed' }),
    NewsletterSubscriber.countDocuments({ status: 'unsubscribed' }),
    NewsletterSubscriber.countDocuments({}),
    NewsletterSubscriber.countDocuments(NEVER_EMAILED)
  ]);
  res.json({
    subscribers: await present(rows),
    total, page, totalPages: Math.max(Math.ceil(total / limit), 1),
    counts: { subscribed, unsubscribed, pending: all - subscribed - unsubscribed },
    unasked
  });
}));

// CSV; subscribed only unless another status is asked for
router.get('/export', handle(async (req, res) => {
  const status = req.query.status || 'subscribed';
  const rows = await present(await NewsletterSubscriber.find(buildFilter({ status, q: req.query.q })).sort({ createdAt: -1 }).lean());
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
    return `"${s.replace(/"/g, '""')}"`;
  };
  const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
  const lines = [['email', 'status', 'type', 'account_name', 'signed_up_from', 'signed_up_on', 'confirmed_on']];
  rows.forEach((r) => lines.push([r.email, r.status, r.account ? 'account' : 'guest', r.account?.name, r.source, day(r.createdAt), day(r.confirmedAt)]));
  res.type('text/csv').attachment('newsletter-subscribers.csv').send(lines.map((l) => l.map(cell).join(',')).join('\r\n'));
}));

// Emails a confirm link to addresses that never got one (signups from before double opt-in), in batches
router.post('/ask-existing', handle(async (req, res) => {
  const rows = await NewsletterSubscriber.find(NEVER_EMAILED).sort({ createdAt: 1 }).limit(BATCH);
  let sent = 0;
  let failed = 0;
  for (const sub of rows) {
    const result = await sendConfirmation(sub);
    if (result === 'sent') sent++;
    if (result === 'failed') {
      failed++;
      if (!sent) break; // mail is down: do not work through the whole batch
    }
  }
  res.json({ sent, failed, remaining: await NewsletterSubscriber.countDocuments(NEVER_EMAILED) });
}));

router.post('/:id/resend', handle(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const sub = await NewsletterSubscriber.findById(req.params.id);
  if (!sub) return res.status(404).json({ error: 'Subscriber not found' });
  if (statusOf(sub.status) !== 'pending') return res.status(409).json({ error: 'Only pending signups can be sent a confirmation' });
  const result = await sendConfirmation(sub);
  if (result === 'failed') return res.status(502).json({ error: 'The email could not be sent' });
  if (result === 'skipped') return res.status(429).json({ error: 'An email was just sent. Please wait a minute.' });
  res.json({ ok: true });
}));

router.post('/:id/unsubscribe', handle(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  if (!(await markUnsubscribed({ _id: req.params.id }))) return res.status(404).json({ error: 'Subscriber not found' });
  res.json({ ok: true });
}));

router.delete('/:id', handle(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  if (!(await NewsletterSubscriber.findByIdAndDelete(req.params.id))) return res.status(404).json({ error: 'Subscriber not found' });
  res.json({ ok: true });
}));

export default router;
