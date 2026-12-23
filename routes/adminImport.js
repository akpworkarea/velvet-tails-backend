import express from 'express';
import multer from 'multer';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import mongoose from 'mongoose';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';
import ImportJob from '../models/ImportJob.js';
import Product from '../models/Product.js';
import { clearCache } from '../utils/cache.js';
import { SHEET_KEYS, SHEETS, MAX_ROWS } from '../utils/bulkImport/columns.js';
import { buildWorkbook, buildCsvZip } from '../utils/bulkImport/template.js';
import { parseWorkbook, parseCsvFiles } from '../utils/bulkImport/parse.js';
import { loadSnapshot } from '../utils/bulkImport/snapshot.js';
import { validate } from '../utils/bulkImport/validate.js';
import { runImport } from '../utils/bulkImport/run.js';
import { openZip, makeCloudinaryUploader, destroyCloudinary } from '../utils/bulkImport/images.js';
import { parseBool } from '../utils/bulkImport/text.js';

/**
 * Bulk product import (admin only; mounted at /api/admin/import behind authenticate + requireAdmin).
 *
 *  GET    /template?format=xlsx|csv      download the blank template (Excel recommended, CSV = ZIP of CSV files)
 *  POST   /check                         upload + check (nothing is saved). multipart fields:
 *                                          workbook (.xlsx)  OR  animals / categories / subcategories / products / variants (.csv)
 *                                          images (.zip, optional)   mode = A | B | C   updateStock = true | false
 *                                        Mode C starts importing straight after the check (no review).
 *  GET    /jobs                          recent imports
 *  GET    /jobs/:id[?full=1]             status, summary, every row with its problems/changes (and results once done)
 *  POST   /jobs/:id/commit               { approve: 'all' | [itemIds], exclude: [itemIds] }  start importing a checked job
 *  GET    /jobs/:id/report.csv           problems (before import) or outcomes (after) as a CSV
 *  DELETE /jobs/:id                      throw away a checked draft
 */

const router = express.Router();

const BASE_DIR = path.join(os.tmpdir(), 'vt-import');
const UPLOAD_DIR = path.join(os.tmpdir(), 'vt-import-uploads');
fs.mkdirSync(BASE_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const FILES_TTL_MS = 24 * 60 * 60 * 1000;          // the uploaded ZIP is kept 24h for a draft
const RECORD_TTL_MS = 30 * 24 * 60 * 60 * 1000;    // the job record (results, audit trail) is kept ~30 days
const STALE_MS = 10 * 60 * 1000;                   // an "importing" job with no heartbeat this long was interrupted

const MB = 1024 * 1024;
const CSV_FIELDS = ['animals', 'categories', 'subcategories', 'products', 'variants'];
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, `${crypto.randomBytes(12).toString('hex')}${path.extname(file.originalname).toLowerCase()}`)
  }),
  limits: { fileSize: 150 * MB, files: 8 }
}).fields([{ name: 'workbook', maxCount: 1 }, ...CSV_FIELDS.map((name) => ({ name, maxCount: 1 })), { name: 'images', maxCount: 1 }]);

const rm = (p) => { try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* ignore */ } };
const cleanupUploads = (files) => { for (const list of Object.values(files || {})) for (const f of list) rm(f.path); };
const sweepOldWorkDirs = () => {
  try {
    for (const name of fs.readdirSync(BASE_DIR)) {
      const p = path.join(BASE_DIR, name);
      if (Date.now() - fs.statSync(p).mtimeMs > FILES_TTL_MS) rm(p);
    }
  } catch { /* ignore */ }
};

const zipPathOf = (job) => (job.workDir ? path.join(job.workDir, 'images.zip') : null);
const zipAvailable = (job) => !job.hasZip || (job.workDir && fs.existsSync(zipPathOf(job)));

const blockingIssues = (job) => (job.fileIssues || []).filter((i) => i.level === 'error');

/** raw rows of a job indexed by item id ("products:7") */
const rawIndex = (job) => {
  const m = new Map();
  for (const k of SHEET_KEYS) for (const r of job.rawSheets?.[k] || []) m.set(`${k}:${r.row}`, r);
  return m;
};

