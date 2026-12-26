// Write, test, send and history. Mounted inside /api/admin/newsletter (admin only).
import express from 'express';
import NewsletterCampaign from '../models/NewsletterCampaign.js';
import Product from '../models/Product.js';
import NewsletterDraft from '../models/NewsletterDraft.js';
import NewsletterDelivery from '../models/NewsletterDelivery.js';
import NewsletterSubscriber from '../models/NewsletterSubscriber.js';
import { uploadBanner } from '../middleware/upload.js';
import { sendBulkMail } from '../services/emailService.js';
import { newsletterCampaignEmail, normalizePictures } from '../services/mailTemplates.js';
import { dailyUsage, kickQueue } from '../services/newsletterSender.js';

const router = express.Router();
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error('Newsletter campaign error:', err);
    res.status(500).json({ error: 'Newsletter request failed' });
  }
};

const MAX_IMAGES = 10;
const isUrl = (v) => /^https?:\/\/\S+$/i.test(v) && v.length <= 2000;
const inlineImages = (message) => [...String(message).matchAll(/^!\[\]\(([^\s)]*)\)$/gm)].map((m) => m[1]);
const pictureContent = (body = {}) => ({ ...normalizePictures(body), imageUrl: '' });

/** @returns {{ error: string } | { data: object }} */
const readContent = (body = {}) => {
  const text = (k) => String(body[k] ?? '').trim();
  const data = {
    subject: text('subject'), message: text('message'), ...pictureContent(body),
    buttonText: text('buttonText'), buttonUrl: text('buttonUrl')
  };
  if (!data.subject || data.subject.length > 150) return { error: 'Enter a subject (up to 150 characters)' };
  if (!data.message || data.message.length > 10000) return { error: 'Enter a message (up to 10,000 characters)' };
  const all = [data.bannerUrl, ...data.images, ...inlineImages(data.message)].filter(Boolean);
  if (all.length > MAX_IMAGES) return { error: `Up to ${MAX_IMAGES} pictures in one newsletter` };
  if (!all.every(isUrl)) return { error: 'Each picture must be a web address' };
  if (!data.buttonText !== !data.buttonUrl) return { error: 'A button needs both text and a link' };
  if (data.buttonText.length > 40) return { error: 'Button text: up to 40 characters' };
  if (data.buttonUrl && !/^https?:\/\/\S+$/i.test(data.buttonUrl)) return { error: 'The button link must start with http:// or https://' };
  return { data };
};

/* ---------- drafts ---------- */
const DRAFT_FIELDS = ['subject', 'message', 'buttonText', 'buttonUrl'];
const draftContent = (body = {}) => {
  const texts = Object.fromEntries(DRAFT_FIELDS.map((k) => {
    const max = NewsletterDraft.schema.path(k).options.maxlength;
    return [k, String(body[k] ?? '').slice(0, max)];
  }));
  const picture = pictureContent(body);
  return {
    ...texts, ...picture,
    bannerUrl: picture.bannerUrl.slice(0, 2000),
    images: picture.images.filter((v) => v.length <= 2000).slice(0, MAX_IMAGES)
  };
};
const presentDraft = (d) => ({ id: d._id, ...draftContent(d), updatedAt: d.updatedAt });

router.get('/drafts', handle(async (req, res) => {
  const rows = await NewsletterDraft.find().sort({ updatedAt: -1 }).limit(100).lean();
  res.json({ drafts: rows.map(presentDraft) });
}));

router.post('/drafts', handle(async (req, res) => {
  const draft = await NewsletterDraft.create(draftContent(req.body));
  res.status(201).json({ draft: presentDraft(draft) });
}));

router.put('/drafts/:id', handle(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const draft = await NewsletterDraft.findByIdAndUpdate(req.params.id, draftContent(req.body), { new: true });
  if (!draft) return res.status(404).json({ error: 'Draft not found' });
  res.json({ draft: presentDraft(draft) });
}));

