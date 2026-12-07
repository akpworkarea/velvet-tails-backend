import express from 'express';
import ContactMessage, { TOPICS } from '../models/ContactMessage.js';
import { optionalAuthenticate } from '../middleware/auth.js';
import { contactLimiter } from '../middleware/rateLimiter.js';
import { normalizePhone } from '../utils/address.js';
import { sendContactEmails } from '../services/notifyEmails.js';

/** "Contact Us" form. Mounted at /api/contact. */
const router = express.Router();

// POST /api/contact  { name, email, message, topic?, phone?, orderNumber?, website? }   (login optional)
router.post('/', contactLimiter, optionalAuthenticate, async (req, res) => {
  try {
    const b = req.body || {};

    // Honeypot: real visitors never fill the hidden "website" field. Bots get a normal-looking answer and nothing is stored.
    if (b.website) return res.status(201).json({ ok: true, reference: 'VT-C-000000' });

    const name = String(b.name ?? req.user?.name ?? '').replace(/\s+/g, ' ').trim();
    const email = String(b.email ?? req.user?.email ?? '').trim().toLowerCase();
    const message = String(b.message ?? '').trim();
    const topic = b.topic ? String(b.topic).toLowerCase() : 'other';

    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: 'Please enter your name' });
    if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email address' });
    if (!TOPICS.includes(topic)) return res.status(400).json({ error: `topic must be one of: ${TOPICS.join(', ')}` });
    if (message.length < 10) return res.status(400).json({ error: 'Please write at least 10 characters' });
    if (message.length > 3000) return res.status(400).json({ error: 'Message is too long (max 3000 characters)' });

    let phone = '';
    if (b.phone) {
      phone = normalizePhone(b.phone);
      if (!phone) return res.status(400).json({ error: 'Enter a valid 10-digit mobile number or leave it empty' });
    }

    const doc = await ContactMessage.create({
      name, email, phone, topic, message,
      orderNumber: String(b.orderNumber || '').trim().slice(0, 30),
      userId: req.user?._id || null
    });
    sendContactEmails(doc).catch((e) => console.error('Contact emails failed (non-critical):', e.message));

    res.status(201).json({ ok: true, reference: doc.reference });
  } catch (err) {
    if (err.name === 'ValidationError') return res.status(400).json({ error: Object.values(err.errors).map((e) => e.message).join(', ') });
    console.error('Contact form error:', err);
    res.status(500).json({ error: 'We could not send your message. Please try again.' });
  }
});

export default router;
