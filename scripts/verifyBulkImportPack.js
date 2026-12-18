/**
 * READ-ONLY regression check for the bulk-import test pack. Writes nothing to the database.
 *
 *   node scripts/verifyBulkImportPack.js <path-to-pack-folder> [--file 01]
 *
 * For every workbook in <pack>/excel it runs the real parser + validator against your CURRENT database and compares
 * the status of every row (ready / warning / confirm / error / exists / skipped + create/update) with
 * <pack>/tools/expected.json.  Run it before and after you change the importer: any difference is printed.
 *
 * Database state each file expects:
 *   01, 04, 05 : the freshly seeded demo catalog (seedDemoCatalog.js --apply), with NOTHING imported yet
 *   02, 03     : the database right after 01 was imported with "approve all" (see TEST_PLAN.md)
 * A file run against the wrong state will, of course, differ. That is not a bug.
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { parseWorkbook } from '../utils/bulkImport/parse.js';
import { loadSnapshot } from '../utils/bulkImport/snapshot.js';
import { validate } from '../utils/bulkImport/validate.js';
import { openZip } from '../utils/bulkImport/images.js';

const [, , packDir, ...rest] = process.argv;
if (!packDir) { console.error('Usage: node scripts/verifyBulkImportPack.js <pack-folder> [--file 01]'); process.exit(1); }
const only = rest.includes('--file') ? rest[rest.indexOf('--file') + 1] : null;
const expected = JSON.parse(fs.readFileSync(path.join(packDir, 'tools', 'expected.json'), 'utf8'));
await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
console.log(`Database: ${mongoose.connection.name}  (read-only)\n`);

let totalBad = 0;
for (const [file, configs] of Object.entries(expected)) {
  if (file.startsWith('_') || (only && !file.startsWith(only))) continue;
  const parsed = await parseWorkbook(fs.readFileSync(path.join(packDir, 'excel', file)));
  const images = openZip(path.join(packDir, 'images', 'images.zip'));
  for (const [cfg, rows] of Object.entries(configs)) {
    const [mode, stock] = cfg.split('+');
    const snapshot = await loadSnapshot(parsed.sheets);
    const plan = validate({ sheets: parsed.sheets, snapshot, images, mode, updateStock: stock === 'stock', fileIssues: [...parsed.issues, ...(images.issues || [])] });
    const got = Object.fromEntries(plan.items.map((i) => [i.id, `${i.status}/${i.action}`]));
    const bad = Object.entries(rows).filter(([id, want]) => got[id] !== want);
    totalBad += bad.length;
    console.log(`${bad.length ? 'DIFF' : ' OK '}  ${file}  mode ${mode}${stock ? ' + update stock' : ''}   ${Object.keys(rows).length - bad.length}/${Object.keys(rows).length} rows as expected`);
    for (const [id, want] of bad.slice(0, 15)) console.log(`        ${id}: expected ${want}, got ${got[id] || 'nothing'}`);
  }
}
await mongoose.disconnect();
process.exit(totalBad ? 2 : 0);
