import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { validateAddress } from '../utils/address.js';

/** The logged-in customer's saved addresses. Mounted at /api/account. */
const router = express.Router();
router.use(authenticate);

const MAX_ADDRESSES = 10;
const present = (u) =>
  [...u.addresses].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || new Date(b.createdAt) - new Date(a.createdAt));

const fail = (res, err, msg) => { console.error(msg, err); res.status(500).json({ error: msg }); };

const setDefault = (user, id) => user.addresses.forEach((a) => { a.isDefault = String(a._id) === String(id); });

// GET /api/account/addresses   (default first)
router.get('/addresses', (req, res) => res.json({ addresses: present(req.user), max: MAX_ADDRESSES }));

// POST /api/account/addresses  { label?, name, phone, street, city, state, pincode, country?, isDefault? }
router.post('/addresses', async (req, res) => {
  try {
    if (req.user.addresses.length >= MAX_ADDRESSES) return res.status(400).json({ error: `You can save up to ${MAX_ADDRESSES} addresses` });
    const { value, error } = validateAddress(req.body, { withLabel: true });
    if (error) return res.status(400).json({ error });

    req.user.addresses.push(value);
    const created = req.user.addresses[req.user.addresses.length - 1];
    if (req.user.addresses.length === 1 || req.body.isDefault === true || req.body.isDefault === 'true') setDefault(req.user, created._id);
    await req.user.save();
    res.status(201).json({ address: created, addresses: present(req.user) });
  } catch (err) { fail(res, err, 'Failed to save address'); }
});

// PUT /api/account/addresses/:id   (send the fields to change)
router.put('/addresses/:id', async (req, res) => {
  try {
    const addr = req.user.addresses.id(req.params.id);
    if (!addr) return res.status(404).json({ error: 'Address not found' });

    const { value, error } = validateAddress({ ...addr.toObject(), ...req.body }, { withLabel: true });
    if (error) return res.status(400).json({ error });
    Object.assign(addr, value);
    if (req.body.isDefault === true || req.body.isDefault === 'true') setDefault(req.user, addr._id);
    await req.user.save();
    res.json({ address: addr, addresses: present(req.user) });
  } catch (err) { fail(res, err, 'Failed to update address'); }
});

// POST /api/account/addresses/:id/default
router.post('/addresses/:id/default', async (req, res) => {
  try {
    if (!req.user.addresses.id(req.params.id)) return res.status(404).json({ error: 'Address not found' });
    setDefault(req.user, req.params.id);
    await req.user.save();
    res.json({ addresses: present(req.user) });
  } catch (err) { fail(res, err, 'Failed to set default address'); }
});

// DELETE /api/account/addresses/:id   (if it was the default, the newest remaining one becomes the default)
router.delete('/addresses/:id', async (req, res) => {
  try {
    const addr = req.user.addresses.id(req.params.id);
    if (!addr) return res.status(404).json({ error: 'Address not found' });
    const wasDefault = addr.isDefault;
    req.user.addresses.pull({ _id: addr._id });
    if (wasDefault && req.user.addresses.length) setDefault(req.user, present(req.user)[0]._id);
    await req.user.save();
    res.json({ addresses: present(req.user) });
  } catch (err) { fail(res, err, 'Failed to delete address'); }
});

export default router;
