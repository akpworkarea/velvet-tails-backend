// Newsletter double opt-in: the cases agreed for Phase 1
import mongoose from 'mongoose';
import { api, ok, section, BASE } from './lib.mjs';

export default async function newsletter({ admin, t1, serverLog }) {
  const { default: Sub } = await import('../models/NewsletterSubscriber.js');
  const { confirmUrl, unsubscribeUrl } = await import('../services/newsletter.js');
  const find = (email) => Sub.findOne({ email }).lean();
  const params = (url) => Object.fromEntries(new URL(url).searchParams);
  const join = (email, extra = {}) => api('POST', '/api/newsletter/subscribe', { body: { email, source: 'home', ...extra } });
  const confirm = (id, exp) => api('POST', '/api/newsletter/confirm', { body: params(confirmUrl(id, exp)) });

  section('NEWSLETTER: guest');
  let r = await join('Rahul@Example.com ');
  let rahul = await find('rahul@example.com');
  ok('new guest is told to check the inbox', r.status === 200 && r.json.status === 'check_inbox', r.json);
  ok('...and is pending with the signup page saved', rahul?.status === 'pending' && rahul.source === 'home', rahul);
  ok('confirm link is printed in development', serverLog().includes('NEWSLETTER CONFIRM LINK FOR rahul@example.com'));
  r = await join('rahul@example.com');
  ok('submitting again within a minute sends nothing new', r.json.status === 'check_inbox' && r.json.resent === false, r.json);
  r = await api('POST', '/api/newsletter/confirm', { body: { ...params(confirmUrl(rahul._id)), token: 'x'.repeat(32) } });
  ok('a forged confirm token is refused', r.status === 400, r.status);
  r = await confirm(rahul._id, Date.now() - 1000);
  ok('an expired link is refused', r.status === 410, r.status);
  r = await confirm(rahul._id);
  ok('confirming subscribes', r.status === 200 && (await find('rahul@example.com')).status === 'subscribed', r.json);
  r = await confirm(rahul._id);
  ok('confirming twice says already', r.json.already === true, r.json);
  r = await join('rahul@example.com');
  ok('subscribed guest is told so', r.json.status === 'already_subscribed', r.json);
  ok('invalid email is refused', (await join('name@gmail')).status === 400);
  await join('bot@example.com', { website: 'spam' });
  ok('honeypot saves nothing', !(await find('bot@example.com')));

  section('NEWSLETTER: unsubscribe');
  r = await api('POST', '/api/newsletter/unsubscribe', { body: { id: String(rahul._id), token: 'nope' } });
  ok('cannot unsubscribe without a valid token', r.status === 400, r.status);
  const a = await api('POST', '/api/newsletter/unsubscribe-request', { body: { email: 'rahul@example.com' } });
  const b = await api('POST', '/api/newsletter/unsubscribe-request', { body: { email: 'nobody@example.com' } });
  ok('"send me a link" answers the same for unknown emails', JSON.stringify(a.json) === JSON.stringify(b.json), [a.json, b.json]);
  r = await api('POST', '/api/newsletter/unsubscribe', { body: params(unsubscribeUrl(rahul._id)) });
  ok('unsubscribe link works', r.status === 200 && (await find('rahul@example.com')).status === 'unsubscribed');
  r = await confirm(rahul._id);
  ok('an old confirm link cannot undo an unsubscribe', r.status === 400 && (await find('rahul@example.com')).status === 'unsubscribed', r.status);
  r = await join('rahul@example.com');
  ok('signing up again needs a new confirmation', r.json.status === 'check_inbox' && (await find('rahul@example.com')).status === 'pending', r.json);

  section('NEWSLETTER: logged in');
  ok('logged-in routes need a login', (await api('POST', '/api/newsletter/me/subscribe', { body: {} })).status === 401);
  await join('u1@t.com');
  r = await api('GET', '/api/newsletter/me', { token: t1 });
  ok('pending from a logged-out signup stays pending after login', r.json.status === 'pending', r.json);
  r = await api('POST', '/api/newsletter/me/subscribe', { token: t1, body: { email: 'someone@else.com', source: 'shop' } });
  ok('one click subscribes the account email', r.json.status === 'subscribed' && (await find('u1@t.com')).status === 'subscribed', r.json);
  ok('...and ignores any other email sent by the browser', !(await find('someone@else.com')));
  ok('...without a second record', (await Sub.countDocuments({ email: 'u1@t.com' })) === 1);
  r = await api('POST', '/api/newsletter/me/unsubscribe', { token: t1 });
  ok('logged-in user can unsubscribe', r.status === 200 && (await find('u1@t.com')).status === 'unsubscribed');

  section('NEWSLETTER: admin');
  await mongoose.connection.collection('newslettersubscribers').insertOne({ email: 'old@example.com', source: 'storefront', createdAt: new Date() });
  await mongoose.connection.collection('newslettersubscribers').insertOne({ email: '=cmd@example.com', status: 'subscribed', source: 'storefront', createdAt: new Date() });
  ok('admin list is admin only', (await api('GET', '/api/admin/newsletter', { token: t1 })).status === 403);
  r = await api('GET', '/api/admin/newsletter?limit=100', { token: admin });
  const row = (e) => r.json.subscribers.find((s) => s.email === e);
  ok('account label when the email matches a user', row('u1@t.com')?.account?.name === 'User One', row('u1@t.com'));
  ok('guest has no account label', row('rahul@example.com')?.account === null);
  ok('an old record counts as pending and not yet asked', row('old@example.com')?.status === 'pending' && r.json.unasked === 1, r.json.unasked);
  ok('counts add up', r.json.counts.pending + r.json.counts.subscribed + r.json.counts.unsubscribed === r.json.total, r.json.counts);
  r = await api('GET', '/api/admin/newsletter?status=pending&q=old', { token: admin });
  ok('search and status filter', r.json.total === 1 && r.json.subscribers[0].email === 'old@example.com', r.json);
  ok('admin has no way to mark someone subscribed', (await api('POST', `/api/admin/newsletter/${r.json.subscribers[0].id}/subscribe`, { token: admin })).status === 404);
  r = await api('POST', '/api/admin/newsletter/ask-existing', { token: admin });
  ok('old signups are asked to confirm once', r.json.sent === 1 && r.json.remaining === 0, r.json);
  const csv = await (await fetch(`${BASE}/api/admin/newsletter/export`, { headers: { Authorization: `Bearer ${admin}` } })).text();
  ok('CSV holds only subscribed by default', !csv.includes('rahul@example.com') && !csv.includes('old@example.com'), csv);
  ok('CSV neutralises spreadsheet formulas', csv.includes(`"'=cmd@example.com"`), csv);
  const old = await find('old@example.com');
  ok('admin can unsubscribe', (await api('POST', `/api/admin/newsletter/${old._id}/unsubscribe`, { token: admin })).status === 200);
  ok('admin can delete', (await api('DELETE', `/api/admin/newsletter/${old._id}`, { token: admin })).status === 200 && !(await find('old@example.com')));
}