router.delete('/drafts/:id', handle(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  if (!(await NewsletterDraft.findByIdAndDelete(req.params.id))) return res.status(404).json({ error: 'Draft not found' });
  res.json({ ok: true });
}));

// products for the link box: matches part of a word, unlike the store's text search
router.get('/products', handle(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 60);
  const filter = { isActive: { $ne: false } };
  if (q) filter.title = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const rows = await Product.find(filter).sort({ title: 1 }).limit(8).select('title slug').lean();
  res.json({ items: rows.map((p) => ({ id: p._id, title: p.title, slug: p.slug })) });
}));

router.get('/quota', handle(async (req, res) => {
  const [usage, subscribed] = await Promise.all([dailyUsage(), NewsletterSubscriber.countDocuments({ status: 'subscribed' })]);
  res.json({ ...usage, subscribed });
}));

// live preview: must also work while the newsletter is half written
router.post('/preview', handle(async (req, res) => {
  const data = draftContent(req.body);
  data.subject = data.subject || 'Your subject';
  data.images = data.images.filter(isUrl);
  if (!isUrl(data.bannerUrl)) data.bannerUrl = '';
  if (!isUrl(data.buttonUrl)) data.buttonUrl = '#';
  res.json(newsletterCampaignEmail({ ...data, unsubscribeUrl: '#' }));
}));

// goes only to the logged-in admin; not counted in the daily limit
router.post('/test', handle(async (req, res) => {
  const { data, error } = readContent(req.body);
  if (error) return res.status(400).json({ error });
  const mail = newsletterCampaignEmail({ ...data, unsubscribeUrl: '#' });
  try {
    await sendBulkMail({ to: req.user.email, ...mail, subject: `[Test] ${mail.subject}` });
  } catch (err) {
    console.error('Test newsletter failed:', err.message);
    return res.status(502).json({ error: `The test could not be sent: ${err.message}` });
  }
  res.json({ ok: true, to: req.user.email });
}));

router.post('/image', uploadBanner.single('image'), handle(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose an image' });
  res.status(201).json({ url: req.file.path });
}));

router.post('/campaigns', handle(async (req, res) => {
  const { data, error } = readContent(req.body);
  if (error) return res.status(400).json({ error });
  if (await NewsletterCampaign.exists({ status: 'sending', subject: data.subject, message: data.message })) {
    return res.status(409).json({ error: 'This newsletter is already being sent' });
  }
  const subs = await NewsletterSubscriber.find({ status: 'subscribed' }).select('_id').lean();
  if (!subs.length) return res.status(400).json({ error: 'There are no subscribers yet' });

  // created as stopped, so the sender cannot see it half-filled
  const campaign = await NewsletterCampaign.create({ ...data, status: 'stopped', total: subs.length });
  await NewsletterDelivery.insertMany(subs.map((s) => ({ campaign: campaign._id, subscriber: s._id })));
  await NewsletterCampaign.updateOne({ _id: campaign._id }, { $set: { status: 'sending' } });
  // it is in History now, so it leaves Drafts
  if (isId(req.body.draftId)) await NewsletterDraft.findByIdAndDelete(req.body.draftId);
  kickQueue();
  res.status(201).json({ id: campaign._id, total: subs.length });
}));

router.get('/campaigns', handle(async (req, res) => {
  const limit = 10;
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const [rows, total] = await Promise.all([
    NewsletterCampaign.find().sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    NewsletterCampaign.countDocuments()
  ]);
  const counts = await NewsletterDelivery.aggregate([
    { $match: { campaign: { $in: rows.map((r) => r._id) } } },
    { $group: { _id: { c: '$campaign', s: '$status' }, n: { $sum: 1 } } }
  ]);
  const count = (id, ...statuses) => counts
    .filter((x) => String(x._id.c) === String(id) && statuses.includes(x._id.s))
    .reduce((sum, x) => sum + x.n, 0);
  res.json({
    page, totalPages: Math.max(Math.ceil(total / limit), 1),
    campaigns: rows.map((r) => ({
      id: r._id, subject: r.subject, status: r.status, total: r.total,
      createdAt: r.createdAt, finishedAt: r.finishedAt,
      pausedReason: r.status === 'sending' ? r.pausedReason : '',
      sent: count(r._id, 'sent'),
      failed: count(r._id, 'failed'),
      skipped: count(r._id, 'skipped'),
      remaining: count(r._id, 'queued', 'sending')
    }))
  });
}));

