import mongoose from 'mongoose';
import { OrderError } from './errors.js';

const parse = (value, field) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  if (!t) return null;
  try { return JSON.parse(t); }
  catch { throw new OrderError(`${field} must be valid JSON`); }
};
const str = (v, max, field) => {
  const s = String(v ?? '').trim();
  if (s.length > max) throw new OrderError(`${field} must be at most ${max} characters`);
  return s;
};
const toBool = (v) => v === true || v === 'true' || v === '1' || v === 1;

/**
 * Validates the product-page content fields sent by the admin form (multipart sends JSON as strings).
 * Only fields that were actually provided come back, so partial updates work.
 * Money is accepted in RUPEES and returned in paise.
 */
export const parseContentFields = (body, { selfId } = {}) => {
  const out = {};

  if (body.shortDescription !== undefined) out.shortDescription = str(body.shortDescription, 300, 'shortDescription');
  if (body.brandLine !== undefined) out.brandLine = str(body.brandLine, 80, 'brandLine');

  if (body.highlights !== undefined) {
    const arr = parse(body.highlights, 'highlights') || [];
    if (!Array.isArray(arr) || arr.length > 8) throw new OrderError('highlights must be a list of at most 8 items');
    out.highlights = arr.map((h) => (typeof h === 'string' ? { label: str(h, 80, 'highlight') } : { label: str(h?.label, 80, 'highlight'), icon: h?.icon ? str(h.icon, 40, 'icon') : undefined }))
      .filter((h) => h.label);
  }

  if (body.sections !== undefined) {
    const arr = parse(body.sections, 'sections') || [];
    if (!Array.isArray(arr) || arr.length > 10) throw new OrderError('sections must be a list of at most 10 items');
    out.sections = arr.map((s, i) => {
      const title = str(s?.title, 120, `sections[${i}].title`);
      if (!title) throw new OrderError(`sections[${i}] needs a title`);
      return { key: s.key ? str(s.key, 40, 'key') : undefined, title, body: str(s.body, 4000, `sections[${i}].body`) };
    });
  }

  if (body.relatedProducts !== undefined) {
    const arr = parse(body.relatedProducts, 'relatedProducts') || [];
    if (!Array.isArray(arr) || arr.length > 12) throw new OrderError('relatedProducts must be a list of at most 12 product ids');
    const ids = [...new Set(arr.map(String))];
    if (ids.some((id) => !mongoose.Types.ObjectId.isValid(id) || id.length !== 24)) throw new OrderError('relatedProducts contains an invalid id');
    out.relatedProducts = ids.filter((id) => !selfId || id !== String(selfId));
  }

  if (body.personalization !== undefined) {
    const p = parse(body.personalization, 'personalization') || {};
    const cfg = {
      enabled: toBool(p.enabled),
      label: p.label ? str(p.label, 40, 'personalization.label') : 'Engraving',
      maxLines: p.maxLines != null ? Number(p.maxLines) : 2,
      maxCharsPerLine: p.maxCharsPerLine != null ? Number(p.maxCharsPerLine) : 20,
      fee: p.fee != null && p.fee !== '' ? Math.round(Number(p.fee) * 100) : 0,
      required: toBool(p.required),
      instructions: p.instructions ? str(p.instructions, 300, 'personalization.instructions') : ''
    };
    if (!Number.isInteger(cfg.maxLines) || cfg.maxLines < 1 || cfg.maxLines > 6) throw new OrderError('personalization.maxLines must be 1-6');
    if (!Number.isInteger(cfg.maxCharsPerLine) || cfg.maxCharsPerLine < 1 || cfg.maxCharsPerLine > 60) throw new OrderError('personalization.maxCharsPerLine must be 1-60');
    if (!Number.isFinite(cfg.fee) || cfg.fee < 0) throw new OrderError('personalization.fee must be 0 or more (rupees)');
    out.personalization = cfg;
  }

  return out;
};