/** one row as the admin screen needs it. `full` adds the normalised data and the raw cell values (needed to edit a row) */
const publicItem = (it, { full = false, raw = null } = {}) => {
  const r = raw?.get(it.id);
  return {
    id: it.id, sheet: it.sheet, row: it.row, kind: it.kind, label: it.label, action: it.action, status: it.status,
    needsApproval: !!it.needsApproval, issues: it.issues, changes: it.changes,
    ...(r?.added ? { addedOnScreen: true } : {}),
    ...(full ? { data: it.data, cells: r?.cells || null } : {})
  };
};

const canEdit = (job) => job.status === 'checked' && !!job.rawSheets && zipAvailable(job);

/** what the admin screen needs (the heavy per-row data is only returned with ?full=1) */
const publicJob = (job, { full = false } = {}) => {
  const raw = full ? rawIndex(job) : null;
  return {
    id: String(job._id),
    mode: job.mode,
    updateStock: job.updateStock,
    status: job.status,
    format: job.format,
    fileNames: job.fileNames,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    filesExpireAt: job.filesExpireAt,
    hasZip: job.hasZip,
    imagesAvailable: zipAvailable(job),
    fileIssues: job.fileIssues,
    canImport: job.status === 'checked' && !blockingIssues(job).length && zipAvailable(job),
    canEdit: canEdit(job),
    version: job.version || 0,
    editCount: (job.edits || []).length,
    summary: job.summary,
    progress: job.progress,
    error: job.error || null,
    items: (job.items || []).map((it) => publicItem(it, { full, raw })),
    results: job.results || []
  };
};

const failStale = async (job) => {
  if (job.status === 'importing' && job.heartbeatAt && Date.now() - new Date(job.heartbeatAt).getTime() > STALE_MS) {
    job.status = 'failed';
    job.error = 'The import was interrupted (the server restarted or stopped). Rows already created are saved; check the file again and import the rest.';
    job.finishedAt = new Date();
    await ImportJob.updateOne({ _id: job._id }, { $set: { status: 'failed', error: job.error, finishedAt: job.finishedAt } });
    if (job.workDir) rm(job.workDir);
  }
  return job;
};

const csvEscape = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/* ------------------------------------------------------------------ */
/*  running an import in the background                                */
/* ------------------------------------------------------------------ */
const startImport = async (jobId, { approve = [], exclude = [] } = {}) => {
  const job = await ImportJob.findById(jobId);
  job.status = 'importing';
  job.startedAt = new Date();
  job.heartbeatAt = new Date();
  await ImportJob.updateOne({ _id: job._id }, { $set: { status: 'importing', startedAt: job.startedAt, heartbeatAt: job.heartbeatAt, error: null, progress: { total: 0, done: 0 } } });

  setImmediate(async () => {
    let zip = { read: () => null };
    try {
      if (job.hasZip) zip = openZip(zipPathOf(job));
      const out = await runImport({
        items: job.items, mode: job.mode, updateStock: job.updateStock, approve, exclude,
        deps: {
          upload: makeCloudinaryUploader(zip.read),
          destroy: destroyCloudinary,
          afterRun: () => { clearCache('catalog:'); clearCache('products:'); clearCache('content:'); }
        },
        onProgress: (p) => ImportJob.updateOne({ _id: job._id }, { $set: { progress: p, heartbeatAt: new Date() } })
      });
      await ImportJob.updateOne({ _id: job._id }, { $set: { status: 'done', results: out.results, progress: out.progress, finishedAt: new Date() } });
    } catch (e) {
      console.error('Bulk import failed:', e);
      await ImportJob.updateOne({ _id: job._id }, { $set: { status: 'failed', error: e.message, finishedAt: new Date() } });
    } finally {
      if (job.workDir) rm(job.workDir);
    }
  });
};

const importRunning = async () => ImportJob.exists({ status: 'importing', heartbeatAt: { $gt: new Date(Date.now() - STALE_MS) } });

/** what the template shows: the catalog tree and every product (active and inactive) */
const loadCatalog = async () => {
  const [animals, categories, products] = await Promise.all([
    PetType.find().lean(),
    Category.find().lean(),
    Product.find({ category: { $type: 'objectId' } }).select('productCode title petType category subcategory isActive price variants').lean()
  ]);
  return { animals, categories, products };
};

