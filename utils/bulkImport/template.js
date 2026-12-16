import ExcelJS from 'exceljs';
import AdmZip from 'adm-zip';
import { SHEETS, SHEET_KEYS, MAX_ROWS, requiredLabel, limitText } from './columns.js';

/**
 * Builds the downloadable templates.
 *   Excel (recommended): Guide, Existing catalog, Animals, Categories, Subcategories, Products, Variants
 *   CSV: a ZIP with animals.csv, categories.csv, subcategories.csv, products.csv, variants.csv (to fill and upload)
 *        plus guide.csv and existing_catalog.csv (read-only, never uploaded)
 *
 * Every fill-in tab has the column names in row 1 and three help lines under it
 * (required?, rule, example). Help lines start with "#" in the first column and are ignored on upload.
 * Real data starts on row 5.
 */

const FIRST_DATA_ROW = 5;
const LAST_DATA_ROW = FIRST_DATA_ROW + MAX_ROWS - 1;

/* ------------------------------------------------------------------ */
/*  Guide text (shared by Excel and CSV)                              */
/* ------------------------------------------------------------------ */
export const guideLines = () => {
  const L = [];
  const h = (text) => L.push({ h: text });
  const kv = (k, v) => L.push({ k, v });

  h('BULK IMPORT GUIDE');
  kv('Read this once', 'It explains how to fill the tabs. Nothing is saved when you upload: you first see a check with every problem listed, and only then click Import.');

  h('1. WHAT THIS FILE DOES');
  kv('New catalog items', 'Use the Animals, Categories and Subcategories tabs ONLY for animals, categories or subcategories that do not exist yet. The "Existing catalog" tab lists what is already in the shop.');
  kv('Products', 'Use the Products tab for products (one row per product) and the Variants tab for colour / size options.');
  kv('Use only what you need', 'Any tab can stay empty. At least one tab must have rows.');

  h('2. THE STEPS');
  kv('Step 1', 'Look at the "Existing catalog" tab. Add anything new on Animals, Categories and Subcategories.');
  kv('Step 2', 'Fill the Products tab (one row per product). If a product has colours or sizes, add one row per option on the Variants tab.');
  kv('Step 3', 'Photos: put them in one folder, give them clear names (collar-red-1.jpg), and zip the folder. Or paste image links (https://...) instead and skip the ZIP.');
  kv('Step 4', 'In the admin panel choose the mode (see section 7), upload this file (and the ZIP) and click "Check file".');
  kv('Step 5', 'Read the check. Fix problems on screen (or in this file and upload again). Then click Import.');

  h('3. THE TABS');
  kv('Guide', 'This page. Ignored on upload.');
  kv('Existing catalog', 'Read-only list of the animals, categories and subcategories that exist right now. Ignored on upload.');
  kv('Animals', 'NEW animals only. One row per animal.');
  kv('Categories', 'NEW categories only. Each row says which animal it belongs to.');
  kv('Subcategories', 'NEW subcategories only. Each row says its animal and its category.');
  kv('Products', 'One row per product.');
  kv('Variants', 'One row per colour / size option of a product. Leave empty for products without options.');

  h('4. THE GOLDEN RULES');
  kv('Do not rename', 'Do not rename tabs or column names, and keep row 1 (column names). Delete a column only if it is not marked REQUIRED.');
  kv('Grey help lines', 'The three lines under the column names (Required?, Rule, Example) start with # and are ignored. Keep or delete them. Type your own rows from row 5 down.');
  kv('Names', 'Capital letters and extra spaces do not matter: Dog, DOG and " dog " are the same animal. Spelling does matter. If a name is not found, the check suggests the closest ones.');
  kv('Prices', 'In RUPEES, digits only: 899 or 899.50. No ₹ sign, no commas, no letters.');
  kv('Yes / no cells', 'Type TRUE or FALSE.');
  kv('Lists', 'Tags and badges are separated with | (vertical bar), like leather|handmade|collar.');
  kv('No gaps', 'Do not leave empty rows between entries on Animals, Categories, Subcategories and Products. The dropdown lists stop at the first gap.');
  kv('Size of one upload', `Up to ${MAX_ROWS} rows per tab.`);

  h('5. HOW NAMES ARE CHECKED');
  kv('The order', 'For every product row the check goes: animal, then the category inside that animal, then the subcategory inside that category, then the product. If one step fails, you see that one problem first.');
  kv('Where names may come from', 'An animal, category or subcategory used on a row must already exist in the shop OR be listed on its tab in this same file. Only the Animals / Categories / Subcategories tabs can create something new, so a typo on the Products tab can never create a wrong category.');
  kv('Similar new names', 'If a NEW name looks very much like an existing one (for example "Ca" next to "Cat"), you are asked to confirm it before it is created.');
  kv('One name per animal', 'Inside one animal a name can be used only once: a subcategory cannot have the same name as a category of that animal.');

  h('6. PHOTOS');
  kv('Main photo', 'image_1 is the MAIN photo shown first on the shop. It is required for every new product. image_2 to image_5 are optional extra photos (maximum 5 photos).');
  kv('Format and size', 'jpg, jpeg, png or webp, each up to 5MB.');
  kv('Filenames', 'Type the filename exactly as it is in the ZIP. Capital letters and folders inside the ZIP do not matter, but two files with the same name are not allowed.');
  kv('Links', 'Instead of a filename you may paste a link that starts with https://. Links are fetched when you click Import.');
  kv('Cover pictures', 'Animals, categories and subcategories can have one cover picture each, in the same way (optional).');

  h('7. THE MODES (chosen on the upload page)');
  kv('Mode A: add new only', 'Existing animals, categories, subcategories and products are NEVER changed, whatever this file says. The safest choice.');
  kv('Mode B: add new and update existing, with review', 'New things are created. Existing things are updated with the cells you filled in, and you see every change as "before -> after" and approve it first.');
  kv('Mode C: add new and update existing, no review', 'Same as B but updates are applied straight away with no review screen. Rows with errors are skipped. Rows that need a human decision (similar names, possible duplicates) are also skipped. Use it only when you are sure of the file.');
  kv('How existing items are found (B and C)', 'Animals, categories and subcategories by name. Products by product_code. Options by product_code + colour + size. Renaming something needs the dashboard.');
  kv('Blank cells', 'In B and C a blank cell NEVER erases anything: the current value stays.');
  kv('Photos on update', 'If you fill image_1 (and others) for an existing product, ALL its photos are replaced. If the image cells are blank the photos stay.');
  kv('Stock on update', 'Stock of existing products and options is only changed if "Also update stock" is ticked on the upload page. New products and new options always get the stock from the file.');
  kv('Never deleted', 'The import never deletes anything. A product made by hand (it has no product_code) is never touched.');

  h('8. VARIANTS (colour / size options)');
  kv('Product without options', 'Only on the Products tab. Type its stock there.');
  kv('Product with options', 'One row on the Products tab, and one row per option on the Variants tab. Use the same product_code on every row. The product stock is the total of its options, so the stock cell on the Products tab is ignored.');
  kv('Each option', 'Needs a colour and/or a size. The same colour + size cannot appear twice for one product. variant_price blank = the product price. variant_sku blank = made automatically; if you type one it must be unique across the whole shop.');

  h('9. WHAT THE CHECK TELLS YOU');
  kv('Ready', 'Will be created.');
  kv('Already exists', 'Matched something that exists. In mode A it is left alone.');
  kv('Warning', 'Worth knowing but not blocking, for example "image_2 not found, the product will have 1 photo".');
  kv('Needs confirmation', 'Might be a mistake (a similar name or a possible duplicate product). It is created only if you confirm it.');
  kv('Error', 'Cannot be imported. The message says exactly what to fix. One error never stops the other rows.');

  h('10. COMMON MISTAKES');
  kv('Price typed with letters or ₹', 'Type 899, not ₹899 or 8,99 or 89o.');
  kv('Category not found', 'Check the spelling against the "Existing catalog" tab, or add it on the Categories tab.');
  kv('Photo not found', 'The name in image_1 must match a file in the ZIP exactly (capitals do not matter). Check the extension.');
  kv('Product code repeated', 'Each product needs its own product_code.');
  kv('Option not linked', 'The product_code on the Variants tab must also be on the Products tab.');

  h('11. EVERY COLUMN AND ITS LIMITS');
  for (const key of SHEET_KEYS) {
    for (const c of SHEETS[key].columns) kv(`${SHEETS[key].sheet} > ${c.key}`, `${requiredLabel(c)} | ${limitText(c)} | ${c.rule}`);
  }

  h('12. A SMALL EXAMPLE');
  kv('Products tab', 'COL-001 | Leather collar | description | 899 | Dog | Collars | Leather | image_1 = collar-red-1.jpg | image_2 = collar-red-2.jpg');
  kv('Variants tab', 'COL-001 | Red | S | stock 20      COL-001 | Red | M | stock 15      COL-001 | Blue | M | stock 10   (total stock 45)');
  kv('Products tab', 'BAN-001 | Cat bandana set | description | 499 | Cat | Accessories | stock 40 | image_1 = bandana-1.jpg   (no options, so nothing on the Variants tab)');
  return L;
};

