/**
 * Single source of truth for the bulk-import sheets.
 * The template (help lines, dropdowns, guide limits), the parser and the validator all read this,
 * so the rules the admin SEES are the rules the system ENFORCES.
 *
 * required: 'yes'  -> always required
 *           'new'  -> required when the row creates something new (blank = "keep current" on updates)
 *           'no'   -> optional
 * kind:     text | int | money | decimal | bool | enum | image | list | animalRef | categoryRef | subcategoryRef | productRef
 */

export const MAX_ROWS = 500;

const col = (key, o) => ({ key, required: 'no', kind: 'text', ...o });

const imageCols = (n, requiredFirst) => Array.from({ length: n }, (_, i) =>
  col(`image_${i + 1}`, {
    kind: 'image',
    required: i === 0 && requiredFirst ? 'new' : 'no',
    rule: i === 0
      ? 'MAIN photo, shown first on the shop. A filename from your images ZIP, or a link (https://...). jpg, png or webp, up to 5MB.'
      : 'Extra photo. Same rules as image_1. Leave blank if not needed.',
    example: i === 0 ? 'collar-red-1.jpg' : i === 1 ? 'collar-red-2.jpg' : ''
  }));

const highlightCols = Array.from({ length: 4 }, (_, i) =>
  col(`highlight_${i + 1}`, {
    max: 80,
    rule: 'Short selling point shown as a chip under Add to Cart. Up to 80 characters.',
    example: i === 0 ? 'Handmade in India' : i === 1 ? 'Water resistant' : ''
  }));

const sectionCols = Array.from({ length: 4 }, (_, i) => [
  col(`section_${i + 1}_title`, {
    max: 120,
    rule: 'Heading of an info box on the product page (e.g. Materials, Care). Up to 120 characters.',
    example: i === 0 ? 'Materials' : ''
  }),
  col(`section_${i + 1}_body`, {
    max: 4000,
    rule: `Text of that info box. Needs section_${i + 1}_title. Up to 4000 characters.`,
    example: i === 0 ? 'Full-grain vegetable-tanned leather with brass fittings.' : ''
  })
]).flat();