/* ------------------------------------------------------------------ */
/*  routes                                                             */
/* ------------------------------------------------------------------ */
router.get('/template', async (req, res) => {
  try {
    const catalog = await loadCatalog();
    if (String(req.query.format || 'xlsx').toLowerCase() === 'csv') {
      res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="bulk-import-csv-templates.zip"' });
      return res.send(buildCsvZip(catalog));
    }
    const buf = Buffer.from(await buildWorkbook(catalog));
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="bulk-import-template.xlsx"' });
    return res.send(buf);
  } catch (err) {
    console.error('Template error:', err);
    return res.status(500).json({ error: 'Failed to build the template' });
  }
});

router.post('/check', (req, res) => {
  upload(req, res, async (uploadErr) => {
    const files = req.files || {};
    try {
      if (uploadErr) {
        cleanupUploads(files);
        const tooBig = uploadErr.code === 'LIMIT_FILE_SIZE';
        return res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'A file is too large (limit 150MB).' : `Upload problem: ${uploadErr.message}` });
      }
      const mode = String(req.body.mode || 'A').toUpperCase();
      if (!['A', 'B', 'C'].includes(mode)) { cleanupUploads(files); return res.status(400).json({ error: 'mode must be A, B or C' }); }
      const stockFlag = parseBool(req.body.updateStock);
      const updateStock = stockFlag.value === true;

      const workbook = files.workbook?.[0];
      const csvFiles = CSV_FIELDS.filter((k) => files[k]?.length);
      if (!workbook && !csvFiles.length) { cleanupUploads(files); return res.status(400).json({ error: 'Upload the Excel file (field "workbook") or at least one CSV file.' }); }
      if (workbook && csvFiles.length) { cleanupUploads(files); return res.status(400).json({ error: 'Send either the Excel file or the CSV files, not both.' }); }
      if (workbook && path.extname(workbook.originalname).toLowerCase() !== '.xlsx') { cleanupUploads(files); return res.status(400).json({ error: 'The workbook must be an .xlsx file. Use the downloaded template.' }); }
      for (const k of csvFiles) {
        const f = files[k][0];
        if (!['.csv', '.txt'].includes(path.extname(f.originalname).toLowerCase())) { cleanupUploads(files); return res.status(400).json({ error: `"${f.originalname}" must be a .csv file.` }); }
        if (f.size > 10 * MB) { cleanupUploads(files); return res.status(400).json({ error: `"${f.originalname}" is too large (limit 10MB).` }); }
      }
      if (workbook && workbook.size > 15 * MB) { cleanupUploads(files); return res.status(400).json({ error: 'The Excel file is too large (limit 15MB).' }); }
      const imagesFile = files.images?.[0];
      if (imagesFile && path.extname(imagesFile.originalname).toLowerCase() !== '.zip') { cleanupUploads(files); return res.status(400).json({ error: 'The images file must be a .zip.' }); }

      sweepOldWorkDirs();

      /* parse */
      let parsed;
      if (workbook) parsed = await parseWorkbook(fs.readFileSync(workbook.path));
      else parsed = parseCsvFiles(Object.fromEntries(csvFiles.map((k) => [k, fs.readFileSync(files[k][0].path)])));
      const fileIssues = [...parsed.issues];
      const totalRows = SHEET_KEYS.reduce((n, k) => n + parsed.sheets[k].rows.length, 0);
      if (!totalRows && !fileIssues.some((i) => i.level === 'error')) {
        fileIssues.push({ level: 'error', sheet: null, message: 'No rows were found. Fill in at least one tab, starting from row 5, and upload again.' });
      }

      /* keep the images ZIP for the later commit step */
      const jobId = new mongoose.Types.ObjectId();
      let workDir = null;
      let images = { hasZip: false, index: new Map() };
      if (imagesFile) {
        workDir = path.join(BASE_DIR, String(jobId));
        fs.mkdirSync(workDir, { recursive: true });
        fs.renameSync(imagesFile.path, path.join(workDir, 'images.zip'));
        images = openZip(path.join(workDir, 'images.zip'));
        fileIssues.push(...images.issues);
      }

      /* check everything (read-only) */
      const snapshot = await loadSnapshot(parsed.sheets);
      const plan = validate({ sheets: parsed.sheets, snapshot, images, mode, updateStock, fileIssues });

      const now = Date.now();
      const job = await ImportJob.create({
        _id: jobId, createdBy: req.user?._id, mode, updateStock, status: 'checked',
        format: workbook ? 'xlsx' : 'csv',
        fileNames: [workbook?.originalname, ...csvFiles.map((k) => files[k][0].originalname), imagesFile?.originalname].filter(Boolean),
        fileIssues, items: plan.items, summary: plan.summary,
        rawSheets: Object.fromEntries(SHEET_KEYS.map((k) => [k, parsed.sheets[k].rows])),
        rowCounters: Object.fromEntries(SHEET_KEYS.map((k) => [k, Math.max(workbook ? 4 : 1, ...parsed.sheets[k].rows.map((r) => r.row))])),
        workDir, hasZip: !!imagesFile,
        filesExpireAt: new Date(now + FILES_TTL_MS), deleteAt: new Date(now + RECORD_TTL_MS)
      });
      cleanupUploads(files);

      /* Mode C: no review, go straight on (unless the file itself is unusable) */
      if (mode === 'C' && !blockingIssues(job).length) {
        if (await importRunning()) return res.status(409).json({ error: 'Another import is running. Please wait for it to finish.', job: publicJob(job) });
        await startImport(job._id, { approve: [], exclude: [] });
        const fresh = await ImportJob.findById(job._id).lean();
        return res.status(202).json({ job: publicJob(fresh) });
      }
      return res.status(201).json({ job: publicJob(job.toObject()) });
    } catch (err) {
      cleanupUploads(files);
      console.error('Import check error:', err);
      return res.status(500).json({ error: 'Failed to check the file' });
    }
  });
});