/* ------------------------------------------------------------------ */
/*  "Existing catalog" rows (read-only reference)                      */
/* ------------------------------------------------------------------ */
export const existingCatalogRows = ({ animals = [], categories = [] } = {}) => {
  const rows = [['Animal', 'Category', 'Subcategory', 'Visible', 'Display order']];
  const yes = (b) => (b === false ? 'no' : 'yes');
  const sortFn = (a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || String(a.name).localeCompare(String(b.name));
  for (const a of [...animals].sort(sortFn)) {
    const tops = categories.filter((c) => String(c.petType) === String(a._id) && !c.parent).sort(sortFn);
    if (!tops.length) { rows.push([a.name, '', '', yes(a.isActive), a.sortOrder ?? 0]); continue; }
    for (const t of tops) {
      const subs = categories.filter((c) => String(c.parent) === String(t._id)).sort(sortFn);
      if (!subs.length) { rows.push([a.name, t.name, '', yes(t.isActive), t.sortOrder ?? 0]); continue; }
      for (const s of subs) rows.push([a.name, t.name, s.name, yes(s.isActive), s.sortOrder ?? 0]);
    }
  }
  return rows;
};

/* ------------------------------------------------------------------ */
/*  Excel                                                             */
/* ------------------------------------------------------------------ */
const colLetter = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - m) / 26); } return s; };
const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
const TEXTY = new Set(['text', 'image', 'code', 'animalRef', 'categoryRef', 'subcategoryRef', 'productRef', 'list', 'enum', 'bool']);

