// Plain, dependency-free HTML emails for the Phase 3 flows. Pure functions (easy to test); every value is escaped.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const layout = (title, bodyHtml) => `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#2b2233">
  <div style="background:#5c3975;color:#fff;padding:18px 24px;font-size:18px;letter-spacing:1px">THE VELVET TAILS</div>
  <div style="padding:24px;border:1px solid #eadff0;border-top:0">
    <h2 style="margin:0 0 12px;font-size:20px">${esc(title)}</h2>${bodyHtml}
    <p style="color:#8a7d96;font-size:12px;margin-top:28px">The Velvet Tails · Where paws meet plush</p>
  </div></div>`;

const button = (url, label) =>
  `<p style="margin:20px 0"><a href="${esc(url)}" style="background:#5c3975;color:#fff;padding:12px 22px;text-decoration:none;border-radius:6px;display:inline-block">${esc(label)}</a></p>`;

export const passwordResetEmail = ({ name, url, minutes }) => ({
  subject: 'Reset your password - The Velvet Tails',
  html: layout('Reset your password', `<p>Hi ${esc(name)},</p><p>We received a request to reset your password. This link works for ${esc(minutes)} minutes.</p>${button(url, 'Choose a new password')}<p style="font-size:13px;color:#6b5f78">If you didn't ask for this, you can ignore this email: your password stays the same.</p>`)
});

export const passwordChangedEmail = ({ name }) => ({
  subject: 'Your password was changed - The Velvet Tails',
  html: layout('Your password was changed', `<p>Hi ${esc(name)},</p><p>Your password was just changed and you were signed out of your other devices.</p><p style="font-size:13px;color:#6b5f78">If this wasn't you, reset your password straight away and contact us.</p>`)
});

export const backInStockEmail = ({ productTitle, variantLabel, productUrl, unsubscribeUrl }) => ({
  subject: `Back in stock: ${productTitle}`,
  html: layout('Good news: it\'s back!', `<p><strong>${esc(productTitle)}</strong>${variantLabel ? ` (${esc(variantLabel)})` : ''} is available again.</p>${button(productUrl, 'Shop now')}<p style="font-size:12px;color:#8a7d96">Popular items sell out quickly. <a href="${esc(unsubscribeUrl)}">Stop notifying me</a>.</p>`)
});

export const contactAckEmail = ({ name, reference }) => ({
  subject: `We got your message (${reference})`,
  html: layout('Thanks for getting in touch', `<p>Hi ${esc(name)},</p><p>We've received your message and our team will reply within one business day. Your reference is <strong>${esc(reference)}</strong>.</p>`)
});

export const contactNotifyEmail = (m) => ({
  subject: `[Contact ${m.reference}] ${m.topic}${m.orderNumber ? ' - ' + m.orderNumber : ''}`,
  html: layout('New contact message', `<p><strong>${esc(m.name)}</strong> &lt;${esc(m.email)}&gt;${m.phone ? ' · ' + esc(m.phone) : ''}</p><p>Topic: ${esc(m.topic)}${m.orderNumber ? ' · Order ' + esc(m.orderNumber) : ''}</p><p style="white-space:pre-wrap">${esc(m.message)}</p>`)
});
