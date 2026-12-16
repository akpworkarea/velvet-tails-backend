import ExcelJS from 'exceljs';
import { parse as csvParse } from 'csv-parse/sync';
import { SHEETS, SHEET_KEYS, MAX_ROWS } from './columns.js';

/**
 * Turns an uploaded .xlsx or set of .csv files into plain rows:
 *   { sheets: { products: { rows: [{ row: 7, cells: { title: 'x', ... } }] }, ... }, issues: [...] }
 * `row` is the real row number in the admin's file, so error messages point at the right line.
 * Help lines (rows whose first cell starts with "#") and empty rows are skipped.
 */

export const normHeader = (h) => String(h ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_#]/g, '');

const keyFromSheetName = (name) => {
  const n = normHeader(name);
  return SHEET_KEYS.find((k) => k === n) || null;
};

const cellText = (v) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('').trim();
    if ('result' in v) return cellText(v.result);     // formula
    if ('text' in v) return cellText(v.text);         // hyperlink
    if ('error' in v) return String(v.error);
  }
  return String(v).trim();
};

/** grid: [{ rowNumber, values: string[] }] in file order */
const buildSheet = (kind, grid, sheetLabel) => {
  const def = SHEETS[kind];
  const known = new Set(def.columns.map((c) => c.key));
  const issues = [];
  const nonEmpty = grid.filter((r) => r.values.some((v) => v !== ''));
  if (!nonEmpty.length) return { rows: [], issues };

  // find the row that holds the column names (normally row 1)
  let headerIdx = -1;
  for (let i = 0; i < Math.min(grid.length, 15); i++) {
    const hits = grid[i].values.filter((v) => known.has(normHeader(v))).length;
    if (hits >= 2) { headerIdx = i; break; }
  }
  if (headerIdx === -1) {   // a one-column sheet (e.g. only animal_name) is fine if that column is an always-required one
    const mustHave = new Set(def.columns.filter((c) => c.required === 'yes').map((c) => c.key));
    for (let i = 0; i < Math.min(grid.length, 15); i++) {
      if (grid[i].values.some((v) => mustHave.has(normHeader(v)))) { headerIdx = i; break; }
    }
  }
  if (headerIdx === -1) {
    issues.push({ level: 'error', sheet: kind, message: `Could not find the column names on the "${sheetLabel}" tab. Use the downloaded template and keep row 1 as it is.` });
    return { rows: [], issues };
  }

  const colIndex = {};          // key -> column position
  const dupes = [];
  const unknown = [];
  grid[headerIdx].values.forEach((raw, i) => {
    const h = normHeader(raw);
    if (!h || h === '#') return;
    if (!known.has(h)) { unknown.push(String(raw).trim()); return; }
    if (h in colIndex) dupes.push(h); else colIndex[h] = i;
  });
  if (unknown.length) issues.push({ level: 'warning', sheet: kind, message: `Unknown column(s) on "${sheetLabel}" will be ignored: ${unknown.join(', ')}` });
  if (dupes.length) issues.push({ level: 'warning', sheet: kind, message: `Column(s) appear twice on "${sheetLabel}", only the first is used: ${[...new Set(dupes)].join(', ')}` });

  const rows = [];
  for (const r of grid.slice(headerIdx + 1)) {
    const first = r.values[0] ?? '';
    if (String(first).startsWith('#')) continue;            // help line
    if (!r.values.some((v) => v !== '')) continue;         // empty row
    const cells = {};
    for (const [key, i] of Object.entries(colIndex)) cells[key] = r.values[i] ?? '';
    rows.push({ row: r.rowNumber, cells });
  }

  if (rows.length) {
    // only ALWAYS-required columns must exist; 'required for new items' columns may be left out of an update-only sheet (the validator checks each row)
    const missing = def.columns.filter((c) => c.required === 'yes' && !(c.key in colIndex)).map((c) => c.key);
    if (missing.length) {
      issues.push({ level: 'error', sheet: kind, message: `The "${sheetLabel}" tab is missing required column(s): ${missing.join(', ')}. Use the downloaded template.` });
      return { rows: [], issues };
    }
  }
  if (rows.length > MAX_ROWS) {
    issues.push({ level: 'error', sheet: kind, message: `The "${sheetLabel}" tab has ${rows.length} rows. The maximum is ${MAX_ROWS} per upload. Please split the file.` });
    return { rows: [], issues };
  }
  return { rows, issues };
};

const emptyResult = () => ({ sheets: Object.fromEntries(SHEET_KEYS.map((k) => [k, { rows: [] }])), issues: [] });

export async function parseWorkbook(buffer) {
  const out = emptyResult();
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    out.issues.push({ level: 'error', sheet: null, message: 'This file could not be read as an Excel workbook (.xlsx). Please use the downloaded template.' });
    return out;
  }
  wb.eachSheet((ws) => {
    const kind = keyFromSheetName(ws.name);
    if (!kind) return;                                   // Guide, Existing catalog, Lists ...
    const grid = [];
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const values = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => { values[colNumber - 1] = cellText(cell.value); });
      grid.push({ rowNumber, values: Array.from(values, (v) => v ?? '') });
    });
    const res = buildSheet(kind, grid, ws.name);
    out.sheets[kind] = { rows: res.rows };
    out.issues.push(...res.issues);
  });
  return out;
}

const detectDelimiter = (text) => {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const counts = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
};

/** files: { animals?: Buffer, categories?: Buffer, subcategories?: Buffer, products?: Buffer, variants?: Buffer } */
export function parseCsvFiles(files) {
  const out = emptyResult();
  for (const kind of SHEET_KEYS) {
    const buf = files[kind];
    if (!buf) continue;
    const text = buf.toString('utf8').replace(/^\uFEFF/, '');
    let records;
    try {
      records = csvParse(text, {
        delimiter: detectDelimiter(text), relax_column_count: true, skip_empty_lines: false,
        info: true, relax_quotes: true
      });
    } catch (e) {
      out.issues.push({ level: 'error', sheet: kind, message: `${SHEETS[kind].file} could not be read as CSV (${e.message}).` });
      continue;
    }
    let prevEnd = 0;
    const grid = records.map(({ record, info }) => {
      const rowNumber = prevEnd + 1;
      prevEnd = info.lines;
      return { rowNumber, values: record.map((v) => String(v ?? '').trim()) };
    });
    const res = buildSheet(kind, grid, SHEETS[kind].file);
    out.sheets[kind] = { rows: res.rows };
    out.issues.push(...res.issues);
  }
  return out;
}