export const SHEETS = {
  animals: {
    sheet: 'Animals',
    file: 'animals.csv',
    columns: [
      col('animal_name', { required: 'yes', min: 2, max: 40, rule: 'Name of the animal. 2 to 40 characters. Capital letters do not matter.', example: 'Rabbit' }),
      col('description', { max: 500, rule: 'Short text for the shop. Up to 500 characters.', example: 'Small pets that love to hop' }),
      col('image', { kind: 'image', rule: 'Cover picture. A filename from your images ZIP, or a link (https://...). jpg, png or webp, up to 5MB.', example: 'rabbit.jpg' }),
      col('display_order', { kind: 'int', min: 0, max: 9999, rule: 'Whole number. Lowest shows first. Leave blank to place it after the existing ones.', example: '5' }),
      col('is_active', { kind: 'bool', rule: 'TRUE = visible on the shop, FALSE = hidden. Blank means TRUE.', example: 'TRUE' })
    ]
  },
  categories: {
    sheet: 'Categories',
    file: 'categories.csv',
    columns: [
      col('animal', { required: 'yes', kind: 'animalRef', rule: 'The animal this category belongs to. Must already exist, or be listed on the Animals tab.', example: 'Dog' }),
      col('category_name', { required: 'yes', min: 2, max: 80, rule: 'Name of the category. 2 to 80 characters.', example: 'Collars' }),
      col('description', { max: 500, rule: 'Short text for the shop. Up to 500 characters.', example: 'Collars for every walk' }),
      col('image', { kind: 'image', rule: 'Cover picture. A filename from your images ZIP, or a link (https://...).', example: 'collars.jpg' }),
      col('display_order', { kind: 'int', min: 0, max: 9999, rule: 'Whole number. Lowest shows first. Blank = after the existing ones.', example: '1' }),
      col('group', { max: 40, rule: 'Optional key (letters, numbers, dashes) that lets the Shop All page combine same-type categories across animals, e.g. "toys".', example: 'collars' }),
      col('is_active', { kind: 'bool', rule: 'TRUE = visible, FALSE = hidden. Blank means TRUE.', example: 'TRUE' })
    ]
  },
  subcategories: {
    sheet: 'Subcategories',
    file: 'subcategories.csv',
    columns: [
      col('animal', { required: 'yes', kind: 'animalRef', rule: 'The animal. Must already exist, or be listed on the Animals tab.', example: 'Dog' }),
      col('category', { required: 'yes', kind: 'categoryRef', rule: 'The parent category. Must already exist under that animal, or be listed on the Categories tab.', example: 'Collars' }),
      col('subcategory_name', { required: 'yes', min: 2, max: 80, rule: 'Name of the subcategory. 2 to 80 characters. Cannot repeat a category name of the same animal.', example: 'Leather' }),
      col('description', { max: 500, rule: 'Short text for the shop. Up to 500 characters.', example: 'Handmade leather collars' }),
      col('image', { kind: 'image', rule: 'Cover picture. A filename from your images ZIP, or a link (https://...).', example: 'leather.jpg' }),
      col('display_order', { kind: 'int', min: 0, max: 9999, rule: 'Whole number. Lowest shows first. Blank = after the existing ones.', example: '1' }),
      col('group', { max: 40, rule: 'Optional grouping key, like on the Categories tab.', example: '' }),
      col('is_active', { kind: 'bool', rule: 'TRUE = visible, FALSE = hidden. Blank means TRUE.', example: 'TRUE' })
    ]
  },
  products: {
    sheet: 'Products',
    file: 'products.csv',
    columns: [
      col('product_code', { required: 'yes', kind: 'code', max: 30, rule: 'YOUR OWN unique code for this product. Letters, numbers, dash or underscore. Never repeat it. Used to link variants and to recognise the product on a re-upload.', example: 'COL-001' }),
      col('title', { required: 'new', min: 3, max: 200, rule: 'Product name. 3 to 200 characters.', example: 'Leather collar' }),
      col('description', { required: 'new', min: 10, max: 2000, rule: 'Full description. 10 to 2000 characters.', example: 'Handmade full-grain leather collar with brass fittings.' }),
      col('price', { required: 'new', kind: 'money', rule: 'Selling price in RUPEES. Digits only (up to 2 decimals). No ₹ sign, no commas.', example: '899' }),
      col('animal', { required: 'new', kind: 'animalRef', rule: 'Must already exist, or be listed on the Animals tab. Capital letters do not matter.', example: 'Dog' }),
      col('category', { required: 'new', kind: 'categoryRef', rule: 'Top-level category of that animal. Must already exist, or be on the Categories tab.', example: 'Collars' }),
      col('subcategory', { kind: 'subcategoryRef', rule: 'Optional. Must belong to the category above. Leave blank if none.', example: 'Leather' }),
      col('mrp', { kind: 'money', rule: 'Original price in rupees, shown crossed out. Optional. Should be higher than price.', example: '1199' }),
      col('stock', { kind: 'int', min: 0, max: 1000000, rule: 'Units in stock. ONLY for products WITHOUT variants. If the product has rows on the Variants tab, stock comes from those and this cell is ignored.', example: '40' }),
      ...imageCols(5, true),
      col('short_description', { max: 300, rule: 'One-liner shown on product cards. Up to 300 characters.', example: 'Soft, strong and made to last' }),
      col('brand_line', { max: 80, rule: 'Small line above the title, e.g. THE VELVET TAILS ATELIER. Up to 80 characters.', example: 'THE VELVET TAILS ATELIER' }),
      col('life_stage', { kind: 'enum', values: ['puppy', 'kitten', 'adult', 'senior'], rule: 'Pick one: puppy, kitten, adult or senior. Leave blank if it fits all.', example: 'adult' }),
      col('material', { max: 60, rule: 'Main material, used for filtering. Up to 60 characters.', example: 'Leather' }),
      col('color', { max: 40, rule: 'ONLY for products WITHOUT variants: the product colour. Up to 40 characters.', example: '' }),
      col('size', { max: 20, rule: 'ONLY for products WITHOUT variants: the product size. Up to 20 characters.', example: '' }),
      col('tags', { kind: 'list', rule: 'Search words separated with | (a vertical bar). Up to 20 tags.', example: 'leather|handmade|collar' }),
      col('badges', { kind: 'list', rule: 'Small labels on the product, separated with |. Up to 5.', example: 'Handcrafted' }),
      col('is_featured', { kind: 'bool', rule: 'TRUE to feature the product. Blank means FALSE.', example: 'FALSE' }),
      col('is_bestseller', { kind: 'bool', rule: 'TRUE to mark as bestseller. Blank means FALSE.', example: 'FALSE' }),
      col('is_active', { kind: 'bool', rule: 'TRUE = visible on the shop, FALSE = hidden. Blank means TRUE.', example: 'TRUE' }),
      col('length', { kind: 'decimal', rule: 'Packed length in cm, for shipping. Blank = 10.', example: '25' }),
      col('breadth', { kind: 'decimal', rule: 'Packed breadth in cm. Blank = 10.', example: '5' }),
      col('height', { kind: 'decimal', rule: 'Packed height in cm. Blank = 10.', example: '2' }),
      col('weight', { kind: 'decimal', rule: 'Packed weight in kg. Blank = 0.5.', example: '0.2' }),
      ...highlightCols,
      ...sectionCols,
      col('personalization_enabled', { kind: 'bool', rule: 'TRUE if the customer can add engraving. Blank means FALSE.', example: 'TRUE' }),
      col('personalization_label', { max: 40, rule: 'Name of the option, e.g. Engraving. Up to 40 characters. Blank = Engraving.', example: 'Engraving' }),
      col('personalization_max_lines', { kind: 'int', min: 1, max: 6, rule: 'How many lines of text, 1 to 6. Blank = 2.', example: '2' }),
      col('personalization_max_chars', { kind: 'int', min: 1, max: 60, rule: 'Characters per line, 1 to 60. Blank = 20.', example: '20' }),
      col('personalization_fee', { kind: 'money', rule: 'Extra charge per item in RUPEES. Blank = included free.', example: '99' }),
      col('personalization_required', { kind: 'bool', rule: 'TRUE if the customer MUST enter engraving text. Blank means FALSE.', example: 'FALSE' }),
      col('personalization_instructions', { max: 300, rule: 'Help text shown to the customer. Up to 300 characters.', example: 'Letters and numbers only' }),
      col('related_codes', { kind: 'list', rule: 'Products to show under "Complete the look": their product codes separated with | (up to 12). Codes from the "Existing products" tab or from this file. Blank = no change.', example: 'VT-0002|LEASH-001' })
    ]
  },
  variants: {
    sheet: 'Variants',
    file: 'variants.csv',
    columns: [
      col('product_code', { required: 'yes', kind: 'productRef', rule: 'The product this option belongs to. Must match a product_code on the Products tab.', example: 'COL-001' }),
      col('color', { max: 40, rule: 'Colour name. Up to 40 characters. Each option needs a colour and/or a size.', example: 'Red' }),
      col('size', { max: 20, rule: 'Size label such as S, M, L. Up to 20 characters.', example: 'M' }),
      col('color_hex', { max: 7, rule: 'Optional colour code like #C0392B (6 hex digits after #).', example: '#C0392B' }),
      col('size_range', { max: 40, rule: 'Optional note for the size, e.g. 12" - 16".', example: '12" - 16"' }),
      col('stock', { required: 'yes', kind: 'int', min: 0, max: 1000000, rule: 'Units in stock for THIS option. Whole number, 0 or more.', example: '15' }),
      col('variant_price', { kind: 'money', rule: 'Price of this option in rupees. Blank = same as the product price.', example: '' }),
      col('variant_mrp', { kind: 'money', rule: 'Original price of this option in rupees. Blank = same as the product.', example: '' }),
      col('variant_sku', { max: 40, rule: 'Optional stock code. Must be unique across the whole shop. Blank = made automatically.', example: '' }),
      col('is_active', { kind: 'bool', rule: 'TRUE = customers can choose it, FALSE = hidden. Blank means TRUE.', example: 'TRUE' })
    ]
  }
};

export const SHEET_KEYS = Object.keys(SHEETS);

export const requiredLabel = (c) =>
  c.required === 'yes' ? 'REQUIRED'
    : c.required === 'new' ? 'REQUIRED for new items'
      : 'OPTIONAL';

/** how a column description reads under "Required?" -- used in the limits table of the Guide */
export const limitText = (c) => {
  const parts = [];
  if (c.min && c.max) parts.push(`${c.min} to ${c.max} ${c.kind === 'int' ? '' : 'characters'}`.trim());
  else if (c.max) parts.push(`up to ${c.max} ${c.kind === 'int' || c.kind === 'decimal' ? '' : 'characters'}`.trim());
  if (c.kind === 'money') parts.push('rupees, digits only');
  if (c.kind === 'bool') parts.push('TRUE or FALSE');
  if (c.kind === 'enum') parts.push(c.values.join(' / '));
  if (c.kind === 'list') parts.push('separated with |');
  return parts.join(', ') || '-';
};
