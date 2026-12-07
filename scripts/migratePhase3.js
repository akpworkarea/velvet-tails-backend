// backend/scripts/migratePhase3.js
//
// Phase 3 adds collections, banners, search log, waitlist and contact messages. NODE_ENV=production runs with
// autoIndex OFF, so their indexes (unique waitlist entries, unique collection slugs, contact references,
// the 90-day search-log expiry …) must be created explicitly. This script ONLY creates missing indexes:
// it never drops or changes anything, and no data is touched. Safe to re-run.
//
// Usage:
//   node scripts/migratePhase3.js           dry run: lists the indexes that would be created
//   node scripts/migratePhase3.js --apply   create them

import 'dotenv/config';
import mongoose from 'mongoose';
import Collection from '../models/Collection.js';
import Banner from '../models/Banner.js';
import SearchLog from '../models/SearchLog.js';
import Waitlist from '../models/Waitlist.js';
import ContactMessage from '../models/ContactMessage.js';
import User from '../models/User.js';

const APPLY = process.argv.includes('--apply');
if (APPLY && process.env.NODE_ENV === 'production' && !process.argv.includes('--i-know-this-is-prod')) {
  console.error('Refusing to write in production without --i-know-this-is-prod');
  process.exit(1);
}

await mongoose.connect(process.env.MONGO_URI, { autoIndex: false });
let total = 0;

for (const M of [Collection, Banner, SearchLog, Waitlist, ContactMessage, User]) {
  let missing = [];
  try {
    const diff = await M.diffIndexes();                      // { toCreate, toDrop }
    missing = diff.toCreate.map((i) => i.name || JSON.stringify(i));
  } catch {                                                   // collection does not exist yet: everything is missing
    missing = M.schema.indexes().map(([k]) => Object.keys(k).join('_'));
  }
  total += missing.length;
  console.log(`${APPLY ? '' : '[dry-run] '}${M.modelName}: ${missing.length ? 'create ' + missing.join(', ') : 'indexes OK'}`);
  if (APPLY) await M.createIndexes();                         // create-only: never drops anything
}

console.log(APPLY ? `\nDone (${total} indexes created).` : `\n${total} indexes would be created. Re-run with --apply.`);
await mongoose.disconnect();
