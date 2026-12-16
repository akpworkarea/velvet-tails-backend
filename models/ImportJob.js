import mongoose from 'mongoose';

/**
 * One bulk-import attempt: the checked plan (the "draft"), its progress, and its results.
 * The uploaded images ZIP lives on disk in `workDir` until the import finishes or the draft expires.
 */
const ImportJobSchema = new mongoose.Schema({
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  mode: { type: String, enum: ['A', 'B', 'C'], required: true },   // A add new only | B add+update with review | C add+update, no review
  updateStock: { type: Boolean, default: false },
  status: { type: String, enum: ['checked', 'importing', 'done', 'failed', 'discarded'], default: 'checked', index: true },
  format: { type: String, enum: ['xlsx', 'csv'] },
  fileNames: [String],
  fileIssues: { type: mongoose.Schema.Types.Mixed, default: [] },   // problems with the file itself
  items: { type: mongoose.Schema.Types.Mixed, default: [] },        // the checked plan, one entry per row
  rawSheets: { type: mongoose.Schema.Types.Mixed },                // the admin's cells as read from the file: { products: [{ row, cells, added? }], ... }. Lets us re-check after an on-screen fix
  rowCounters: { type: mongoose.Schema.Types.Mixed, default: {} },  // highest row number used per sheet (rows added on screen continue after it)
  edits: { type: mongoose.Schema.Types.Mixed, default: [] },        // log of on-screen fixes: [{ at, by, type, sheet, row, field, before, after }]
  version: { type: Number, default: 0 },                            // +1 on every on-screen change (detects two admins editing at once)
  summary: { type: mongoose.Schema.Types.Mixed, default: {} },
  progress: { type: mongoose.Schema.Types.Mixed, default: {} },
  results: { type: mongoose.Schema.Types.Mixed, default: [] },      // per row outcome after import (includes before/after for updates)
  workDir: String,                                                  // temp folder holding images.zip
  hasZip: { type: Boolean, default: false },
  filesExpireAt: Date,                                              // after this the draft's ZIP is gone: check again
  startedAt: Date,
  finishedAt: Date,
  heartbeatAt: Date,                                                // refreshed while importing; stale = interrupted
  error: String,
  deleteAt: { type: Date, index: { expireAfterSeconds: 0 } }        // whole record is removed ~30 days after creation
}, { timestamps: true, minimize: false });

export default mongoose.model('ImportJob', ImportJobSchema);
