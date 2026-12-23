import {
  slugKey, suggest, similarTo, parseBool, parseWhole, parseMoney, parseDecimal, splitList,
  isUrl, extOf, baseName, ALLOWED_IMAGE_EXT, MAX_IMAGE_BYTES
} from './text.js';
import { AUTO_PREFIX } from '../productCode.js';

/**
 * Builds the import PLAN from the parsed sheets. Nothing is written anywhere here.
 *
 * Order of checking (each step uses the database AND what this same file is about to create):
 *   animals -> categories -> subcategories -> variants -> products
 *
 * Every item gets: action  (create | update | exists | skip)
 *                  status  (ready | warning | confirm | error | exists | skipped)
 *                  issues  [{ level: error|confirm|warning|info, field, message, suggestions? }]
 *                  changes [{ field, label, before, after, stock? }]   (updates only)
 *
 * mode A = add new only (existing items are never touched)
 * mode B = add new + update existing (admin reviews each change)
 * mode C = add new + update existing (applied without review)
 */

const T = (v) => String(v ?? '').trim();
const PRODUCT_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{0,29}$/;
const MAX_RELATED = 12;
const SKU_RE = /^[A-Z0-9][A-Z0-9_-]*$/;
const GROUP_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const LIFE_STAGES = ['puppy', 'kitten', 'adult', 'senior'];
const rupees = (paise) => `₹${(paise / 100).toFixed(paise % 100 ? 2 : 0)}`;

