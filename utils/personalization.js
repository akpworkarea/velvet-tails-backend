import { OrderError } from './errors.js';

// letters (any language), digits, spaces and the punctuation that appears on pet tags
const ALLOWED = /^[\p{L}\p{N} .,'’&\-•@#/()+!?:]+$/u;

/**
 * Validates the engraving text a customer typed against the product's personalisation rules.
 * Accepts { lines: [...] } or { text: "line1\nline2" }.
 * @returns {{lines: string[]} | null}  null = no personalisation
 */
export const normalizePersonalization = (product, input) => {
  const cfg = product.personalization || {};
  let lines = [];

  if (input && Array.isArray(input.lines)) lines = input.lines;
  else if (input && typeof input.text === 'string') lines = input.text.split(/\r?\n/);
  else if (typeof input === 'string') lines = input.split(/\r?\n/);

  lines = lines.map((l) => String(l ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const label = cfg.label || 'Personalisation';

  if (!lines.length) {
    if (cfg.enabled && cfg.required) throw new OrderError(`${label} text is required for '${product.title}'`);
    return null;
  }
  if (!cfg.enabled) throw new OrderError(`'${product.title}' cannot be personalised`);
  if (lines.length > cfg.maxLines) throw new OrderError(`${label} allows at most ${cfg.maxLines} line(s)`);
  for (const l of lines) {
    if ([...l].length > cfg.maxCharsPerLine) {
      throw new OrderError(`${label} lines can be at most ${cfg.maxCharsPerLine} characters ("${l.slice(0, 12)}…" is too long)`);
    }
    if (!ALLOWED.test(l)) throw new OrderError(`${label} contains characters that cannot be engraved`);
  }
  return { lines };
};

/** "Luna • 555-0192" – how the cart/invoice show engraving */
export const personalizationText = (p) => (p?.lines?.length ? p.lines.join(' • ') : '');