router.get('/jobs', async (_req, res) => {
  try {
    const jobs = await ImportJob.find().sort({ createdAt: -1 }).limit(20).select('mode status format fileNames createdAt finishedAt summary.total progress').lean();
    res.json({ jobs });
  } catch (err) {
    console.error('List import jobs error:', err);
    res.status(500).json({ error: 'Failed to load imports' });
  }
});

router.get('/jobs/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    const job = await ImportJob.findById(req.params.id);
    if (!job) return res.status(404).json({ error: 'Import not found' });
    await failStale(job);
    res.json({ job: publicJob(job.toObject(), { full: req.query.full === '1' }) });
  } catch (err) {
    console.error('Get import job error:', err);
    res.status(500).json({ error: 'Failed to load the import' });
  }
});

router.post('/jobs/:id/commit', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    const job = await ImportJob.findById(req.params.id);
    if (!job) return res.status(404).json({ error: 'Import not found' });
    if (job.status !== 'checked') return res.status(409).json({ error: `This import is already ${job.status}. Check the file again to start a new one.` });
    if (blockingIssues(job).length) return res.status(400).json({ error: 'The file has problems that stop the import. Fix the file and check it again.', fileIssues: job.fileIssues });
    if (!zipAvailable(job)) return res.status(410).json({ error: 'The uploaded images are no longer available (they are kept for 24 hours and cleared if the server restarts). Please check the file again.' });
    if (await importRunning()) return res.status(409).json({ error: 'Another import is running. Please wait for it to finish.' });

    const ids = new Set((job.items || []).map((i) => i.id));
    const approve = req.body.approve === 'all' ? 'all' : Array.isArray(req.body.approve) ? req.body.approve.filter((x) => ids.has(x)) : [];
    const exclude = Array.isArray(req.body.exclude) ? req.body.exclude.filter((x) => ids.has(x)) : [];
    await startImport(job._id, { approve, exclude });
    const fresh = await ImportJob.findById(job._id).lean();
    res.status(202).json({ job: publicJob(fresh) });
  } catch (err) {
    console.error('Commit import error:', err);
    res.status(500).json({ error: 'Failed to start the import' });
  }
});