const STYLE = {
  head: { fill: 'FF1F2937', font: 'FFFFFFFF' },
  req: { fill: 'FFDBEAFE', font: 'FF1E40AF' },
  opt: { fill: 'FFF3F4F6', font: 'FF4B5563' },
  help: { font: 'FF4B5563' },
  example: { font: 'FF6B7280' },
  side: { fill: 'FFE5E7EB', font: 'FF6B7280' }
};
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

const NUMERIC_KINDS = new Set(['int', 'money', 'decimal']);
const asCell = (kind, v) => (NUMERIC_KINDS.has(kind) && /^-?\d+(\.\d+)?$/.test(String(v)) ? Number(v) : String(v ?? ''));

/** data (optional) = { products: [{ row, cells }], ... } -> rows are written from row 5 down, in row order */
export async function buildWorkbook(catalog = {}, data = null) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Bulk import template';
  wb.created = new Date();

  /* ---- Guide ---- */
  const guide = wb.addWorksheet('Guide', { properties: { tabColor: { argb: 'FF2563EB' } } });
  guide.columns = [{ width: 38 }, { width: 120 }];
  for (const line of guideLines()) {
    if (line.h) {
      const r = guide.addRow([line.h]);
      guide.mergeCells(r.number, 1, r.number, 2);
      r.getCell(1).font = { bold: true, size: line.h === 'BULK IMPORT GUIDE' ? 16 : 12, color: { argb: 'FFFFFFFF' } };
      r.getCell(1).fill = fill('FF1F2937');
      r.height = line.h === 'BULK IMPORT GUIDE' ? 28 : 22;
      r.alignment = { vertical: 'middle' };
    } else {
      const r = guide.addRow([line.k, line.v]);
      r.getCell(1).font = { bold: true };
      r.alignment = { wrapText: true, vertical: 'top' };
      r.height = Math.max(18, Math.ceil(String(line.v).length / 115) * 15 + 4);
    }
  }
  guide.views = [{ state: 'frozen', ySplit: 0 }];

  /* ---- Existing catalog ---- */
  const exWs = wb.addWorksheet('Existing catalog', { properties: { tabColor: { argb: 'FF6B7280' } } });
  exWs.columns = [{ width: 24 }, { width: 28 }, { width: 28 }, { width: 10 }, { width: 14 }];
  const exRows = existingCatalogRows(catalog);
  exRows.forEach((r, i) => {
    const row = exWs.addRow(r);
    if (i === 0) { row.font = { bold: true, color: { argb: 'FFFFFFFF' } }; row.eachCell((c) => { c.fill = fill('FF1F2937'); }); }
  });
  exWs.views = [{ state: 'frozen', ySplit: 1 }];
  exWs.getCell('G1').value = 'Read-only list of what exists now. This tab is ignored when you upload.';
  exWs.getCell('G1').font = { italic: true, color: { argb: 'FF6B7280' } };

  /* ---- Lists (hidden): existing names first, then names typed on the tabs of this same file ---- */
  const lists = wb.addWorksheet('Lists', { state: 'hidden' });
  const uniq = (arr) => [...new Map(arr.map((n) => [String(n).toLowerCase(), n])).values()].sort((a, b) => String(a).localeCompare(String(b)));
  const animalsEx = uniq((catalog.animals || []).map((a) => a.name));
  const catsEx = uniq((catalog.categories || []).filter((c) => !c.parent).map((c) => c.name));
  const subsEx = uniq((catalog.categories || []).filter((c) => c.parent).map((c) => c.name));
  const LIST_LEN = 600;
  const fillList = (colIdx, existing, sheetName, srcCol) => {
    existing.forEach((n, i) => { lists.getCell(i + 1, colIdx).value = n; });
    for (let k = 0; k < MAX_ROWS; k++) {
      const srcRow = FIRST_DATA_ROW + k;
      lists.getCell(existing.length + k + 1, colIdx).value = { formula: `IF('${sheetName}'!$${srcCol}${srcRow}="","",'${sheetName}'!$${srcCol}${srcRow})` };
    }
  };
  fillList(1, animalsEx, 'Animals', 'B');
  fillList(2, catsEx, 'Categories', 'C');
  fillList(3, subsEx, 'Subcategories', 'D');
  const listFormula = (col) => `OFFSET(Lists!$${col}$1,0,0,MAX(1,COUNTIF(Lists!$${col}$1:$${col}$${LIST_LEN + 600},"?*")),1)`;
  const REF_LIST = { animalRef: listFormula('A'), categoryRef: listFormula('B'), subcategoryRef: listFormula('C') };

  /* ---- fill-in tabs ---- */
  for (const key of SHEET_KEYS) {
    const def = SHEETS[key];
    const ws = wb.addWorksheet(def.sheet, { properties: { tabColor: { argb: key === 'products' || key === 'variants' ? 'FF16A34A' : 'FFF59E0B' } } });
    const cols = def.columns;
    ws.columns = [{ width: 12 }, ...cols.map((c) => ({ width: Math.min(40, Math.max(16, Math.round(String(c.rule || '').length / 4))) }))];

    const rowNames = ws.addRow(['#', ...cols.map((c) => c.key)]);
    const rowReq = ws.addRow(['# Required?', ...cols.map((c) => requiredLabel(c))]);
    const rowRule = ws.addRow(['# Rule', ...cols.map((c) => c.rule || '')]);
    const rowEx = ws.addRow(['# Example', ...cols.map((c) => c.example || '')]);

    rowNames.eachCell((c, i) => { c.font = { bold: true, color: { argb: i === 1 ? STYLE.side.font : STYLE.head.font } }; c.fill = fill(i === 1 ? STYLE.side.fill : STYLE.head.fill); c.alignment = { vertical: 'middle' }; });
    rowReq.eachCell((c, i) => {
      if (i === 1) { c.font = { bold: true, color: { argb: STYLE.side.font } }; c.fill = fill(STYLE.side.fill); return; }
      const required = cols[i - 2].required !== 'no';
      c.font = { bold: true, size: 9, color: { argb: required ? STYLE.req.font : STYLE.opt.font } };
      c.fill = fill(required ? STYLE.req.fill : STYLE.opt.fill);
      c.alignment = { wrapText: true, vertical: 'middle' };
    });
    rowRule.eachCell((c, i) => { c.font = { size: 9, color: { argb: i === 1 ? STYLE.side.font : STYLE.help.font } }; c.alignment = { wrapText: true, vertical: 'top' }; if (i === 1) c.fill = fill(STYLE.side.fill); });
    rowEx.eachCell((c, i) => { c.font = { italic: true, size: 9, color: { argb: i === 1 ? STYLE.side.font : STYLE.example.font } }; c.alignment = { wrapText: true, vertical: 'top' }; if (i === 1) c.fill = fill(STYLE.side.fill); });
    const longest = Math.max(...cols.map((c, i) => Math.ceil(String(c.rule || '').length / (ws.getColumn(i + 2).width * 1.05))));
    rowRule.height = Math.max(40, longest * 12 + 6);
    rowReq.height = 28;
    rowNames.height = 22;
    rowEx.height = 30;

    cols.forEach((c, i) => {
      const colNo = i + 2;
      const letter = colLetter(colNo);
      // hover note on the header
      ws.getCell(1, colNo).note = { texts: [{ text: `${requiredLabel(c)}\n${c.rule || ''}${c.example ? `\nExample: ${c.example}` : ''}` }] };
      if (TEXTY.has(c.kind)) ws.getColumn(colNo).numFmt = '@';

      const range = `${letter}${FIRST_DATA_ROW}:${letter}${LAST_DATA_ROW}`;
      const base = { allowBlank: true, showInputMessage: true, promptTitle: clip(c.key, 32), prompt: clip(c.rule || '', 250), showErrorMessage: true, errorStyle: 'stop', errorTitle: clip(c.key, 32) };
      let v = null;
      if (c.kind === 'bool') v = { ...base, type: 'list', formulae: ['"TRUE,FALSE"'], error: 'Type TRUE or FALSE.' };
      else if (c.kind === 'enum') v = { ...base, type: 'list', formulae: [`"${c.values.join(',')}"`], error: `Pick one of: ${c.values.join(', ')}.` };
      else if (c.kind === 'int') v = { ...base, type: 'whole', operator: 'between', formulae: [c.min ?? 0, c.max ?? 1000000], error: `Whole number from ${c.min ?? 0} to ${c.max ?? 1000000}, digits only.` };
      else if (c.kind === 'money') v = { ...base, type: 'decimal', operator: 'between', formulae: [0, 10000000], error: 'Digits only, in rupees (like 899 or 899.50). No ₹ sign or commas.' };
      else if (c.kind === 'decimal') v = { ...base, type: 'decimal', operator: 'between', formulae: [0, 1000], error: 'A number, 0 or more (like 12.5).' };
      else if (REF_LIST[c.kind]) v = { ...base, type: 'list', formulae: [REF_LIST[c.kind]], errorStyle: 'warning', error: 'This name is not in the list. It must exist already or be on the matching tab of this file. Keep it anyway?' };
      else if (c.kind === 'productRef') v = { ...base, type: 'list', formulae: [`OFFSET(Products!$B$${FIRST_DATA_ROW},0,0,MAX(1,COUNTIF(Products!$B$${FIRST_DATA_ROW}:$B$${LAST_DATA_ROW},"?*")),1)`], errorStyle: 'warning', error: 'This code is not on the Products tab. Keep it anyway?' };
      else if (c.max && c.kind !== 'list' && c.kind !== 'image') v = { ...base, type: 'textLength', operator: 'between', formulae: [c.min ?? 0, c.max], error: `${c.min ? `${c.min} to ` : 'Up to '}${c.max} characters.` };
      else v = { ...base };
      if (v.type) ws.dataValidations.add(range, v);
    });

    ws.views = [{ state: 'frozen', xSplit: 2, ySplit: 4 }];

    const rows = [...(data?.[key] || [])].sort((x, y) => x.row - y.row);
    rows.forEach((r, i) => {
      cols.forEach((c, ci) => {
        const v = r.cells?.[c.key];
        if (v !== undefined && v !== '') ws.getCell(FIRST_DATA_ROW + i, ci + 2).value = asCell(c.kind, v);
      });
    });
  }
  return wb.xlsx.writeBuffer();
}

