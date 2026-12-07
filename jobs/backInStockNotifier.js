import Waitlist from '../models/Waitlist.js';
import Product from '../models/Product.js';
import { sendBackInStock } from '../services/notifyEmails.js';
import { signId } from '../utils/signedToken.js';

const BATCH = 200;

/**
 * Emails everyone waiting for something that is in stock again, once.
 * Runs on a schedule (cron.js) so it catches every way stock can come back (admin restock, cancelled order, return…).
 * @returns {Promise<number>} how many notifications were sent
 */
export const notifyBackInStock = async () => {
  const entries = await Waitlist.find({ notifiedAt: null }).sort({ createdAt: 1 }).limit(BATCH).lean();
  if (!entries.length) return 0;

  const products = await Product.find({ _id: { $in: [...new Set(entries.map((e) => String(e.productId)))] } }).lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const frontend = process.env.FRONTEND_URL || 'http://localhost:5173';
  let sent = 0;

  for (const e of entries) {
    const p = byId.get(String(e.productId));
    if (!p) { await Waitlist.deleteOne({ _id: e._id }); continue; }               // product deleted
    if (p.isActive === false) continue;                                           // hidden: wait

    let stock = p.inventory;
    let label = '';
    if (e.variantId) {
      const v = (p.variants || []).find((x) => String(x._id) === String(e.variantId));
      if (!v) { await Waitlist.deleteOne({ _id: e._id }); continue; }             // option deleted
      if (v.isActive === false) continue;
      stock = v.inventory;
      label = [v.color?.name, v.size?.label].filter(Boolean).join(' / ');
    }
    if (!(stock > 0)) continue;

    // claim first so two server instances never email the same person twice
    const claim = await Waitlist.updateOne({ _id: e._id, notifiedAt: null }, { $set: { notifiedAt: new Date() } });
    if (claim.modifiedCount !== 1) continue;
    try {
      const unsubscribeUrl = `${frontend}/waitlist/unsubscribe?id=${e._id}&token=${signId(e._id)}`;
      await sendBackInStock({ email: e.email, product: p, variantLabel: label, unsubscribeUrl });
      sent++;
    } catch (err) {
      console.error('Back-in-stock email failed, will retry:', err.message);
      await Waitlist.updateOne({ _id: e._id }, { $set: { notifiedAt: null } });
    }
  }

  // housekeeping: notified entries are only kept for 60 days
  await Waitlist.deleteMany({ notifiedAt: { $lt: new Date(Date.now() - 60 * 86400000) } });
  return sent;
};
