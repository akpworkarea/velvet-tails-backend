import crypto from 'crypto';

export const PORT = process.env.TEST_PORT || 5055;
export const BASE = `http://127.0.0.1:${PORT}`;

const counts = { pass: 0, fail: 0 };
export const results = () => counts;

export const ok = (name, cond, extra = '') => {
  cond ? counts.pass++ : counts.fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  <-- ' + String(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 400)}`);
};
export const section = (t) => console.log(`\n== ${t} ==`);

export const api = async (method, path, { token, body } = {}) => {
  const r = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual'
  });
  let json = null;
  try { json = await r.json(); } catch { /* not json */ }
  return { status: r.status, json, headers: r.headers };
};

/* ---- PayU callback simulation (same hash PayU computes; salt comes from the test server's env) ---- */
const SALT = process.env.PAYU_MERCHANT_SALT || 'testsalt';
const reverseHash = (d) => crypto.createHash('sha512').update(
  `${SALT}|${d.status}||||||${['udf5', 'udf4', 'udf3', 'udf2', 'udf1'].map((k) => d[k] || '').join('|')}|${d.email}|${d.firstname}|${d.productinfo}|${d.amount}|${d.txnid}|${d.key}`
).digest('hex');

export const payuPayload = (order, status, amountPaise, email = 'u1@t.com') => ({
  key: 'k', txnid: 'TX' + order._id, amount: (amountPaise / 100).toFixed(2), productinfo: 'Order ' + order.orderNumber,
  firstname: 'U', email, udf1: String(order._id), udf2: order.orderNumber, status, mihpayid: 'PAYU' + Date.now()
});
export const payuCallback = async (path, d) => {
  const r = await fetch(BASE + path, { method: 'POST', body: new URLSearchParams({ ...d, hash: reverseHash(d) }), redirect: 'manual' });
  return r.headers.get('location') || String(r.status);
};
