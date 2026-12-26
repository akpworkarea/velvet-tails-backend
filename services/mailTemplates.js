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

/* ---------------- newsletter ---------------- */
const small = (html) => `<p style="font-size:12px;color:#8a7d96">${html}</p>`;

export const newsletterConfirmEmail = ({ url, hours }) => ({
  subject: 'Confirm your subscription - The Velvet Tails',
  html: layout('Confirm your subscription', `<p>One more step to join the Velvet Tails family.</p>${button(url, 'Confirm my subscription')}${small(`This link works for ${esc(hours)} hours. If you didn't ask for this, ignore this email and you won't be subscribed.`)}`)
});

export const newsletterWelcomeEmail = ({ shopUrl, unsubscribeUrl }) => ({
  subject: 'Welcome to the Velvet Tails family',
  html: layout('You\'re subscribed!', `<p>Thank you for joining. We'll write to you about new drops, care tips and fitting events.</p>${button(shopUrl, 'Visit the shop')}${small(`<a href="${esc(unsubscribeUrl)}">Unsubscribe</a>`)}`)
});

export const newsletterUnsubscribeEmail = ({ url }) => ({
  subject: 'Your unsubscribe link - The Velvet Tails',
  html: layout('Unsubscribe from our newsletter', `<p>Use this button to stop receiving our newsletter.</p>${button(url, 'Unsubscribe')}${small('If you didn\'t ask for this, ignore this email and nothing will change.')}`)
});

const attr = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const GRAVITY = { top: 'north', center: 'center', bottom: 'south' };

/**
 * Mail apps cannot crop, so Cloudinary does it. The part to keep travels with the address
 * as "#keep=top|center|bottom". Other hosts are shown uncropped.
 */
export const cropUrl = (value, ratio, width = 1200) => {
  const [url, fragment = ''] = String(value).split('#');
  const keep = fragment.match(/(?:^|&)keep=(top|center|bottom)(?:&|$)/)?.[1] || 'center';
  if (!ratio || !/^https?:\/\/res\.cloudinary\.com\/[^?]+\/upload\//i.test(url)) return url;
  return url.replace('/upload/', `/upload/c_fill,ar_${ratio},g_${GRAVITY[keep]},w_${width}/`);
};

const img = (url, ratio, width) =>
  `<img src="${attr(cropUrl(url, ratio, width))}" alt="" style="display:block;width:100%;height:auto;border-radius:12px">`;
const block = (url, ratio) => `<div style="margin:0 0 10px">${img(url, ratio)}</div>`;

/** Records from before banners: a single `imageUrl`, or layout "grid" with the first image as banner. */
export const normalizePictures = ({ images, imageUrl, imageLayout, imageBanner, bannerUrl, bannerShape } = {}) => {
  let list = (images?.length ? images : [imageUrl]).map((v) => String(v ?? '').trim()).filter(Boolean);
  let banner = String(bannerUrl ?? '').trim();
  let layout = imageLayout;
  let shape = ['2:1', '3:1', 'original'].includes(bannerShape) ? bannerShape : '2:1';
  if (layout === 'grid') {
    layout = 'two';
    if (!banner && imageBanner !== false && list.length) {
      [banner, ...list] = list;
      shape = 'original';
    }
  }
  return {
    images: list,
    imageLayout: ['two', 'three', 'onetwo'].includes(layout) ? layout : 'stack',
    bannerUrl: banner,
    bannerShape: shape
  };
};

/** Table rows, which every mail app understands. A picture left alone fills its row. */
const gallery = (list, layout) => {
  const table = (cells) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed"><tr>${cells}</tr></table>`;
  const cell = (inner, width) => `<td width="${width}" valign="top" style="padding:0 4px 8px">${inner}</td>`;
  const size = { two: 2, three: 3, onetwo: 3 }[layout] || 1;
  let html = '';
  for (let i = 0; i < list.length; i += size) {
    const row = list.slice(i, i + size);
    if (row.length === 1) html += block(row[0], '2:1');
    else if (layout === 'onetwo' && row.length === 3) {
      html += table(cell(img(row[0], '1:1', 800), '66%') + cell(`${img(row[1], '1:1', 400)}<div style="height:8px;line-height:8px">&nbsp;</div>${img(row[2], '1:1', 400)}`, '34%'));
    } else {
      const width = `${Math.floor(100 / row.length)}%`;
      html += table(row.map((u) => cell(img(u, '1:1', 600), width)).join(''));
    }
  }
  return html;
};

/**
 * The newsletter's light formatting: "# heading", "## subheading", "- list item", **bold**,
 * [text](https://link) and "![](https://picture)" on its own line. Typed HTML stays text.
 */
export const formatMessage = (text) => {
  // "#keep=top&w=half&at=left": what to keep when cropping, half width, and which side
  const inTextPicture = (value) => {
    const o = new URLSearchParams(value.split('#')[1] || '');
    let photo = img(value, o.has('keep') ? '2:1' : '');
    if (o.get('w') === 'half') {
      const margin = { left: '0 auto 0 0', right: '0 0 0 auto' }[o.get('at')] || '0 auto';
      photo = photo.replace('width:100%;', `width:50%;margin:${margin};`);
    }
    return `<div style="margin:10px 0">${photo}</div>`;
  };
  const inline = (v) => attr(v)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  let html = '';
  let list = false;
  for (const line of String(text || '').split(/\r?\n/)) {
    const item = line.match(/^- (.*)$/);
    const picture = line.match(/^!\[\]\((https?:\/\/[^\s)]+)\)$/);
    if (!!item !== list) { html += item ? '<ul style="margin:6px 0;padding-left:20px">' : '</ul>'; list = !!item; }
    if (item) html += `<li>${inline(item[1])}</li>`;
    else if (picture) html += inTextPicture(picture[1]);
    else if (line.startsWith('## ')) html += `<h4 style="margin:10px 0 4px">${inline(line.slice(3))}</h4>`;
    else if (line.startsWith('# ')) html += `<h3 style="margin:12px 0 4px">${inline(line.slice(2))}</h3>`;
    else html += `<div>${line.trim() ? inline(line) : '&nbsp;'}</div>`;
  }
  return list ? `${html}</ul>` : html;
};

const pictures = (content) => {
  const { images, imageLayout, bannerUrl, bannerShape } = normalizePictures(content);
  const banner = bannerUrl ? block(bannerUrl, bannerShape === 'original' ? '' : bannerShape) : '';
  return banner + gallery(images, imageLayout);
};

export const newsletterCampaignEmail = ({ subject, message, buttonText, buttonUrl, unsubscribeUrl, ...content }) => ({
  subject,
  html: layout(subject, `${pictures(content)}<div style="line-height:1.6">${formatMessage(message)}</div>${buttonText && buttonUrl ? button(buttonUrl, buttonText) : ''}${small(`You get this because you subscribed. <a href="${esc(unsubscribeUrl)}">Unsubscribe</a>`)}`)
});