export function validate({ sheets, snapshot, images = { hasZip: false, index: new Map() }, mode = 'A', updateStock = false, fileIssues = [] }) {
  const allowUpdates = mode === 'B' || mode === 'C';
  const items = [];
  const idOf = (sheet, row) => `${sheet}:${row}`;

  const mk = (sheet, row, kind, label) => {
    const item = { id: idOf(sheet, row), sheet, row, kind, label, action: 'create', status: 'ready', issues: [], data: {}, changes: [] };
    items.push(item);
    return item;
  };
  // `code` is a stable machine-readable reason (NOT_FOUND, PARENT_ERROR, IS_SUBCATEGORY, SIMILAR_NAME, POSSIBLE_DUPLICATE) so the screen never has to parse message text
  const err = (item, field, message, suggestions, code) => item.issues.push({ level: 'error', field, message, ...(code ? { code } : {}), ...(suggestions?.length ? { suggestions } : {}) });
  const warn = (item, field, message) => item.issues.push({ level: 'warning', field, message });
  const confirm = (item, field, message, suggestions, code) => item.issues.push({ level: 'confirm', field, message, ...(code ? { code } : {}), ...(suggestions?.length ? { suggestions } : {}) });
  const info = (item, message) => item.issues.push({ level: 'info', field: null, message });

  /* ---------------- generic cell checkers ---------------- */
  const text = (item, cells, key, { min = 0, max = 100000, required = false } = {}) => {
    const v = T(cells[key]);
    if (!v) { if (required) err(item, key, `${key} is required`); return ''; }
    if (v.length < min) err(item, key, `${key} is too short (${v.length} characters, minimum ${min})`);
    if (v.length > max) err(item, key, `${key} is too long (${v.length} characters, maximum ${max})`);
    return v;
  };
  const bool = (item, cells, key) => {
    const r = parseBool(cells[key]);
    if (r.error) { err(item, key, `${key}: ${r.error}`); return null; }
    return r.blank ? null : r.value;
  };
  const whole = (item, cells, key, opts) => {
    const r = parseWhole(cells[key], opts);
    if (r.error) { err(item, key, `${key}: ${r.error}`); return null; }
    return r.blank ? null : r.value;
  };
  const money = (item, cells, key) => {
    const r = parseMoney(cells[key]);
    if (r.error) { err(item, key, `${key}: ${r.error}`); return null; }
    return r.blank ? null : r.value;
  };
  const decimal = (item, cells, key, opts) => {
    const r = parseDecimal(cells[key], opts);
    if (r.error) { err(item, key, `${key}: ${r.error}`); return null; }
    return r.blank ? null : r.value;
  };

  /** image cell -> { type:'url'|'zip', value } or null. missingLevel decides if "not found" is an error or a warning */
  const imageRef = (item, field, raw, missingLevel = 'error') => {
    const v = T(raw);
    if (!v) return null;
    const problem = (msg) => { (missingLevel === 'error' ? err : warn)(item, field, missingLevel === 'error' ? msg : `${msg}. This photo will be skipped.`); return null; };
    if (isUrl(v)) {
      try { new URL(v); } catch { return problem(`${field}: "${v}" is not a valid link`); }
      return { type: 'url', value: v };
    }
    const base = baseName(v);
    if (!ALLOWED_IMAGE_EXT.includes(extOf(base))) return problem(`${field}: "${base}" must be a jpg, jpeg, png or webp file (or a https:// link)`);
    if (!images.hasZip) return problem(`${field}: "${base}" is a filename, but no images ZIP was uploaded. Upload the ZIP or use a link.`);
    const hit = images.index.get(base.toLowerCase());
    if (!hit) return problem(`${field}: "${base}" was not found in the images ZIP`);
    if (hit.count > 1) return problem(`${field}: the ZIP contains ${hit.count} files named "${base}". Keep filenames unique.`);
    if (hit.size > MAX_IMAGE_BYTES) return problem(`${field}: "${base}" is larger than 5MB`);
    return { type: 'zip', value: hit.name, name: base };
  };

  const diff = (item, field, label, before, after, fmt = (x) => x, extra = {}) => {
    if (JSON.stringify(before ?? null) === JSON.stringify(after ?? null)) return;
    item.changes.push({ field, label, before: fmt(before), after: fmt(after), ...extra });
  };

  // stock changes only count when the admin ticked "Also update stock"
  const effective = (changes) => changes.filter((c) => updateStock || !c.stock);

  const finalize = (item) => {
    const hasErr = item.issues.some((i) => i.level === 'error');
    if (hasErr) item.status = 'error';
    else if (item.action === 'skip') item.status = 'skipped';
    else if (item.action === 'exists') item.status = 'exists';
    else if (item.issues.some((i) => i.level === 'confirm')) item.status = 'confirm';
    else if (item.issues.some((i) => i.level === 'warning')) item.status = 'warning';
    else item.status = 'ready';
    item.needsApproval = !hasErr && (item.action === 'update' || item.issues.some((i) => i.level === 'confirm'));
  };

  /* ---------------- catalog snapshot indexes ---------------- */
  const dbAnimalByKey = new Map();
  for (const a of snapshot.animals) {
    dbAnimalByKey.set(slugKey(a.name), a);
    if (a.slug) dbAnimalByKey.set(String(a.slug).toLowerCase(), a);
  }
  const dbTop = new Map();   // animalId -> Map(key -> doc)   (parent null)
  const dbSub = new Map();   // animalId -> Map(key -> doc)   (has parent)
  const catById = new Map();
  for (const c of snapshot.categories) {
    catById.set(String(c._id), c);
    const bucket = c.parent ? dbSub : dbTop;
    const aid = String(c.petType);
    if (!bucket.has(aid)) bucket.set(aid, new Map());
    bucket.get(aid).set(slugKey(c.name), c);
    if (c.slug) bucket.get(aid).set(String(c.slug).toLowerCase(), c);
  }
  const dbAnimalName = (id) => snapshot.animals.find((a) => String(a._id) === String(id))?.name || '';

  // things THIS file creates (only valid ones are registered)
  const newAnimals = new Map();     // key -> { item, name }
  const badAnimals = new Map();     // key -> row
  const newCats = new Map();        // scope|key -> { item, name }
  const badCats = new Map();
  const newSubs = new Map();        // scope|key -> { item, name, parentKey }
  const badSubs = new Map();

  const animalNames = () => [...snapshot.animals.map((a) => a.name), ...[...newAnimals.values()].map((n) => n.name)];

  const resolveAnimal = (raw) => {
    const key = slugKey(raw);
    if (!key) return { kind: 'none' };
    const db = dbAnimalByKey.get(key);
    if (db) return { kind: 'db', doc: db, scope: `db:${db._id}`, key: slugKey(db.name), name: db.name, id: String(db._id) };
    if (newAnimals.has(key)) return { kind: 'new', scope: `new:${key}`, key, name: newAnimals.get(key).name };
    if (badAnimals.has(key)) return { kind: 'bad', key, row: badAnimals.get(key) };
    return { kind: 'none' };
  };
  const animalProblem = (item, field, raw, a) => {
    if (a.kind === 'bad') err(item, field, `Animal "${raw}" is on the Animals tab (row ${a.row}) but that row has a problem. Fix it first.`, undefined, 'PARENT_ERROR');
    else err(item, field, `Animal "${raw}" was not found. It must already exist or be listed on the Animals tab.`, suggest(raw, animalNames()), 'NOT_FOUND');
  };

  const topNamesFor = (a) => [
    ...(a.kind === 'db' ? [...(dbTop.get(a.id)?.values() || [])].map((c) => c.name) : []),
    ...[...newCats.entries()].filter(([k]) => k.startsWith(`${a.scope}|`)).map(([, v]) => v.name)
  ];

  const resolveTop = (a, raw) => {
    const key = slugKey(raw);
    if (!key) return { kind: 'none' };
    if (a.kind === 'db') {
      const hit = dbTop.get(a.id)?.get(key);
      if (hit) return { kind: 'db', doc: hit, scope: a.scope, key: slugKey(hit.name), name: hit.name, id: String(hit._id) };
      const sub = dbSub.get(a.id)?.get(key);
      if (sub) return { kind: 'is-sub', doc: sub, parent: catById.get(String(sub.parent)) };
    }
    const nw = newCats.get(`${a.scope}|${key}`);
    if (nw) return { kind: 'new', scope: a.scope, key, name: nw.name };
    if (badCats.has(`${a.scope}|${key}`)) return { kind: 'bad', row: badCats.get(`${a.scope}|${key}`) };
    const ns = newSubs.get(`${a.scope}|${key}`);
    if (ns) return { kind: 'is-sub', newSub: ns };
    return { kind: 'none' };
  };

  /* ================================================================== */
  /*  ANIMALS                                                           */
  /* ================================================================== */
  const seenAnimalKeys = new Map();
  for (const { row, cells } of sheets.animals?.rows || []) {
    const name = T(cells.animal_name);
    const item = mk('animals', row, 'animal', name || '(no name)');
    const key = slugKey(name);
    text(item, cells, 'animal_name', { min: 2, max: 40, required: true });
    if (name && !key) err(item, 'animal_name', 'The name needs at least one letter or number');
    const description = text(item, cells, 'description', { max: 500 });
    const image = imageRef(item, 'image', cells.image);
    const displayOrder = whole(item, cells, 'display_order', { min: 0, max: 9999 });
    const isActive = bool(item, cells, 'is_active');
    item.data = { name, key, description, image, sortOrder: displayOrder, isActive };

    if (key && seenAnimalKeys.has(key)) {
      item.action = 'skip';
      warn(item, 'animal_name', `Same animal as row ${seenAnimalKeys.get(key)}. This row is ignored.`);
    } else if (key) {
      seenAnimalKeys.set(key, row);
      const ex = dbAnimalByKey.get(key);
      if (ex) {
        item.existingId = String(ex._id);
        item.label = ex.name;
        if (!allowUpdates) { item.action = 'exists'; info(item, `"${ex.name}" already exists. Not changed.`); }
        else {
          item.action = 'update';
          if (description) diff(item, 'description', 'Description', ex.description || '', description);
          if (image) diff(item, 'image', 'Cover image', ex.image?.url ? 'current picture' : 'none', 'new picture');
          if (displayOrder !== null) diff(item, 'sortOrder', 'Display order', ex.sortOrder, displayOrder);
          if (isActive !== null) diff(item, 'isActive', 'Visible', ex.isActive, isActive, (x) => (x ? 'yes' : 'no'));
          if (!item.changes.length) { item.action = 'exists'; info(item, `"${ex.name}" already exists. Nothing to change.`); }
        }
      } else {
        const like = similarTo(name, [...snapshot.animals.map((a) => a.name), ...[...newAnimals.values()].map((n) => n.name)]);
        if (like.length) confirm(item, 'animal_name', `"${name}" is new, but it looks like "${like.join('" / "')}". Create it as a new animal anyway?`, like, 'SIMILAR_NAME');
      }
    }
    finalize(item);
    if (item.status !== 'error' && item.action === 'create') newAnimals.set(key, { item, name });
    else if (item.status === 'error' && key && !badAnimals.has(key)) badAnimals.set(key, row);
  }

  /* ================================================================== */
  /*  CATEGORIES                                                        */
  /* ================================================================== */
  const seenCatKeys = new Map();
  for (const { row, cells } of sheets.categories?.rows || []) {
    const animalRaw = T(cells.animal);
    const name = T(cells.category_name);
    const item = mk('categories', row, 'category', `${animalRaw || '?'} / ${name || '(no name)'}`);
    const key = slugKey(name);
    text(item, cells, 'category_name', { min: 2, max: 80, required: true });
    if (name && !key) err(item, 'category_name', 'The name needs at least one letter or number');
    const description = text(item, cells, 'description', { max: 500 });
    const image = imageRef(item, 'image', cells.image);
    const displayOrder = whole(item, cells, 'display_order', { min: 0, max: 9999 });
    const isActive = bool(item, cells, 'is_active');
    let group = T(cells.group).toLowerCase();
    if (group && !GROUP_RE.test(group)) { err(item, 'group', 'group may only contain letters, numbers and dashes (max 40 characters)'); group = ''; }

    const a = animalRaw ? resolveAnimal(animalRaw) : { kind: 'none' };
    if (!animalRaw) err(item, 'animal', 'animal is required');
    else if (a.kind === 'none' || a.kind === 'bad') animalProblem(item, 'animal', animalRaw, a);

    item.data = { name, key, animalKey: a.key || slugKey(animalRaw), description, image, group, sortOrder: displayOrder, isActive };

    if (key && (a.kind === 'db' || a.kind === 'new')) {
      item.label = `${a.name} / ${name}`;
      const regKey = `${a.scope}|${key}`;
      if (seenCatKeys.has(regKey)) {
        item.action = 'skip';
        warn(item, 'category_name', `Same category as row ${seenCatKeys.get(regKey)}. This row is ignored.`);
      } else {
        seenCatKeys.set(regKey, row);
        const exSub = a.kind === 'db' ? dbSub.get(a.id)?.get(key) : null;
        const ex = a.kind === 'db' ? dbTop.get(a.id)?.get(key) : null;
        if (exSub) {
          err(item, 'category_name', `"${name}" is already used as a SUBCATEGORY under ${a.name}. A name can only be used once per animal.`);
        } else if (ex) {
          item.existingId = String(ex._id);
          item.label = `${a.name} / ${ex.name}`;
          if (!allowUpdates) { item.action = 'exists'; info(item, `"${ex.name}" already exists under ${a.name}. Not changed.`); }
          else {
            item.action = 'update';
            if (description) diff(item, 'description', 'Description', ex.description || '', description);
            if (image) diff(item, 'image', 'Cover image', ex.image?.url ? 'current picture' : 'none', 'new picture');
            if (displayOrder !== null) diff(item, 'sortOrder', 'Display order', ex.sortOrder, displayOrder);
            if (group) diff(item, 'group', 'Group', ex.group || '', group);
            if (isActive !== null) diff(item, 'isActive', 'Visible', ex.isActive, isActive, (x) => (x ? 'yes' : 'no'));
            if (!item.changes.length) { item.action = 'exists'; info(item, `"${ex.name}" already exists. Nothing to change.`); }
          }
        } else {
          const like = similarTo(name, topNamesFor(a));
          if (like.length) confirm(item, 'category_name', `"${name}" is new, but it looks like "${like.join('" / "')}" under ${a.name}. Create it anyway?`, like, 'SIMILAR_NAME');
        }
      }
    }
    finalize(item);
    if (key && (a.kind === 'db' || a.kind === 'new')) {
      const regKey = `${a.scope}|${key}`;
      if (item.status !== 'error' && item.action === 'create') newCats.set(regKey, { item, name });
      else if (item.status === 'error' && !badCats.has(regKey)) badCats.set(regKey, row);
    }
  }

  /* ================================================================== */
  /*  SUBCATEGORIES                                                     */
  /* ================================================================== */
  const seenSubKeys = new Map();
  for (const { row, cells } of sheets.subcategories?.rows || []) {
    const animalRaw = T(cells.animal);
    const catRaw = T(cells.category);
    const name = T(cells.subcategory_name);
    const item = mk('subcategories', row, 'subcategory', `${animalRaw || '?'} / ${catRaw || '?'} / ${name || '(no name)'}`);
    const key = slugKey(name);
    text(item, cells, 'subcategory_name', { min: 2, max: 80, required: true });
    if (name && !key) err(item, 'subcategory_name', 'The name needs at least one letter or number');
    const description = text(item, cells, 'description', { max: 500 });
    const image = imageRef(item, 'image', cells.image);
    const displayOrder = whole(item, cells, 'display_order', { min: 0, max: 9999 });
    const isActive = bool(item, cells, 'is_active');
    let group = T(cells.group).toLowerCase();
    if (group && !GROUP_RE.test(group)) { err(item, 'group', 'group may only contain letters, numbers and dashes (max 40 characters)'); group = ''; }

    const a = animalRaw ? resolveAnimal(animalRaw) : { kind: 'none' };
    let c = { kind: 'none' };
    if (!animalRaw) err(item, 'animal', 'animal is required');
    else if (a.kind === 'none' || a.kind === 'bad') animalProblem(item, 'animal', animalRaw, a);
    if (!catRaw) err(item, 'category', 'category is required');
    else if (a.kind === 'db' || a.kind === 'new') {
      c = resolveTop(a, catRaw);
      if (c.kind === 'is-sub') err(item, 'category', `"${catRaw}" is a subcategory, not a category. Put its parent category here.`, undefined, 'IS_SUBCATEGORY');
      else if (c.kind === 'bad') err(item, 'category', `Category "${catRaw}" is on the Categories tab (row ${c.row}) but that row has a problem. Fix it first.`, undefined, 'PARENT_ERROR');
      else if (c.kind === 'none') err(item, 'category', `Category "${catRaw}" was not found under ${a.name}. It must already exist or be listed on the Categories tab.`, suggest(catRaw, topNamesFor(a)), 'NOT_FOUND');
    }

    item.data = { name, key, animalKey: a.key || slugKey(animalRaw), categoryKey: c.key || slugKey(catRaw), description, image, group, sortOrder: displayOrder, isActive };

    if (key && (c.kind === 'db' || c.kind === 'new')) {
      item.label = `${a.name} / ${c.name} / ${name}`;
      const regKey = `${a.scope}|${key}`;
      const clashTop = (a.kind === 'db' && dbTop.get(a.id)?.get(key)) || newCats.has(regKey);
      const exSub = a.kind === 'db' ? dbSub.get(a.id)?.get(key) : null;
      const newSub = newSubs.get(regKey);
      if (seenSubKeys.has(regKey)) {
        item.action = 'skip';
        warn(item, 'subcategory_name', `Same subcategory as row ${seenSubKeys.get(regKey)}. This row is ignored.`);
      } else if (clashTop) {
        err(item, 'subcategory_name', `"${name}" is already used as a CATEGORY under ${a.name}. A name can only be used once per animal.`);
      } else if (exSub && !(c.kind === 'db' && String(exSub.parent) === c.id)) {
        err(item, 'subcategory_name', `"${name}" already exists under another category of ${a.name} (${catById.get(String(exSub.parent))?.name || '?'}). A name can only be used once per animal.`);
      } else if (newSub && newSub.parentKey !== c.key) {
        err(item, 'subcategory_name', `"${name}" is already listed under another category in this file. A name can only be used once per animal.`);
      } else {
        seenSubKeys.set(regKey, row);
        if (exSub) {
          item.existingId = String(exSub._id);
          item.label = `${a.name} / ${c.name} / ${exSub.name}`;
          if (!allowUpdates) { item.action = 'exists'; info(item, `"${exSub.name}" already exists. Not changed.`); }
          else {
            item.action = 'update';
            if (description) diff(item, 'description', 'Description', exSub.description || '', description);
            if (image) diff(item, 'image', 'Cover image', exSub.image?.url ? 'current picture' : 'none', 'new picture');
            if (displayOrder !== null) diff(item, 'sortOrder', 'Display order', exSub.sortOrder, displayOrder);
            if (group) diff(item, 'group', 'Group', exSub.group || '', group);
            if (isActive !== null) diff(item, 'isActive', 'Visible', exSub.isActive, isActive, (x) => (x ? 'yes' : 'no'));
            if (!item.changes.length) { item.action = 'exists'; info(item, `"${exSub.name}" already exists. Nothing to change.`); }
          }
        } else {
          const siblings = [
            ...(c.kind === 'db' ? snapshot.categories.filter((x) => String(x.parent) === c.id).map((x) => x.name) : []),
            ...[...newSubs.entries()].filter(([k, v]) => k.startsWith(`${a.scope}|`) && v.parentKey === c.key).map(([, v]) => v.name)
          ];
          const like = similarTo(name, siblings);
          if (like.length) confirm(item, 'subcategory_name', `"${name}" is new, but it looks like "${like.join('" / "')}" under ${c.name}. Create it anyway?`, like, 'SIMILAR_NAME');
        }
      }
    }
    finalize(item);
    if (key && (c.kind === 'db' || c.kind === 'new')) {
      const regKey = `${a.scope}|${key}`;
      if (item.status !== 'error' && item.action === 'create') newSubs.set(regKey, { item, name, parentKey: c.key });
      else if (item.status === 'error' && !badSubs.has(regKey)) badSubs.set(regKey, row);
    }
  }

  /* ================================================================== */
  /*  VARIANTS (checked before products so products can see them)       */
  /* ================================================================== */
  const variantsByCode = new Map();       // CODE -> [{ item, data }]
  const seenCombo = new Map();            // CODE|combo -> row
  const seenSku = new Map();              // SKU -> row
  for (const { row, cells } of sheets.variants?.rows || []) {
    const code = T(cells.product_code).toUpperCase();
    const item = mk('variants', row, 'variant', '');
    if (!code) err(item, 'product_code', 'product_code is required');
    else if (!PRODUCT_CODE_RE.test(code)) err(item, 'product_code', `"${cells.product_code}" is not a valid code (letters, numbers, dash, underscore; max 30)`);
    const color = text(item, cells, 'color', { max: 40 });
    const size = text(item, cells, 'size', { max: 20 });
    if (!color && !size) err(item, 'color', 'Each option needs a colour and/or a size');
    let hex = text(item, cells, 'color_hex', { max: 7 });
    if (hex && !HEX_RE.test(hex)) { err(item, 'color_hex', `"${hex}" is not a colour code. Use # followed by 6 characters, like #C0392B`); hex = ''; }
    const range = text(item, cells, 'size_range', { max: 40 });
    const stock = whole(item, cells, 'stock', { min: 0, max: 1000000 });
    if (stock === null && !item.issues.some((i) => i.field === 'stock')) err(item, 'stock', 'stock is required (use 0 if none)');
    const price = money(item, cells, 'variant_price');
    const mrp = money(item, cells, 'variant_mrp');
    let sku = T(cells.variant_sku).toUpperCase();
    if (sku) {
      if (sku.length > 40) err(item, 'variant_sku', 'variant_sku is too long (maximum 40 characters)');
      else if (!SKU_RE.test(sku)) err(item, 'variant_sku', 'variant_sku may only contain letters, numbers, dash and underscore');
      else if (seenSku.has(sku)) err(item, 'variant_sku', `SKU "${sku}" is used twice in this file (also on row ${seenSku.get(sku)})`);
      else {
        seenSku.set(sku, row);
        const owner = snapshot.skuOwner.get(sku);
        if (owner && owner !== code) err(item, 'variant_sku', `SKU "${sku}" is already used by product ${owner}. SKUs must be unique across the shop.`);
      }
    }
    const isActive = bool(item, cells, 'is_active');
    const comboKey = `${color.toLowerCase()}|${size.toLowerCase()}`;
    if (code && (color || size)) {
      const k = `${code}|${comboKey}`;
      if (seenCombo.has(k)) err(item, 'color', `This colour/size is listed twice for ${code} (also on row ${seenCombo.get(k)})`);
      else seenCombo.set(k, row);
    }
    item.label = `${code || '?'}: ${[color, size].filter(Boolean).join(' / ') || '(no option)'}`;
    item.data = { code, color, size, hex, range, stock, pricePaise: price, mrpPaise: mrp, sku, isActive, comboKey };
    if (code) {
      if (!variantsByCode.has(code)) variantsByCode.set(code, []);
      variantsByCode.get(code).push({ item, data: item.data });
    }
  }

  /* ================================================================== */
  /*  PRODUCTS                                                          */
  /* ================================================================== */
  const productCodes = new Map();         // CODE -> product item
  const fileTitles = new Map();           // scope|catKey|title -> code
  const productRows = sheets.products?.rows || [];
  const codesInFile = new Set(productRows.map((r) => T(r.cells.product_code).toUpperCase()).filter(Boolean));
  const relatedCodeById = snapshot.relatedCodeById || new Map();
  for (const { row, cells } of productRows) {
    const code = T(cells.product_code).toUpperCase();
    const item = mk('products', row, 'product', code || '(no code)');
    let dup = false;
    if (!code) err(item, 'product_code', 'product_code is required');
    else if (!PRODUCT_CODE_RE.test(code)) err(item, 'product_code', `"${cells.product_code}" is not a valid code. Use letters, numbers, dash or underscore (max 30), starting with a letter or number.`);
    else if (productCodes.has(code)) { dup = true; err(item, 'product_code', `product_code "${code}" is used twice in this file (also on row ${productCodes.get(code).row}). Each product needs its own code.`); }
    else productCodes.set(code, item);

    const ex = code && !dup ? snapshot.productsByCode.get(code) : null;
    if (!ex && !dup && code.startsWith(AUTO_PREFIX)) err(item, 'product_code', `No product has the code "${code}". Codes starting with ${AUTO_PREFIX} are generated automatically, so use your own code for a new product.`);
    if (ex) { item.existingId = String(ex._id); item.action = allowUpdates ? 'update' : 'exists'; }
    const isUpdate = item.action === 'update';
    const vars = variantsByCode.get(code) || [];
    const hasVariantRows = vars.length > 0;

    if (item.action === 'exists') {
      item.label = `${code} - ${ex.title}`;
      info(item, `Product ${code} already exists. Not changed.`);
      item.data = { code, variantCount: vars.length };
      finalize(item);
      continue;
    }

    const title = text(item, cells, 'title', { min: 3, max: 200, required: !isUpdate });
    const description = text(item, cells, 'description', { min: 10, max: 2000, required: !isUpdate });
    const price = money(item, cells, 'price');
    if (price === null && !isUpdate && !item.issues.some((i) => i.field === 'price')) err(item, 'price', 'price is required');
    const mrp = money(item, cells, 'mrp');
    const effPrice = price ?? ex?.price ?? null;
    if (mrp !== null && effPrice !== null && mrp < effPrice) warn(item, 'mrp', 'mrp is lower than the price, so no discount will be shown');
    item.label = `${code} - ${title || ex?.title || '(no title)'}`;

    /* stock */
    const stock = whole(item, cells, 'stock', { min: 0, max: 1000000 });
    if (hasVariantRows) {
      if (stock !== null) warn(item, 'stock', 'stock is ignored because this product has options on the Variants tab. Their stock is used.');
    } else if (!isUpdate && stock === null && !item.issues.some((i) => i.field === 'stock')) {
      warn(item, 'stock', 'stock is empty, so the product will be out of stock');
    }

    /* taxonomy: animal -> category -> subcategory */
    const aRaw = T(cells.animal); const cRaw = T(cells.category); const sRaw = T(cells.subcategory);
    const anyTax = !!(aRaw || cRaw || sRaw);
    let tax = null;
    if (!isUpdate || anyTax) {
      const a = aRaw ? resolveAnimal(aRaw) : { kind: 'none' };
      if (!aRaw) err(item, 'animal', 'animal is required');
      else if (a.kind === 'none' || a.kind === 'bad') animalProblem(item, 'animal', aRaw, a);
      let c = { kind: 'none' };
      if (!cRaw) err(item, 'category', 'category is required');
      else if (a.kind === 'db' || a.kind === 'new') {
        c = resolveTop(a, cRaw);
        if (c.kind === 'is-sub') {
          const parentName = c.parent?.name || c.newSub?.parentKey || 'its parent category';
          err(item, 'category', `"${cRaw}" is a subcategory. Put "${parentName}" in category and "${cRaw}" in subcategory.`, c.parent ? [c.parent.name] : [], 'IS_SUBCATEGORY');
        } else if (c.kind === 'bad') err(item, 'category', `Category "${cRaw}" is on the Categories tab (row ${c.row}) but that row has a problem. Fix it first.`, undefined, 'PARENT_ERROR');
        else if (c.kind === 'none') err(item, 'category', `Category "${cRaw}" was not found under ${a.name}. It must already exist or be listed on the Categories tab.`, suggest(cRaw, topNamesFor(a)), 'NOT_FOUND');
      }
      let s = null;
      if (sRaw && (c.kind === 'db' || c.kind === 'new')) {
        const sk = slugKey(sRaw);
        const sc = `${a.scope}|${sk}`;
        const dbS = a.kind === 'db' ? dbSub.get(a.id)?.get(sk) : null;
        const nwS = newSubs.get(sc);
        if (dbS && c.kind === 'db' && String(dbS.parent) === c.id) s = { kind: 'db', key: slugKey(dbS.name), name: dbS.name, id: String(dbS._id) };
        else if (nwS && nwS.parentKey === c.key) s = { kind: 'new', key: sk, name: nwS.name };
        else if (badSubs.has(sc)) err(item, 'subcategory', `Subcategory "${sRaw}" is on the Subcategories tab (row ${badSubs.get(sc)}) but that row has a problem. Fix it first.`, undefined, 'PARENT_ERROR');
        else {
          const names = [
            ...(c.kind === 'db' ? snapshot.categories.filter((x) => String(x.parent) === c.id).map((x) => x.name) : []),
            ...[...newSubs.entries()].filter(([k, v]) => k.startsWith(`${a.scope}|`) && v.parentKey === c.key).map(([, v]) => v.name)
          ];
          err(item, 'subcategory', `Subcategory "${sRaw}" was not found under ${c.name}. It must already exist or be listed on the Subcategories tab.`, suggest(sRaw, names), 'NOT_FOUND');
        }
      } else if (sRaw && !item.issues.some((i) => i.field === 'category' || i.field === 'animal')) {
        err(item, 'subcategory', 'Fix the category first, then the subcategory can be checked');
      }
      if ((a.kind === 'db' || a.kind === 'new') && (c.kind === 'db' || c.kind === 'new') && !(sRaw && !s)) {
        tax = { animalKey: a.key, categoryKey: c.key, subcategoryKey: s ? s.key : null };
        item.data.taxLabel = [a.name, c.name, s?.name].filter(Boolean).join(' / ');
        item._catId = c.kind === 'db' ? c.id : null;
        item._scope = `${a.scope}|${c.key}`;
      }
    }

    /* images */
    const refs = [];
    const rawImgs = [1, 2, 3, 4, 5].map((n) => T(cells[`image_${n}`]));
    const anyImg = rawImgs.some(Boolean);
    if (!rawImgs[0] && (!isUpdate || anyImg)) {
      err(item, 'image_1', isUpdate ? 'To replace the photos, image_1 (the main photo) must be filled' : 'image_1 (the main photo) is required');
    }
    rawImgs.forEach((raw, i) => {
      const ref = imageRef(item, `image_${i + 1}`, raw, i === 0 ? 'error' : 'warning');
      if (ref && !refs.some((r) => r.value === ref.value)) refs.push(ref);
    });

    /* the rest of the content */
    const shortDescription = text(item, cells, 'short_description', { max: 300 });
    const brandLine = text(item, cells, 'brand_line', { max: 80 });
    let lifeStage = T(cells.life_stage).toLowerCase();
    if (lifeStage && !LIFE_STAGES.includes(lifeStage)) { err(item, 'life_stage', `"${cells.life_stage}" is not valid. Use puppy, kitten, adult or senior.`, suggest(lifeStage, LIFE_STAGES)); lifeStage = ''; }
    const material = text(item, cells, 'material', { max: 60 });
    const color = text(item, cells, 'color', { max: 40 });
    const size = text(item, cells, 'size', { max: 20 });
    if (hasVariantRows && (color || size)) warn(item, 'color', 'color/size are ignored because this product has options on the Variants tab');
    const tags = splitList(cells.tags);
    if (tags.length > 20) err(item, 'tags', `${tags.length} tags is too many (maximum 20)`);
    if (tags.some((t) => t.length > 40)) err(item, 'tags', 'Each tag can have at most 40 characters');
    const badges = splitList(cells.badges);
    if (badges.length > 5) err(item, 'badges', `${badges.length} badges is too many (maximum 5)`);
    if (badges.some((t) => t.length > 40)) err(item, 'badges', 'Each badge can have at most 40 characters');
    const isFeatured = bool(item, cells, 'is_featured');
    const isBestseller = bool(item, cells, 'is_bestseller');
    const isActive = bool(item, cells, 'is_active');
    const dims = {
      length: decimal(item, cells, 'length', { max: 1000 }), breadth: decimal(item, cells, 'breadth', { max: 1000 }),
      height: decimal(item, cells, 'height', { max: 1000 }), weight: decimal(item, cells, 'weight', { max: 1000 })
    };
    const highlights = [1, 2, 3, 4].map((n) => text(item, cells, `highlight_${n}`, { max: 80 })).filter(Boolean);
    const sections = [];
    for (let n = 1; n <= 4; n++) {
      const t = text(item, cells, `section_${n}_title`, { max: 120 });
      const b = text(item, cells, `section_${n}_body`, { max: 4000 });
      if (b && !t) err(item, `section_${n}_title`, `section_${n}_body is filled but section_${n}_title is empty`);
      else if (t) sections.push({ title: t, body: b });
    }
    const pz = {
      enabled: bool(item, cells, 'personalization_enabled'),
      label: text(item, cells, 'personalization_label', { max: 40 }),
      maxLines: whole(item, cells, 'personalization_max_lines', { min: 1, max: 6 }),
      maxCharsPerLine: whole(item, cells, 'personalization_max_chars', { min: 1, max: 60 }),
      feePaise: money(item, cells, 'personalization_fee'),
      required: bool(item, cells, 'personalization_required'),
      instructions: text(item, cells, 'personalization_instructions', { max: 300 })
    };
    const pzFilled = Object.fromEntries(Object.entries(pz).filter(([, v]) => v !== null && v !== ''));
    if (Object.keys(pzFilled).some((k) => k !== 'enabled') && pz.enabled !== true && !(isUpdate && ex?.personalization?.enabled && pz.enabled === null)) {
      warn(item, 'personalization_enabled', 'personalization_* cells are ignored because personalization_enabled is not TRUE');
    }

    /* related products, by code */
    const relatedCodes = [...new Set(splitList(cells.related_codes).map((x) => x.toUpperCase()))].filter((x) => x !== code);
    if (splitList(cells.related_codes).some((x) => x.toUpperCase() === code)) warn(item, 'related_codes', 'A product cannot be related to itself, so its own code is ignored');
    if (relatedCodes.length > MAX_RELATED) err(item, 'related_codes', `${relatedCodes.length} related products is too many (maximum ${MAX_RELATED})`);
    const unknownCodes = relatedCodes.filter((x) => !snapshot.productsByCode.has(x) && !codesInFile.has(x));
    for (const u of unknownCodes) {
      err(item, 'related_codes', `No product has the code "${u}". Copy codes from the "Existing products" tab, or add that product to the Products tab.`, suggest(u, [...snapshot.productsByCode.keys(), ...codesInFile]), 'NOT_FOUND');
    }

    /* possible duplicate title (new products only) */
    if (!isUpdate && title && tax) {
      const lower = title.toLowerCase();
      const dbHit = item._catId ? snapshot.titles.get(item._catId)?.get(lower) : null;
      if (dbHit && dbHit.code !== code) confirm(item, 'title', `Possible duplicate: "${title}" already exists in this category${dbHit.code ? ` (code ${dbHit.code})` : ' (made by hand, no code)'}. Import it anyway?`, undefined, 'POSSIBLE_DUPLICATE');
      const fk = `${item._scope}|${lower}`;
      if (fileTitles.has(fk) && fileTitles.get(fk) !== code) confirm(item, 'title', `Possible duplicate: another row in this file (${fileTitles.get(fk)}) has the same title in the same category.`, undefined, 'POSSIBLE_DUPLICATE');
      else fileTitles.set(fk, code);
    }

    item.data = {
      code, title, description, pricePaise: price, mrpPaise: mrp, stock, tax, images: refs,
      shortDescription, brandLine, lifeStage, material, color, size, tags, badges,
      isFeatured, isBestseller, isActive, dims, highlights, sections, personalization: pzFilled,
      hasVariantRows, replaceImages: refs.length > 0, taxLabel: item.data.taxLabel, relatedCodes
    };

    /* ---- updates: compute what would change ---- */
    if (isUpdate) {
      item.label = `${code} - ${title || ex.title}`;
      if (title) diff(item, 'title', 'Title', ex.title, title);
      if (relatedCodes.length) {
        const before = (ex.relatedProducts || []).map((r) => relatedCodeById.get(String(r)) || '(no code)');
        diff(item, 'relatedProducts', 'Related products', before, relatedCodes, (x) => x.join(', ') || '-');
      }
      if (description) diff(item, 'description', 'Description', ex.description, description);
      if (price !== null) diff(item, 'price', 'Price', ex.price, price, rupees);
      if (mrp !== null) diff(item, 'originalPrice', 'MRP', ex.originalPrice || 0, mrp, rupees);
      if (shortDescription) diff(item, 'shortDescription', 'Short description', ex.shortDescription || '', shortDescription);
      if (brandLine) diff(item, 'brandLine', 'Brand line', ex.brandLine || '', brandLine);
      if (lifeStage) diff(item, 'lifeStage', 'Life stage', ex.lifeStage || '', lifeStage);
      if (material) diff(item, 'material', 'Material', ex.material || '', material);
      if (!hasVariantRows && color) diff(item, 'color', 'Colour', ex.color || '', color);
      if (!hasVariantRows && size) diff(item, 'size', 'Size', ex.size || '', size);
      if (tags.length) diff(item, 'tags', 'Tags', ex.tags || [], tags, (x) => x.join(', '));
      if (badges.length) diff(item, 'badges', 'Badges', ex.badges || [], badges, (x) => x.join(', '));
      if (isFeatured !== null) diff(item, 'isFeatured', 'Featured', !!ex.isFeatured, isFeatured, (x) => (x ? 'yes' : 'no'));
      if (isBestseller !== null) diff(item, 'isBestseller', 'Bestseller', !!ex.isBestseller, isBestseller, (x) => (x ? 'yes' : 'no'));
      if (isActive !== null) diff(item, 'isActive', 'Visible', !!ex.isActive, isActive, (x) => (x ? 'yes' : 'no'));
      for (const [k, label] of [['length', 'Length'], ['breadth', 'Breadth'], ['height', 'Height'], ['weight', 'Weight']]) {
        if (dims[k] !== null) diff(item, `dimensions.${k}`, label, ex.dimensions?.[k], dims[k]);
      }
      if (highlights.length) diff(item, 'highlights', 'Highlights', (ex.highlights || []).map((h) => h.label), highlights, (x) => x.join(' | '));
      if (sections.length) diff(item, 'sections', 'Info boxes', (ex.sections || []).map((s) => s.title), sections.map((s) => s.title), (x) => x.join(' | '));
      for (const [k, label, fmt] of [['enabled', 'Engraving on', (x) => (x ? 'yes' : 'no')], ['label', 'Engraving label'], ['maxLines', 'Engraving lines'], ['maxCharsPerLine', 'Engraving characters'], ['required', 'Engraving required', (x) => (x ? 'yes' : 'no')], ['instructions', 'Engraving help text']]) {
        if (k in pzFilled) diff(item, `personalization.${k}`, label, ex.personalization?.[k], pzFilled[k], fmt || ((x) => x));
      }
      if ('feePaise' in pzFilled) diff(item, 'personalization.fee', 'Engraving fee', ex.personalization?.fee || 0, pzFilled.feePaise, rupees);
      if (tax) {
        const exCat = catById.get(String(ex.category));
        const exSub = ex.subcategory ? catById.get(String(ex.subcategory)) : null;
        const before = [dbAnimalName(ex.petType), exCat?.name, exSub?.name].filter(Boolean).join(' / ');
        diff(item, 'taxonomy', 'Animal / category', before, item.data.taxLabel);
      }
      if (refs.length) item.changes.push({ field: 'images', label: 'Photos', before: `${(ex.images || []).length} photo(s)`, after: `${refs.length} photo(s) (replaces all current photos)` });
      if (!hasVariantRows && stock !== null) diff(item, 'inventory', 'Stock', ex.inventory, stock, (x) => x, { stock: true });
    }
    finalize(item);
  }

  /* ================================================================== */
  /*  variants: link to products, compute variant-level changes          */
  /* ================================================================== */
  for (const [code, list] of variantsByCode) {
    const p = productCodes.get(code);
    for (const { item, data } of list) {
      if (!p) {
        if (!item.issues.some((i) => i.field === 'product_code')) {
          err(item, 'product_code', `product_code "${code}" is not on the Products tab. Add the product there (for an existing product, just fill its code).`, suggest(code, [...productCodes.keys()]));
        }
      } else if (p.action === 'exists') {
        item.action = 'exists';
        info(item, `Product ${code} already exists. Not changed.`);
      } else if (p.action === 'update') {
        const exV = (snapshot.productsByCode.get(code).variants || []).find((v) => `${(v.color?.name || '').toLowerCase()}|${(v.size?.label || '').toLowerCase()}` === data.comboKey);
        if (!exV) {
          item.action = 'create';
          item.changes.push({ field: 'variant', label: 'New option', before: '-', after: `${[data.color, data.size].filter(Boolean).join(' / ')} (stock ${data.stock})`, stock: false });
        } else {
          item.action = 'update';
          if (data.pricePaise !== null) diff(item, 'variant.price', 'Price', exV.price ?? null, data.pricePaise, (x) => (x == null ? 'product price' : rupees(x)));
          if (data.mrpPaise !== null) diff(item, 'variant.mrp', 'MRP', exV.originalPrice ?? null, data.mrpPaise, (x) => (x == null ? '-' : rupees(x)));
          if (data.hex) diff(item, 'variant.hex', 'Colour code', exV.color?.hex || '', data.hex);
          if (data.range) diff(item, 'variant.range', 'Size note', exV.size?.range || '', data.range);
          if (data.sku) diff(item, 'variant.sku', 'SKU', exV.sku || '', data.sku);
          if (data.isActive !== null) diff(item, 'variant.isActive', 'Available', exV.isActive !== false, data.isActive, (x) => (x ? 'yes' : 'no'));
          if (data.stock !== null) diff(item, 'variant.stock', 'Stock', exV.inventory ?? 0, data.stock, (x) => x, { stock: true });
          if (!effective(item.changes).length) {
            const onlyStock = item.changes.length > 0;
            item.action = 'exists';
            info(item, onlyStock ? 'Only the stock differs, and stock is changed only when "Also update stock" is ticked.' : 'No change for this option.');
          }
        }
      }
      if (p && item.issues.some((i) => i.level === 'error') && !p.issues.some((i) => i.field === 'variants')) {
        err(p, 'variants', `An option on the Variants tab (row ${item.row}) has a problem, so this product cannot be imported yet.`);
        finalize(p);
      }
      item.data.productItemId = p?.id || null;
      finalize(item);
    }
  }
  // products that look unchanged but have changed options must stay 'update'
  for (const p of productRows.length ? [...productCodes.values()] : []) {
    if (p.action !== 'update' || p.status === 'error') continue;
    const vchanges = (variantsByCode.get(p.data.code) || []).some(({ item }) => item.action === 'create' || item.action === 'update');
    p.data.variantChanges = vchanges;
    if (!effective(p.changes).length && !vchanges) { p.action = 'exists'; info(p, `Product ${p.data.code} already exists. Nothing to change${p.changes.length ? ' (stock is changed only when "Also update stock" is ticked)' : ''}.`); finalize(p); }
  }
  for (const it of items) { delete it._catId; delete it._scope; }

  /* ================================================================== */
  const summary = summarize(items, mode, updateStock);
  return { items, fileIssues, summary };
}

export function summarize(items, mode, updateStock) {
  const bySheet = {};
  const total = { rows: items.length, ready: 0, warning: 0, confirm: 0, error: 0, exists: 0, skipped: 0, toCreate: 0, toUpdate: 0 };
  for (const it of items) {
    const s = (bySheet[it.sheet] ||= { rows: 0, ready: 0, warning: 0, confirm: 0, error: 0, exists: 0, skipped: 0, toCreate: 0, toUpdate: 0 });
    for (const bucket of [s, total]) {
      bucket.rows++;
      bucket[it.status]++;
      if (it.status !== 'error' && it.action === 'create') bucket.toCreate++;
      if (it.status !== 'error' && it.action === 'update') bucket.toUpdate++;
    }
  }
  return { mode, updateStock, total, bySheet };
}
