import mongoose from 'mongoose';

/**
 * Human-friendly product code ("VT-0001"). The database _id stays the internal key; the code is what
 * admins see, search and type in bulk files. Set once, never changed.
 */
export const PRODUCT_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{0,29}$/;

/** Reserved for generated codes, so a typed code can never collide with a future automatic one. */
export const AUTO_PREFIX = 'VT-';

export const normalizeCode = (v) => String(v ?? '').trim().toUpperCase();

/** For a code typed by an admin on a NEW product. Returns an error message, or null. */
export const typedCodeError = (code) => {
  if (!PRODUCT_CODE_RE.test(code)) return 'Product code may only use letters, numbers, dash and underscore (max 30), starting with a letter or number';
  if (code.startsWith(AUTO_PREFIX)) return `Codes starting with ${AUTO_PREFIX} are generated automatically. Leave the field blank, or use a different code`;
  return null;
};

/** Next free automatic code. A counter means a deleted product's code is never handed out again. */
export const nextProductCode = async () => {
  const counters = mongoose.connection.collection('counters');
  const products = mongoose.connection.collection('products');
  for (;;) {
    const res = await counters.findOneAndUpdate({ _id: 'productCode' }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
    const seq = (res?.value ?? res).seq;
    const code = `${AUTO_PREFIX}${String(seq).padStart(4, '0')}`;
    if (!(await products.findOne({ productCode: code }, { projection: { _id: 1 } }))) return code;
  }
};