/* ------------------------------------------------------------------ */
/*  CSV                                                               */
/* ------------------------------------------------------------------ */
const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (rows) => Buffer.from(`\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`, 'utf8');

export function buildCsvZip(catalog = {}, data = null) {
  const zip = new AdmZip();
  for (const key of SHEET_KEYS) {
    const cols = SHEETS[key].columns;
    zip.addFile(SHEETS[key].file, toCsv([
      ['#', ...cols.map((c) => c.key)],
      ['#Required?', ...cols.map((c) => requiredLabel(c))],
      ['#Rule', ...cols.map((c) => c.rule || '')],
      ['#Example', ...cols.map((c) => c.example || '')],
      ...[...(data?.[key] || [])].sort((x, y) => x.row - y.row).map((r) => ['', ...cols.map((c) => r.cells?.[c.key] ?? '')])
    ]));
  }
  zip.addFile('guide.csv', toCsv([['Topic', 'Explanation'], ...guideLines().map((l) => (l.h ? [l.h, ''] : [l.k, l.v]))]));
  zip.addFile('existing_catalog.csv', toCsv(existingCatalogRows(catalog)));
  zip.addFile('READ_ME_FIRST.txt', Buffer.from(
    'Fill in animals.csv, categories.csv, subcategories.csv, products.csv and variants.csv, then upload them in the admin panel.\r\n' +
    'You only need the files you use. products.csv is where most people start.\r\n' +
    'guide.csv and existing_catalog.csv are for reading only. Do NOT upload them.\r\n' +
    'Lines that start with # are help lines and are ignored. Type your own rows below them.\r\n', 'utf8'));
  return zip.toBuffer();
}
