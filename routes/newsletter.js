// backend/routes/newsletter.js
import express from 'express';
import NewsletterSubscriber from '../models/NewsletterSubscriber.js';

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

router.post('/subscribe', async (req, res) => {
  try {
    const { email, website, source } = req.body || {};

    // Honeypot check (spam bots trap)
    if (website) return res.json({ ok: true });

    const e = String(email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(e) || e.length > 254) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }

    await NewsletterSubscriber.updateOne(
      { email: e },
      { $setOnInsert: { source: String(source || 'storefront').slice(0, 40) } },
      { upsert: true }
    );

    return res.json({ ok: true });
  } catch (err) {
    if (err && err.code === 11000) {
      return res.json({ ok: true }); // duplicate email safe handling
    }
    console.error('Newsletter subscribe error:', err);
    return res.status(500).json({ error: 'Could not subscribe. Please try again.' });
  }
});

export default router;