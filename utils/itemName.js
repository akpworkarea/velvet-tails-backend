import { personalizationText } from './personalization.js';

/** "Velvet Luxe Cat Collar – Royal Purple / M (8" – 11")" */
export const itemDisplayName = (item) =>
  [item.title || 'Product', item.variantLabel].filter(Boolean).join(' – ');

/** Engraving instruction for the workshop / invoice, or '' */
export const itemEngraving = (item) => {
  const t = personalizationText(item.personalization);
  return t ? `Engraving: ${t}` : '';
};
