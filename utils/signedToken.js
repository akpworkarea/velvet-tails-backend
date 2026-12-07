import crypto from 'crypto';

/** Unsubscribe links in emails: HMAC of the entry id, so nobody can unsubscribe other people by guessing ids. */
const secret = () => process.env.JWT_ACCESS_SECRET || 'dev-secret';

export const signId = (id) => crypto.createHmac('sha256', secret()).update(String(id)).digest('hex').slice(0, 32);

export const verifyId = (id, token) => {
  const expected = Buffer.from(signId(id));
  const got = Buffer.from(String(token || ''));
  return expected.length === got.length && crypto.timingSafeEqual(expected, got);
};