const STATUSES = ['sent', 'failed', 'queued', 'skipped'];

router.get('/campaigns/:id', handle(async (req, res) => {
  const campaign = isId(req.params.id) && (await NewsletterCampaign.findById(req.params.id).lean());
  if (!campaign) return res.status(404).json({ error: 'Newsletter not found' });
  const rows = await NewsletterDelivery.aggregate([
    { $match: { campaign: campaign._id } },
    { $group: { _id: '$status', n: { $sum: 1 } } }
  ]);
  const n = Object.fromEntries(rows.map((r) => [r._id, r.n]));
  res.json({
    ...draftContent(campaign),
    id: campaign._id, status: campaign.status, total: campaign.total,
    createdAt: campaign.createdAt, finishedAt: campaign.finishedAt,
    pausedReason: campaign.status === 'sending' ? campaign.pausedReason : '',
    sent: n.sent || 0, failed: n.failed || 0, skipped: n.skipped || 0,
    remaining: (n.queued || 0) + (n.sending || 0),
    html: newsletterCampaignEmail({ ...draftContent(campaign), unsubscribeUrl: '#' }).html
  });
}));

router.get('/campaigns/:id/recipients', handle(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const filter = { campaign: req.params.id };
  if (STATUSES.includes(req.query.status)) {
    filter.status = req.query.status === 'queued' ? { $in: ['queued', 'sending'] } : req.query.status;
  }
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 100);
  if (q) {
    const email = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') };
    filter.subscriber = { $in: await NewsletterSubscriber.find({ email }).distinct('_id') };
  }
  const limit = 20;
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const [rows, total] = await Promise.all([
    NewsletterDelivery.find(filter).sort({ _id: 1 }).skip((page - 1) * limit).limit(limit).populate('subscriber', 'email').lean(),
    NewsletterDelivery.countDocuments(filter)
  ]);
  res.json({
    page, total, totalPages: Math.max(Math.ceil(total / limit), 1),
    recipients: rows.map((r) => ({
      id: r._id, email: r.subscriber?.email || 'Deleted subscriber',
      status: r.status === 'sending' ? 'queued' : r.status, error: r.error
    }))
  });
}));

router.post('/campaigns/:id/retry', handle(async (req, res) => {
  const campaign = isId(req.params.id) && (await NewsletterCampaign.findById(req.params.id));
  if (!campaign) return res.status(404).json({ error: 'Newsletter not found' });
  const { modifiedCount } = await NewsletterDelivery.updateMany(
    { campaign: campaign._id, status: 'failed' },
    { $set: { status: 'queued', error: '', sentAt: null } }
  );
  if (!modifiedCount) return res.status(409).json({ error: 'There are no failed emails to retry' });
  await NewsletterCampaign.updateOne({ _id: campaign._id }, { $set: { status: 'sending', finishedAt: null, retryAt: null, pausedReason: '' } });
  kickQueue();
  res.json({ ok: true, retrying: modifiedCount });
}));

router.post('/campaigns/:id/stop', handle(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const campaign = await NewsletterCampaign.findOneAndUpdate(
    { _id: req.params.id, status: 'sending' },
    { $set: { status: 'stopped', finishedAt: new Date() } }
  );
  if (!campaign) return res.status(409).json({ error: 'This newsletter is not being sent' });
  await NewsletterDelivery.updateMany({ campaign: campaign._id, status: 'queued' }, { $set: { status: 'skipped' } });
  res.json({ ok: true });
}));

export default router;