router.get('/jobs/:id/report.csv', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    const job = await ImportJob.findById(req.params.id).lean();
    if (!job) return res.status(404).json({ error: 'Import not found' });
    const rows = [['Tab', 'Row', 'Item', 'Result', 'Details']];
    const results = new Map((job.results || []).map((r) => [r.id, r]));
    for (const it of job.items || []) {
      const r = results.get(it.id);
      const problems = it.issues.filter((i) => i.level !== 'info').map((i) => `[${i.level}${i.field ? ` ${i.field}` : ''}] ${i.message}${i.suggestions?.length ? ` (did you mean: ${i.suggestions.join(' / ')})` : ''}`);
      const changes = (it.changes || []).map((c) => `${c.label}: ${c.before} -> ${c.after}`);
      const details = r ? [r.message, ...changes.map((c) => `changed ${c}`)].filter(Boolean).join(' | ') : [...problems, ...changes.map((c) => `would change ${c}`)].join(' | ');
      rows.push([it.sheet, it.row, it.label, r ? r.outcome : it.status, details]);
    }
    for (const i of job.fileIssues || []) rows.push([i.sheet || 'File', '', '', i.level, i.message]);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="import-report-${req.params.id}.csv"` });
    res.send(`\uFEFF${rows.map((r) => r.map(csvEscape).join(',')).join('\r\n')}\r\n`);
  } catch (err) {
    console.error('Import report error:', err);
    res.status(500).json({ error: 'Failed to build the report' });
  }
});

router.delete('/jobs/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    const job = await ImportJob.findById(req.params.id);
    if (!job) return res.status(404).json({ error: 'Import not found' });
    if (job.status !== 'checked') return res.status(409).json({ error: 'Only a checked draft can be discarded.' });
    if (job.workDir) rm(job.workDir);
    await ImportJob.updateOne({ _id: job._id }, { $set: { status: 'discarded', items: [], rawSheets: null, workDir: null } });
    res.json({ message: 'Draft discarded' });
  } catch (err) {
    console.error('Discard import error:', err);
    res.status(500).json({ error: 'Failed to discard the draft' });
  }
});


/* ------------------------------------------------------------------ */
/*  on-screen fixing                                                   */
/*  The draft keeps the admin's raw cells. Every change re-runs the    */
/*  whole check, so fixing "Dogg" -> "Dog" also fixes every category   */
/*  and product that depended on it.                                   */
/* ------------------------------------------------------------------ */
const MAX_VALUE_LEN = 5000;
const MAX_EDITS_PER_CALL = 100;
const MAX_LOG = 2000;
const COLUMN_KEYS = Object.fromEntries(SHEET_KEYS.map((k) => [k, new Set(SHEETS[k].columns.map((c) => c.key))]));

const bad = (res, status, error, extra = {}) => res.status(status).json({ error, ...extra });

/** loads a draft that may be edited; sends the error response itself and returns null when it may not */
const loadEditableJob = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) { bad(res, 400, 'Invalid ID format'); return null; }
  const job = await ImportJob.findById(req.params.id);
  if (!job) { bad(res, 404, 'Import not found'); return null; }
  if (job.status !== 'checked') { bad(res, 409, `This import is already ${job.status}, so it can no longer be edited.`); return null; }
  if (!job.rawSheets) { bad(res, 409, 'This draft was made before on-screen fixing existed. Please check the file again.'); return null; }
  if (!zipAvailable(job)) { bad(res, 410, 'The uploaded photos are no longer available, so the draft cannot be re-checked. Please check the file again.'); return null; }
  const base = req.body?.baseVersion ?? req.query?.baseVersion;
  if (base !== undefined && base !== null && Number(base) !== (job.version || 0)) {
    bad(res, 409, 'Someone else changed this draft. Reload it to see the latest.', { version: job.version || 0 });
    return null;
  }
  return job;
};

/** re-run the whole check on the (edited) raw rows */
const replan = async (job, { mode = job.mode, updateStock = job.updateStock, rawSheets = job.rawSheets } = {}) => {
  const images = job.hasZip ? openZip(zipPathOf(job)) : { hasZip: false, index: new Map() };
  const sheets = Object.fromEntries(SHEET_KEYS.map((k) => [k, { rows: rawSheets[k] || [] }]));
  const snapshot = await loadSnapshot(sheets);
  return validate({ sheets, snapshot, images, mode, updateStock, fileIssues: job.fileIssues });
};

/** save an edit only if nobody else saved one in the meantime */
const persistEdit = async (job, { rawSheets, rowCounters, plan, entries, mode, updateStock }) => {
  const $set = {
    rawSheets, rowCounters, items: plan.items, summary: plan.summary,
    edits: [...(job.edits || []), ...entries].slice(-MAX_LOG)
  };
  if (mode) $set.mode = mode;
  if (updateStock !== undefined) $set.updateStock = updateStock;
  const r = await ImportJob.updateOne({ _id: job._id, status: 'checked', version: job.version || 0 }, { $set, $inc: { version: 1 } });
  return r.matchedCount === 1;
};

/** only the rows whose content, problems or status changed (so the screen can merge them in) */
const diffItems = (oldItems, oldRaw, newItems, newRaw) => {
  const sig = (it, raw) => JSON.stringify([it.label, it.action, it.status, !!it.needsApproval, it.issues, it.changes, raw.get(it.id)?.cells || null, !!raw.get(it.id)?.added]);
  const before = new Map((oldItems || []).map((i) => [i.id, sig(i, oldRaw)]));
  const seen = new Set();
  const items = [];
  for (const it of newItems) {
    seen.add(it.id);
    if (before.get(it.id) !== sig(it, newRaw)) items.push(publicItem(it, { full: true, raw: newRaw }));
  }
  const removedIds = (oldItems || []).filter((i) => !seen.has(i.id)).map((i) => i.id);
  return { items, removedIds };
};

const editResponse = (job, plan, oldItems, oldRaw, newRaw, version, extra = {}) => ({
  version,
  canImport: !(plan.fileIssues || []).some((i) => i.level === 'error') && !!zipAvailable(job),
  summary: plan.summary,
  ...diffItems(oldItems, oldRaw, plan.items, newRaw),
  ...extra
});

const cleanCells = (cells) => {
  const out = {};
  for (const [k, v] of Object.entries(cells || {})) out[k] = String(v ?? '').trim();
  return out;
};

router.get('/schema', (_req, res) => {
  res.json({
    maxRows: MAX_ROWS,
    sheets: Object.fromEntries(SHEET_KEYS.map((k) => [k, {
      sheet: SHEETS[k].sheet,
      columns: SHEETS[k].columns.map((c) => ({
        key: c.key, required: c.required, kind: c.kind, rule: c.rule || '', example: c.example || '',
        ...(c.min !== undefined ? { min: c.min } : {}), ...(c.max !== undefined ? { max: c.max } : {}), ...(c.values ? { values: c.values } : {})
      }))
    }]))
  });
});

router.get('/catalog', async (_req, res) => {
  try {
    const [animals, categories] = await Promise.all([PetType.find().lean(), Category.find().lean()]);
    const sortFn = (a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || String(a.name).localeCompare(String(b.name));
    res.json({
      animals: animals.sort(sortFn).map((a) => ({
        id: String(a._id), name: a.name,
        categories: categories.filter((c) => String(c.petType) === String(a._id) && !c.parent).sort(sortFn).map((c) => ({
          id: String(c._id), name: c.name,
          subcategories: categories.filter((s) => String(s.parent) === String(c._id)).sort(sortFn).map((s) => ({ id: String(s._id), name: s.name }))
        }))
      }))
    });
  } catch (err) {
    console.error('Catalog list error:', err);
    res.status(500).json({ error: 'Failed to load the catalog' });
  }
});

router.patch('/jobs/:id/rows', async (req, res) => {
  try {
    const job = await loadEditableJob(req, res);
    if (!job) return;
    const edits = req.body?.edits;
    if (!Array.isArray(edits) || !edits.length) return bad(res, 400, 'edits must be a non-empty list of { sheet, row, field, value }');
    if (edits.length > MAX_EDITS_PER_CALL) return bad(res, 400, `Send at most ${MAX_EDITS_PER_CALL} edits at a time.`);

    const oldRaw = rawIndex(job);
    const rawSheets = structuredClone(job.rawSheets);
    const applied = []; const entries = [];
    for (const e of edits) {
      const sheet = String(e?.sheet || ''); const field = String(e?.field || ''); const rowNo = Number(e?.row);
      if (!SHEET_KEYS.includes(sheet)) return bad(res, 400, `Unknown sheet "${sheet}".`);
      if (!COLUMN_KEYS[sheet].has(field)) return bad(res, 400, `"${field}" is not a column of the ${SHEETS[sheet].sheet} tab.`);
      if (!Number.isInteger(rowNo)) return bad(res, 400, 'row must be a whole number.');
      const value = String(e.value ?? '').trim();
      if (value.length > MAX_VALUE_LEN) return bad(res, 400, `A value is too long (maximum ${MAX_VALUE_LEN} characters).`);
      const row = (rawSheets[sheet] || []).find((r) => r.row === rowNo);
      if (!row) return bad(res, 404, `Row ${rowNo} was not found on the ${SHEETS[sheet].sheet} tab.`);
      const before = row.cells[field] ?? '';
      if (before === value) continue;
      row.cells[field] = value;
      applied.push({ id: `${sheet}:${rowNo}`, sheet, row: rowNo, field, before, after: value });
      entries.push({ at: new Date(), by: req.user?._id, type: 'edit', sheet, row: rowNo, field, before, after: value });
    }
    if (!applied.length) return res.json({ version: job.version || 0, canImport: canEdit(job) && !blockingIssues(job).length, summary: job.summary, items: [], removedIds: [], edited: [] });

    const plan = await replan(job, { rawSheets });
    if (!(await persistEdit(job, { rawSheets, rowCounters: job.rowCounters, plan, entries }))) return bad(res, 409, 'Someone else changed this draft at the same moment. Reload it and try again.');
    return res.json(editResponse(job, plan, job.items, oldRaw, rawIndex({ rawSheets }), (job.version || 0) + 1, { edited: applied }));
  } catch (err) {
    console.error('Edit rows error:', err);
    return bad(res, 500, 'Failed to apply the change');
  }
});

router.post('/jobs/:id/rows', async (req, res) => {
  try {
    const job = await loadEditableJob(req, res);
    if (!job) return;
    const sheet = String(req.body?.sheet || '');
    if (!SHEET_KEYS.includes(sheet)) return bad(res, 400, `Unknown sheet "${sheet}".`);
    const cells = cleanCells(req.body?.cells);
    const unknown = Object.keys(cells).filter((k) => !COLUMN_KEYS[sheet].has(k));
    if (unknown.length) return bad(res, 400, `Not columns of the ${SHEETS[sheet].sheet} tab: ${unknown.join(', ')}.`);
    if (Object.values(cells).some((v) => v.length > MAX_VALUE_LEN)) return bad(res, 400, `A value is too long (maximum ${MAX_VALUE_LEN} characters).`);
    if (!Object.values(cells).some(Boolean)) return bad(res, 400, 'Fill in at least one cell.');

    const oldRaw = rawIndex(job);
    const rawSheets = structuredClone(job.rawSheets);
    const rowCounters = { ...(job.rowCounters || {}) };
    rawSheets[sheet] = rawSheets[sheet] || [];
    if (rawSheets[sheet].length >= MAX_ROWS) return bad(res, 400, `The ${SHEETS[sheet].sheet} tab already has ${MAX_ROWS} rows (the maximum).`);
    const rowNo = Math.max(rowCounters[sheet] || 0, job.format === 'xlsx' ? 4 : 1, ...rawSheets[sheet].map((r) => r.row)) + 1;
    rowCounters[sheet] = rowNo;
    rawSheets[sheet].push({ row: rowNo, cells, added: true });

    const plan = await replan(job, { rawSheets });
    const entry = { at: new Date(), by: req.user?._id, type: 'add', sheet, row: rowNo, field: null, before: null, after: cells };
    if (!(await persistEdit(job, { rawSheets, rowCounters, plan, entries: [entry] }))) return bad(res, 409, 'Someone else changed this draft at the same moment. Reload it and try again.');
    return res.status(201).json(editResponse(job, plan, job.items, oldRaw, rawIndex({ rawSheets }), (job.version || 0) + 1, { added: { id: `${sheet}:${rowNo}`, sheet, row: rowNo } }));
  } catch (err) {
    console.error('Add row error:', err);
    return bad(res, 500, 'Failed to add the row');
  }
});

router.delete('/jobs/:id/rows/:sheet/:row', async (req, res) => {
  try {
    const job = await loadEditableJob(req, res);
    if (!job) return;
    const { sheet } = req.params; const rowNo = Number(req.params.row);
    if (!SHEET_KEYS.includes(sheet)) return bad(res, 400, `Unknown sheet "${sheet}".`);
    if (!Number.isInteger(rowNo)) return bad(res, 400, 'row must be a whole number.');
    const oldRaw = rawIndex(job);
    const rawSheets = structuredClone(job.rawSheets);
    const idx = (rawSheets[sheet] || []).findIndex((r) => r.row === rowNo);
    if (idx === -1) return bad(res, 404, `Row ${rowNo} was not found on the ${SHEETS[sheet].sheet} tab.`);
    const [removed] = rawSheets[sheet].splice(idx, 1);

    const plan = await replan(job, { rawSheets });
    const entry = { at: new Date(), by: req.user?._id, type: 'delete', sheet, row: rowNo, field: null, before: removed.cells, after: null };
    if (!(await persistEdit(job, { rawSheets, rowCounters: job.rowCounters, plan, entries: [entry] }))) return bad(res, 409, 'Someone else changed this draft at the same moment. Reload it and try again.');
    return res.json(editResponse(job, plan, job.items, oldRaw, rawIndex({ rawSheets }), (job.version || 0) + 1, { deleted: { id: `${sheet}:${rowNo}`, sheet, row: rowNo, cells: removed.cells } }));
  } catch (err) {
    console.error('Delete row error:', err);
    return bad(res, 500, 'Failed to remove the row');
  }
});

/** change the mode or the "Also update stock" tick of a draft without uploading again */
router.patch('/jobs/:id/settings', async (req, res) => {
  try {
    const job = await loadEditableJob(req, res);
    if (!job) return;
    const mode = req.body?.mode === undefined ? job.mode : String(req.body.mode).toUpperCase();
    if (!['A', 'B', 'C'].includes(mode)) return bad(res, 400, 'mode must be A, B or C');
    let updateStock = job.updateStock;
    if (req.body?.updateStock !== undefined) {
      const f = parseBool(String(req.body.updateStock));
      if (f.error || f.blank) return bad(res, 400, 'updateStock must be true or false');
      updateStock = f.value;
    }
    const oldRaw = rawIndex(job);
    if (mode === job.mode && updateStock === job.updateStock) {
      return res.json({ version: job.version || 0, mode, updateStock, canImport: canEdit(job) && !blockingIssues(job).length, summary: job.summary, items: [], removedIds: [] });
    }
    const plan = await replan(job, { mode, updateStock });
    const entry = { at: new Date(), by: req.user?._id, type: 'settings', sheet: null, row: null, field: null, before: { mode: job.mode, updateStock: job.updateStock }, after: { mode, updateStock } };
    if (!(await persistEdit(job, { rawSheets: job.rawSheets, rowCounters: job.rowCounters, plan, entries: [entry], mode, updateStock }))) return bad(res, 409, 'Someone else changed this draft at the same moment. Reload it and try again.');
    return res.json(editResponse(job, plan, job.items, oldRaw, oldRaw, (job.version || 0) + 1, { mode, updateStock }));
  } catch (err) {
    console.error('Change settings error:', err);
    return bad(res, 500, 'Failed to change the settings');
  }
});

router.get('/jobs/:id/edits', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 400, 'Invalid ID format');
    const job = await ImportJob.findById(req.params.id).select('edits version').lean();
    if (!job) return bad(res, 404, 'Import not found');
    return res.json({ version: job.version || 0, edits: job.edits || [] });
  } catch (err) {
    console.error('Edit log error:', err);
    return bad(res, 500, 'Failed to load the change log');
  }
});

/** the admin's file with every on-screen fix applied, so their own copy matches what is imported */
router.get('/jobs/:id/corrected-file', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 400, 'Invalid ID format');
    const job = await ImportJob.findById(req.params.id).lean();
    if (!job) return bad(res, 404, 'Import not found');
    if (!job.rawSheets) return bad(res, 409, 'The rows of this import are no longer available.');
    const catalog = await loadCatalog();
    if (job.format === 'csv') {
      res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="corrected-csv-files.zip"' });
      return res.send(buildCsvZip(catalog, job.rawSheets));
    }
    const buf = Buffer.from(await buildWorkbook(catalog, job.rawSheets));
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="corrected-bulk-import.xlsx"' });
    return res.send(buf);
  } catch (err) {
    console.error('Corrected file error:', err);
    return bad(res, 500, 'Failed to build the corrected file');
  }
});

export default router;
