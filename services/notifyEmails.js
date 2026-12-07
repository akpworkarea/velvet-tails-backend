import { sendMail } from './emailService.js';
import { passwordResetEmail, passwordChangedEmail, backInStockEmail, contactAckEmail, contactNotifyEmail } from './mailTemplates.js';

const FRONTEND = () => process.env.FRONTEND_URL || 'http://localhost:5173';
const dev = process.env.NODE_ENV !== 'production';

export const sendPasswordReset = async (user, token, minutes) => {
  const url = `${FRONTEND()}/reset-password?token=${token}`;
  if (dev) console.log(`\n[PASSWORD RESET LINK FOR ${user.email}] ${url}\n`);  // dev/test only: never log one-time links in production
  return sendMail({ to: user.email, ...passwordResetEmail({ name: user.name || 'there', url, minutes }) });
};

export const sendPasswordChanged = (user) => sendMail({ to: user.email, ...passwordChangedEmail({ name: user.name || 'there' }) });

export const sendBackInStock = ({ email, product, variantLabel, unsubscribeUrl }) =>
  sendMail({
    to: email,
    ...backInStockEmail({ productTitle: product.title, variantLabel, productUrl: `${FRONTEND()}/products/${product.slug}`, unsubscribeUrl })
  });

export const sendContactEmails = async (m) => {
  const support = process.env.SUPPORT_EMAIL || process.env.EMAIL_FROM;
  if (support) await sendMail({ to: support, replyTo: m.email, ...contactNotifyEmail(m) });
  return sendMail({ to: m.email, ...contactAckEmail({ name: m.name, reference: m.reference }) });
};
