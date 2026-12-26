// Newsletter Phase 2: compose, daily limit, pausing, no duplicates, sender name
import { api, ok, section } from './lib.mjs';

export default async function campaigns({ admin, t1 }) {
  const { default: Sub } = await import('../models/NewsletterSubscriber.js');
  const { default: Campaign } = await import('../models/NewsletterCampaign.js');
  const { default: Delivery } = await import('../models/NewsletterDelivery.js');
  const { processQueue } = await import('../services/newsletterSender.js');
  const { senderAddress } = await import('../services/emailService.js');
  const A = (method, path, body) => api(method, `/api/admin/newsletter${path}`, { token: admin, body });
  const setLimit = (n) => api('PUT', '/api/admin/settings', { token: admin, body: { newsletterDailyLimit: n } });
  const status = async (id) => (await A('GET', '/campaigns')).json.campaigns.find((c) => c.id === id);
  const inbox = [];
  const send = async (mail) => { inbox.push(mail); };

  await Promise.all([Sub.deleteMany({}), Campaign.deleteMany({}), Delivery.deleteMany({})]);
  await Sub.insertMany(['a', 'b', 'c'].map((n) => ({ email: `${n}@n.com`, status: 'subscribed' })));
  await Sub.create({ email: 'p@n.com', status: 'pending' });
  await Sub.create({ email: 'u@n.com', status: 'unsubscribed' });
  const news = { subject: 'Winter <collars>', message: 'Hello\n<script>x</script>', buttonText: 'Shop now', buttonUrl: 'https://example.com/shop' };

  section('CAMPAIGNS: settings and validation');
  ok('admin only', (await api('POST', '/api/admin/newsletter/campaigns', { token: t1, body: news })).status === 403);
  ok('default daily limit is 300', (await A('GET', '/quota')).json.limit === 300);
  ok('any large whole number is accepted', (await setLimit(123456)).status === 200);
  ok('negative, decimal and empty limits are refused', (await setLimit(-1)).status === 400 && (await setLimit(2.5)).status === 400 && (await setLimit('')).status === 400);
  ok('a subject is required', (await A('POST', '/campaigns', { ...news, subject: '' })).status === 400);
  ok('button needs both parts', (await A('POST', '/campaigns', { ...news, buttonUrl: '' })).status === 400);
  ok('script links are refused', (await A('POST', '/campaigns', { ...news, buttonUrl: 'javascript:alert(1)' })).status === 400);
  const preview = (await A('POST', '/preview', news)).json.html;
  ok('preview escapes what the admin typed', preview.includes('&lt;script') && !preview.includes('<script'), preview);
  ok('test send works', (await A('POST', '/test', news)).status === 200);

  section('CAMPAIGNS: sending with a limit');
  await setLimit(2);
  let r = await A('POST', '/campaigns', news);
  const id = r.json.id;
  ok('only subscribed people are queued', r.status === 201 && r.json.total === 3, r.json);
  ok('a second click is refused', (await A('POST', '/campaigns', news)).status === 409);
  await processQueue({ send });
  let c = await status(id);
  ok('stops at the daily limit', inbox.length === 2 && c.sent === 2 && c.remaining === 1 && c.status === 'sending', c);
  await setLimit(0);
  await processQueue({ send });
  ok('0 pauses sending', inbox.length === 2);
  await setLimit(10);
  await processQueue({ send });
  c = await status(id);
  ok('a raised limit applies to a running newsletter', c.status === 'sent' && c.sent === 3, c);
  ok('nobody got it twice', new Set(inbox.map((m) => m.to)).size === 3 && inbox.length === 3);
  ok('every email has its own unsubscribe link', new Set(inbox.map((m) => m.html.match(/newsletter\/unsubscribe\?id=\w+/)[0])).size === 3);

  section('CAMPAIGNS: failures');
  r = await A('POST', '/campaigns', { ...news, subject: 'Two' });
  await processQueue({ send: async () => { throw Object.assign(new Error('550 5.4.5 Daily user sending limit exceeded'), { command: 'DATA', responseCode: 550 }); } });
  c = await status(r.json.id);
  ok('a mail limit pauses instead of marking people failed', c.failed === 0 && c.sent === 0 && c.remaining === 3 && c.pausedReason.includes('limit'), c);
  await Campaign.updateOne({ _id: r.json.id }, { retryAt: new Date(Date.now() - 1000) });
  await Sub.updateOne({ email: 'c@n.com' }, { status: 'unsubscribed' });
  await processQueue({ send: async (m) => { if (m.to === 'a@n.com') throw Object.assign(new Error('550 no such user'), { command: 'RCPT TO', responseCode: 550 }); } });
  c = await status(r.json.id);
  ok('resumes later; bad address fails, leaver is skipped', c.status === 'sent' && c.sent === 1 && c.failed === 1 && c.skipped === 1, c);
  await Sub.updateOne({ email: 'c@n.com' }, { status: 'subscribed' });

  r = await A('POST', '/campaigns', { ...news, subject: 'Three' });
  ok('admin can stop', (await A('POST', `/campaigns/${r.json.id}/stop`)).status === 200);
  const before = inbox.length;
  await processQueue({ send });
  ok('a stopped newsletter sends nothing', inbox.length === before && (await status(r.json.id)).status === 'stopped');

  const sub = await Sub.findOne({ email: 'a@n.com' });
  const { signId } = await import('../utils/signedToken.js');
  r = await api('POST', `/api/newsletter/one-click?id=${sub._id}&token=${signId(`nl-unsub:${sub._id}`)}`);
  ok('inbox one-click unsubscribe works', r.status === 200 && (await Sub.findById(sub._id)).status === 'unsubscribed');

  section('DRAFTS');
  ok('drafts are admin only', (await api('GET', '/api/admin/newsletter/drafts', { token: t1 })).status === 403);
  r = await A('POST', '/drafts', { subject: 'Diwali' });
  const draftId = r.json.draft.id;
  ok('a half-written draft can be saved', r.status === 201 && r.json.draft.message === '', r.json);
  await A('PUT', `/drafts/${draftId}`, { subject: 'Diwali offer', message: 'x'.repeat(20000) });
  let list = (await A('GET', '/drafts')).json.drafts;
  ok('saving updates the same draft', list.length === 1 && list[0].subject === 'Diwali offer' && list[0].message.length === 10000);
  r = await A('POST', '/campaigns', { ...news, subject: 'From draft', draftId });
  ok('a sent draft leaves Drafts', r.status === 201 && (await A('GET', '/drafts')).json.drafts.length === 0, r.json);
  await A('POST', `/campaigns/${r.json.id}/stop`);
  r = await A('POST', '/drafts', { subject: 'Bin me' });
  ok('a draft can be deleted', (await A('DELETE', `/drafts/${r.json.draft.id}`)).status === 200);
  ok('saving a deleted draft says not found', (await A('PUT', `/drafts/${r.json.draft.id}`, {})).status === 404);

  section('FORMATTING AND DETAILS');
  const formatted = { ...news, subject: 'Formatted', message: '# Big\n**bold** [shop](https://example.com/a)\n- one\n- two\n<b>typed</b> [bad](javascript:alert(1))' };
  const html = (await A('POST', '/preview', formatted)).json.html;
  ok('heading, bold, link and list are rendered', /<h3[^>]*>Big<\/h3>/.test(html) && html.includes('<strong>bold</strong>') && html.includes('<a href="https://example.com/a">shop</a>') && html.includes('<li>two</li>'), html);
  ok('typed HTML and script links stay text', !html.includes('<b>typed') && !html.includes('href="javascript'), html);
  ok('a half-written newsletter can be previewed', (await A('POST', '/preview', {})).status === 200);
  await Sub.updateMany({}, { status: 'subscribed' });
  r = await A('POST', '/campaigns', formatted);
  const cid = r.json.id;
  await processQueue({ send: async (m) => { if (m.to === 'b@n.com') throw Object.assign(new Error('550 no such user'), { command: 'RCPT TO', responseCode: 550 }); } });
  let detail = (await A('GET', `/campaigns/${cid}`)).json;
  ok('detail shows content and counts', detail.message === formatted.message && detail.failed === 1 && detail.sent === detail.total - 1 && detail.html.includes('<li>one</li>'), detail);
  let who = (await A('GET', `/campaigns/${cid}/recipients?status=failed`)).json;
  ok('failed recipient and reason are listed', who.total === 1 && who.recipients[0].email === 'b@n.com' && who.recipients[0].error.includes('no such user'), who);
  ok('recipient search works', (await A('GET', `/campaigns/${cid}/recipients?q=a@n`)).json.total === 1);
  ok('retry is admin only', (await api('POST', `/api/admin/newsletter/campaigns/${cid}/retry`, { token: t1 })).status === 403);
  ok('retry queues only the failed', (await A('POST', `/campaigns/${cid}/retry`)).json.retrying === 1);
  const again = [];
  await processQueue({ send: async (m) => { again.push(m.to); } });
  detail = (await A('GET', `/campaigns/${cid}`)).json;
  ok('only that person is sent to again', again.length === 1 && again[0] === 'b@n.com' && detail.failed === 0 && detail.status === 'sent', [again, detail.failed]);
  ok('nothing left to retry', (await A('POST', `/campaigns/${cid}/retry`)).status === 409);

  section('PICTURES');
  const u = (n) => `https://res.cloudinary.com/demo/image/upload/v1/${n}.jpg`;
  const shown = async (extra) => (await A('POST', '/preview', { ...news, ...extra })).json.html;
  let out = await shown({ bannerUrl: `${u('ban')}#keep=top`, bannerShape: '3:1', images: [u('a'), u('b'), u('c')], imageLayout: 'two' });
  ok('banner comes first, cropped to shape, keeping the top', out.includes('c_fill,ar_3:1,g_north') && out.indexOf('ban.jpg') < out.indexOf('a.jpg') && !out.includes('#keep'), out);
  ok('grid pictures are square; a lone one fills its row', (out.match(/ar_1:1/g) || []).length === 2 && out.includes('ar_2:1,g_center,w_1200/v1/c.jpg'), out);
  ok('one + two layout', (await shown({ images: [u('a'), u('b'), u('c')], imageLayout: 'onetwo' })).includes('width="66%"'));
  ok('three per row', (await shown({ images: [u('a'), u('b'), u('c')], imageLayout: 'three' })).includes('width="33%"'));
  out = await shown({ message: `Before\n![](${u('in')})\nAfter` });
  ok('in-text picture sits between the words', out.indexOf('Before') < out.indexOf('in.jpg') && out.indexOf('in.jpg') < out.indexOf('After'), out);
  out = await shown({ message: '## Small\n![](javascript:x)' });
  ok('subheading renders; unsafe picture stays text', out.includes('>Small</h4>') && !out.includes('<img src="javascript'), out);
  const over = { ...news, subject: 'Too many', bannerUrl: u('x'), images: Array(8).fill(u('y')), message: `![](${u('z')})\n![](${u('w')})` };
  ok('eleven pictures are refused', (await A('POST', '/campaigns', over)).status === 400);
  ok('a non-web banner is refused', (await A('POST', '/campaigns', { ...news, bannerUrl: 'javascript:x' })).status === 400);
  r = await A('POST', '/drafts', { bannerUrl: u('ban'), bannerShape: '3:1', images: [u('a')], imageLayout: 'onetwo' });
  ok('a draft keeps banner, shape and layout', r.json.draft.bannerShape === '3:1' && r.json.draft.imageLayout === 'onetwo' && r.json.draft.images.length === 1, r.json);
  await A('DELETE', `/drafts/${r.json.draft.id}`);
  r = await A('POST', '/drafts', { images: [u('a'), u('b')], imageLayout: 'grid', imageBanner: true });
  ok('an older draft keeps its banner', r.json.draft.bannerUrl === u('a') && r.json.draft.imageLayout === 'two' && r.json.draft.images.length === 1, r.json);
  await A('DELETE', `/drafts/${r.json.draft.id}`);

  out = await shown({ message: `![](${u('half')}#w=half&at=right)` });
  ok('half width picture sits on the chosen side', out.includes('width:50%;margin:0 0 0 auto') && !out.includes('ar_2:1') && !out.includes('#w='), out);
  out = await shown({ message: `![](${u('both')}#keep=bottom&w=half)` });
  ok('crop and half width work together', out.includes('g_south') && out.includes('width:50%;margin:0 auto'), out);

  section('PRODUCT LINKS');
  const { default: Product } = await import('../models/Product.js');
  await Product.collection.insertMany([
    { title: 'Velvet Collar (Plum)', slug: 'velvet-collar-plum', isActive: true },
    { title: 'Hidden Collar', slug: 'hidden-collar', isActive: false }
  ]);
  r = await A('GET', '/products?q=coll');
  ok('part of a word finds the product, hidden ones excluded', r.json.items.some((p) => p.slug === 'velvet-collar-plum') && !r.json.items.some((p) => p.slug === 'hidden-collar'), r.json);
  ok('symbols in the search are safe', (await A('GET', '/products?q=(plum')).json.items.length === 1);
  ok('product search is admin only', (await api('GET', '/api/admin/newsletter/products', { token: t1 })).status === 403);
  await Product.collection.deleteMany({ slug: { $in: ['velvet-collar-plum', 'hidden-collar'] } });

  section('SENDER NAME');
  const saved = { from: process.env.EMAIL_FROM, name: process.env.EMAIL_FROM_NAME };
  const is = (from, name, expected) => {
    process.env.EMAIL_FROM = from;
    if (name) process.env.EMAIL_FROM_NAME = name; else delete process.env.EMAIL_FROM_NAME;
    const got = senderAddress();
    ok(`EMAIL_FROM=${from} -> ${expected}`, `${got.name} <${got.address}>` === expected, got);
  };
  is('x@y.com', '', 'The Velvet Tails <x@y.com>');
  is('The Velvet Tails <x@y.com>', '', 'The Velvet Tails <x@y.com>');
  is('"Old Name <x@y.com>"', 'New Name', 'New Name <x@y.com>');
  if (saved.from === undefined) delete process.env.EMAIL_FROM; else process.env.EMAIL_FROM = saved.from;
  if (saved.name) process.env.EMAIL_FROM_NAME = saved.name;
  await setLimit(300);
}
