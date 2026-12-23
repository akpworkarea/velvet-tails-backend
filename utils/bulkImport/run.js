import PetType from '../../models/PetType.js';
import Category from '../../models/Category.js';
import Product from '../../models/Product.js';
import { slugKey } from './text.js';

/**
 * Executes a checked plan. Order: animals -> categories -> subcategories -> products (with their variants).
 * Every item is independent: one failure never stops the others, and pictures uploaded for a failed item are removed.
 * Existing data is only touched by items whose action is 'update' (modes B and C), never deleted.
 *
 * Approval rules
 *   A / B : items that need a decision (similar names, possible duplicates) and, in B, every update,
 *           run only if the admin approved them (approve = 'all' | [itemIds]).
 *   C     : updates are applied automatically (no review). Items that need a human decision are NOT applied.
 *
 * deps: { upload(ref, 'products'|'catalog') -> {url, publicId}, destroy(publicId), afterRun() }
 */

const isDup = (e) => e && e.code === 11000;
const copyImage = (img) => (img && img.publicId ? { url: img.url, publicId: img.publicId } : null);   // copy, never keep a live reference

export async function runImport({ items, mode, updateStock = false, approve = [], exclude = [], deps, onProgress = async () => {} }) {
  const approveAll = approve === 'all';
  const approved = new Set(Array.isArray(approve) ? approve : []);
  const excluded = new Set(exclude || []);

  /* ---------- live lookups (re-checked now, not trusted from the plan) ---------- */
  const animalByKey = new Map();
  const topByKey = new Map();          // animalId|key
  const subByKey = new Map();          // parentId|key
  const nextOrder = new Map();         // scope -> next sortOrder

  const reg = {
    animal: (a) => { animalByKey.set(slugKey(a.name), a); if (a.slug) animalByKey.set(String(a.slug).toLowerCase(), a); },
    cat: (c) => {
      const map = c.parent ? subByKey : topByKey;
      const scope = c.parent ? String(c.parent) : String(c.petType);
      map.set(`${scope}|${slugKey(c.name)}`, c);
      if (c.slug) map.set(`${scope}|${String(c.slug).toLowerCase()}`, c);
    }
  };
  for (const a of await PetType.find().lean()) reg.animal(a);
  for (const c of await Category.find().lean()) reg.cat(c);

  const scopeOrder = (scope, existing) => {
    if (!nextOrder.has(scope)) nextOrder.set(scope, Math.max(0, ...existing.map((x) => x.sortOrder || 0)) + 1);
    const n = nextOrder.get(scope);
    nextOrder.set(scope, n + 1);
    return n;
  };
  const allAnimals = () => [...new Set(animalByKey.values())];
  const siblingsTop = (animalId) => [...new Set([...topByKey.entries()].filter(([k]) => k.startsWith(`${animalId}|`)).map(([, v]) => v))];
  const siblingsSub = (parentId) => [...new Set([...subByKey.entries()].filter(([k]) => k.startsWith(`${parentId}|`)).map(([, v]) => v))];

  const findAnimal = (key) => animalByKey.get(key);
  const findTop = (animalId, key) => topByKey.get(`${animalId}|${key}`);
  const findSub = (parentId, key) => subByKey.get(`${parentId}|${key}`);

  /* ---------- variants grouped by product code ---------- */
  const variantsOf = new Map();
  for (const it of items) {
    if (it.kind !== 'variant' || it.status === 'error') continue;
    if (!variantsOf.has(it.data.code)) variantsOf.set(it.data.code, []);
    variantsOf.get(it.data.code).push(it);
  }

  /* ---------- who runs? ---------- */
  const decide = (it) => {
    if (it.kind === 'variant') return { run: false, outcome: 'with-product' };
    if (it.status === 'error') return { run: false, outcome: 'not-imported', message: 'Has an error. Fix it and check again.' };
    if (it.status === 'skipped') return { run: false, outcome: 'skipped', message: it.issues.find((i) => i.level === 'warning')?.message || 'Ignored' };
    if (it.status === 'exists') return { run: false, outcome: 'unchanged', message: it.issues.find((i) => i.level === 'info')?.message || 'Already exists' };
    if (excluded.has(it.id)) return { run: false, outcome: 'skipped', message: 'Left out by the admin' };
    const needsDecision = it.issues.some((i) => i.level === 'confirm');
    if (mode === 'C') {
      if (needsDecision) return { run: false, outcome: 'skipped', message: 'Needs a human decision (similar name or possible duplicate). Mode C does not apply these automatically. Check it in Mode A or B.' };
      return { run: true };
    }
    if ((it.action === 'update' || needsDecision) && !(approveAll || approved.has(it.id))) {
      return { run: false, outcome: 'skipped', message: it.action === 'update' ? 'Update was not approved' : 'Not confirmed by the admin' };
    }
    return { run: true };
  };

  const ordered = [...['animal', 'category', 'subcategory', 'product'].flatMap((k) => items.filter((i) => i.kind === k))];
  const decisions = new Map(ordered.map((it) => [it.id, decide(it)]));
  const results = new Map();
  const progress = { total: [...decisions.values()].filter((d) => d.run).length, done: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0 };

  /* ---------- catalog executors ---------- */
  const uploadAll = async (refs, kind) => {
    const settled = await Promise.allSettled(refs.map((r) => deps.upload(r, kind)));
    const ok = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value);
    const bad = settled.find((s) => s.status === 'rejected');
    if (bad) { for (const u of ok) await deps.destroy(u.publicId); throw new Error(`Picture upload failed: ${bad.reason?.message || bad.reason}`); }
    return ok;
  };

  const updateCatalogDoc = async (Model, it) => {
    const d = it.data;
    const doc = await Model.findById(it.existingId);
    if (!doc) throw new Error('This item no longer exists');
    const old = copyImage(doc.image);
    let img = null; let saved = false;
    try {
      if (d.image) [img] = await uploadAll([d.image], 'catalog');
      if (d.description) doc.description = d.description;
      if (d.sortOrder !== null && d.sortOrder !== undefined) doc.sortOrder = d.sortOrder;
      if (d.isActive !== null && d.isActive !== undefined) doc.isActive = d.isActive;
      if (d.group && 'group' in doc.schema.paths) doc.group = d.group;
      if (img) doc.image = img;
      await doc.save();
      saved = true;
      if (img && old) await deps.destroy(old.publicId);
      return { outcome: 'updated', docId: String(doc._id) };
    } catch (e) {
      if (img && !saved) await deps.destroy(img.publicId);
      throw e;
    }
  };

  const execAnimal = async (it) => {
    const d = it.data;
    if (it.action === 'update') return updateCatalogDoc(PetType, it);
    if (findAnimal(d.key)) return { outcome: 'unchanged', message: `"${d.name}" already exists now (created since the check)` };
    let img = null;
    try {
      if (d.image) [img] = await uploadAll([d.image], 'catalog');
      const doc = await PetType.create({
        name: d.name, description: d.description || '', isActive: d.isActive ?? true,
        sortOrder: d.sortOrder ?? scopeOrder('animals', allAnimals()), ...(img ? { image: img } : {})
      });
      reg.animal(doc.toObject());
      return { outcome: 'created', docId: String(doc._id) };
    } catch (e) { if (img) await deps.destroy(img.publicId); throw e; }
  };

  const execCategory = async (it) => {
    const d = it.data;
    if (it.action === 'update') return updateCatalogDoc(Category, it);
    const a = findAnimal(d.animalKey);
    if (!a) return { outcome: 'skipped', message: `Animal "${d.animalKey}" does not exist (it was not created)` };
    if (findTop(a._id, d.key)) return { outcome: 'unchanged', message: `"${d.name}" already exists now (created since the check)` };
    let img = null;
    try {
      if (d.image) [img] = await uploadAll([d.image], 'catalog');
      const doc = await Category.create({
        name: d.name, petType: a._id, parent: null, description: d.description || '', group: d.group || '',
        isActive: d.isActive ?? true, sortOrder: d.sortOrder ?? scopeOrder(`top:${a._id}`, siblingsTop(a._id)), ...(img ? { image: img } : {})
      });
      reg.cat(doc.toObject());
      return { outcome: 'created', docId: String(doc._id) };
    } catch (e) { if (img) await deps.destroy(img.publicId); throw e; }
  };

  const execSubcategory = async (it) => {
    const d = it.data;
    if (it.action === 'update') return updateCatalogDoc(Category, it);
    const a = findAnimal(d.animalKey);
    const parent = a && findTop(a._id, d.categoryKey);
    if (!a || !parent) return { outcome: 'skipped', message: `Category "${d.categoryKey}" does not exist (it was not created)` };
    if (findSub(parent._id, d.key)) return { outcome: 'unchanged', message: `"${d.name}" already exists now (created since the check)` };
    let img = null;
    try {
      if (d.image) [img] = await uploadAll([d.image], 'catalog');
      const doc = await Category.create({
        name: d.name, petType: a._id, parent: parent._id, description: d.description || '', group: d.group || '',
        isActive: d.isActive ?? true, sortOrder: d.sortOrder ?? scopeOrder(`sub:${parent._id}`, siblingsSub(parent._id)), ...(img ? { image: img } : {})
      });
      reg.cat(doc.toObject());
      return { outcome: 'created', docId: String(doc._id) };
    } catch (e) { if (img) await deps.destroy(img.publicId); throw e; }
  };

  /* ---------- products ---------- */
  const resolveTax = (tax) => {
    const a = findAnimal(tax.animalKey);
    const c = a && findTop(a._id, tax.categoryKey);
    const s = c && tax.subcategoryKey ? findSub(c._id, tax.subcategoryKey) : null;
    if (!a) return { error: `Animal "${tax.animalKey}" does not exist (it was not created)` };
    if (!c) return { error: `Category "${tax.categoryKey}" does not exist (it was not created)` };
    if (tax.subcategoryKey && !s) return { error: `Subcategory "${tax.subcategoryKey}" does not exist (it was not created)` };
    return { petType: a._id, category: c._id, subcategory: s ? s._id : null };
  };

  const variantDoc = (v) => ({
    ...(v.sku ? { sku: v.sku } : {}),
    color: { ...(v.color ? { name: v.color } : {}), ...(v.hex ? { hex: v.hex } : {}) },
    size: { ...(v.size ? { label: v.size } : {}), ...(v.range ? { range: v.range } : {}) },
    ...(v.pricePaise !== null ? { price: v.pricePaise } : {}),
    ...(v.mrpPaise !== null ? { originalPrice: v.mrpPaise } : {}),
    inventory: v.stock ?? 0,
    isActive: v.isActive ?? true
  });

  const personalizationFor = (pz) => ({
    enabled: true, label: pz.label || 'Engraving', maxLines: pz.maxLines ?? 2, maxCharsPerLine: pz.maxCharsPerLine ?? 20,
    fee: pz.feePaise ?? 0, required: pz.required === true, instructions: pz.instructions || ''
  });

  const execProduct = async (it) => {
    const d = it.data;
    const vlist = (variantsOf.get(d.code) || []).filter((v) => v.action !== 'skip' && v.action !== 'exists').map((v) => v.data);
    const allV = (variantsOf.get(d.code) || []).map((v) => v.data);

    if (it.action === 'create') {
      if (await Product.exists({ productCode: d.code })) return { outcome: 'skipped', message: `Product ${d.code} was created by someone else since the check. Check the file again to update it.` };
      const tax = resolveTax(d.tax);
      if (tax.error) return { outcome: 'skipped', message: tax.error };
      let uploaded = [];
      try {
        uploaded = await uploadAll(d.images, 'products');
        const data = {
          productCode: d.code, title: d.title, description: d.description, price: d.pricePaise, images: uploaded,
          petType: tax.petType, category: tax.category, subcategory: tax.subcategory,
          tags: d.tags, badges: d.badges, inventory: allV.length ? 0 : (d.stock ?? 0),
          dimensions: { length: d.dims.length ?? 10, breadth: d.dims.breadth ?? 10, height: d.dims.height ?? 10, weight: d.dims.weight ?? 0.5 }
        };
        if (d.mrpPaise !== null) data.originalPrice = d.mrpPaise;
        if (d.isFeatured !== null) data.isFeatured = d.isFeatured;
        if (d.isBestseller !== null) data.isBestseller = d.isBestseller;
        if (d.isActive !== null) data.isActive = d.isActive;
        if (d.lifeStage) data.lifeStage = d.lifeStage;
        if (d.material) data.material = d.material;
        if (d.shortDescription) data.shortDescription = d.shortDescription;
        if (d.brandLine) data.brandLine = d.brandLine;
        if (!allV.length && d.color) data.color = d.color;
        if (!allV.length && d.size) data.size = d.size;
        if (d.highlights.length) data.highlights = d.highlights.map((label) => ({ label }));
        if (d.sections.length) data.sections = d.sections;
        if (d.personalization.enabled === true) data.personalization = personalizationFor(d.personalization);
        if (allV.length) data.variants = allV.map(variantDoc);
        const doc = await Product.create(data);
        return { outcome: 'created', docId: String(doc._id) };
      } catch (e) {
        for (const u of uploaded) await deps.destroy(u.publicId);
        if (isDup(e)) throw new Error('A product or variant with this code/SKU already exists');
        throw e;
      }
    }

    /* update */
    const doc = await Product.findOne({ productCode: d.code });
    if (!doc) throw new Error(`Product ${d.code} no longer exists`);
    const oldImages = (doc.images || []).map((i) => ({ publicId: i.publicId }));    // copy before replacing
    let uploaded = []; let saved = false;
    try {
      let tax = null;
      if (d.tax) { tax = resolveTax(d.tax); if (tax.error) return { outcome: 'skipped', message: tax.error }; }
      if (d.replaceImages) uploaded = await uploadAll(d.images, 'products');

      if (d.title) doc.title = d.title;
      if (d.description) doc.description = d.description;
      if (d.pricePaise !== null) doc.price = d.pricePaise;
      if (d.mrpPaise !== null) doc.originalPrice = d.mrpPaise;
      if (d.shortDescription) doc.shortDescription = d.shortDescription;
      if (d.brandLine) doc.brandLine = d.brandLine;
      if (d.lifeStage) doc.lifeStage = d.lifeStage;
      if (d.material) doc.material = d.material;
      if (!allV.length && !doc.variants.length) { if (d.color) doc.color = d.color; if (d.size) doc.size = d.size; }
      if (d.tags.length) doc.tags = d.tags;
      if (d.badges.length) doc.badges = d.badges;
      if (d.isFeatured !== null) doc.isFeatured = d.isFeatured;
      if (d.isBestseller !== null) doc.isBestseller = d.isBestseller;
      if (d.isActive !== null) doc.isActive = d.isActive;
      for (const k of ['length', 'breadth', 'height', 'weight']) if (d.dims[k] !== null) doc.set(`dimensions.${k}`, d.dims[k]);
      if (d.highlights.length) doc.highlights = d.highlights.map((label) => ({ label }));
      if (d.sections.length) doc.sections = d.sections;
      const pz = d.personalization;
      for (const [src, dst] of [['enabled', 'enabled'], ['label', 'label'], ['maxLines', 'maxLines'], ['maxCharsPerLine', 'maxCharsPerLine'], ['feePaise', 'fee'], ['required', 'required'], ['instructions', 'instructions']]) {
        if (src in pz) doc.set(`personalization.${dst}`, pz[src]);
      }
      if (tax) { doc.petType = tax.petType; doc.category = tax.category; doc.subcategory = tax.subcategory; }
      if (uploaded.length) doc.images = uploaded;
      if (updateStock && d.stock !== null && !allV.length && !doc.variants.length) doc.inventory = d.stock;

      for (const v of allV) {
        const combo = `${(v.color || '').toLowerCase()}|${(v.size || '').toLowerCase()}`;
        const ex = doc.variants.find((x) => `${(x.color?.name || '').toLowerCase()}|${(x.size?.label || '').toLowerCase()}` === combo);
        if (!ex) { doc.variants.push(variantDoc(v)); continue; }                   // new option: its stock is its starting stock
        if (v.pricePaise !== null) ex.price = v.pricePaise;
        if (v.mrpPaise !== null) ex.originalPrice = v.mrpPaise;
        if (v.hex) ex.set('color.hex', v.hex);
        if (v.range) ex.set('size.range', v.range);
        if (v.sku) ex.sku = v.sku;
        if (v.isActive !== null) ex.isActive = v.isActive;
        if (updateStock && v.stock !== null) ex.inventory = v.stock;
      }
      await doc.save();
      saved = true;
      for (const o of oldImages) if (uploaded.length) await deps.destroy(o.publicId);
      return { outcome: 'updated', docId: String(doc._id) };
    } catch (e) {
      if (!saved) for (const u of uploaded) await deps.destroy(u.publicId);
      if (isDup(e)) throw new Error('That SKU is already used by another product');
      throw e;
    }
  };

  const EXEC = { animal: execAnimal, category: execCategory, subcategory: execSubcategory, product: execProduct };

  /* ---------- go ---------- */
  for (const it of ordered) {
    const dec = decisions.get(it.id);
    if (!dec.run) {
      results.set(it.id, { id: it.id, sheet: it.sheet, row: it.row, label: it.label, outcome: dec.outcome, message: dec.message || '' });
      if (dec.outcome === 'skipped' || dec.outcome === 'not-imported') progress.skipped++;
      continue;
    }
    let r;
    try {
      r = await EXEC[it.kind](it);
    } catch (e) {
      r = { outcome: 'failed', message: e.name === 'ValidationError' ? Object.values(e.errors).map((x) => x.message).join(', ') : (isDup(e) ? 'It already exists (same name or code)' : e.message) };
    }
    const res = { id: it.id, sheet: it.sheet, row: it.row, label: it.label, ...r };
    if (it.action === 'update' && r.outcome === 'updated') res.changes = it.changes;     // audit trail (before -> after)
    results.set(it.id, res);
    progress.done++;
    if (r.outcome === 'created') progress.created++;
    else if (r.outcome === 'updated') progress.updated++;
    else if (r.outcome === 'unchanged') progress.unchanged++;
    else if (r.outcome === 'skipped') progress.skipped++;
    else progress.failed++;
    await onProgress({ ...progress });
  }

  /* ---------- related products: linked last, so a code can point to a product created by this same file ---------- */
  for (const it of ordered.filter((i) => i.kind === 'product' && i.data.relatedCodes?.length)) {
    const res = results.get(it.id);
    if (res?.outcome !== 'created' && res?.outcome !== 'updated') continue;
    const found = await Product.find({ productCode: { $in: it.data.relatedCodes } }).select('productCode').lean();
    const idByCode = new Map(found.map((p) => [p.productCode, p._id]));
    const ids = it.data.relatedCodes.map((c) => idByCode.get(c)).filter(Boolean);
    const missing = it.data.relatedCodes.filter((c) => !idByCode.has(c));
    if (ids.length) await Product.updateOne({ _id: res.docId }, { $set: { relatedProducts: ids } });
    if (missing.length) res.message = `Saved, but these related codes could not be linked (not imported): ${missing.join(', ')}`;
  }

  /* variants report the outcome of their product */
  for (const it of items.filter((i) => i.kind === 'variant')) {
    const prod = ordered.find((p) => p.kind === 'product' && p.data.code === it.data.code);
    const pr = prod && results.get(prod.id);
    let outcome; let message = '';
    if (it.status === 'error') { outcome = 'not-imported'; message = 'Has an error. Fix it and check again.'; }
    else if (it.action === 'exists') { outcome = 'unchanged'; message = it.issues.find((i) => i.level === 'info')?.message || ''; }
    else if (!pr) { outcome = 'skipped'; message = 'Its product is not part of this import'; }
    else if (pr.outcome === 'created' || pr.outcome === 'updated') { outcome = it.action === 'create' ? 'created' : 'updated'; if (pr.outcome === 'created') outcome = 'created'; }
    else { outcome = pr.outcome === 'failed' ? 'failed' : 'skipped'; message = `Its product was not imported: ${pr.message}`; }
    results.set(it.id, { id: it.id, sheet: it.sheet, row: it.row, label: it.label, outcome, message, ...(outcome === 'updated' ? { changes: it.changes } : {}) });
  }

  if (deps.afterRun) deps.afterRun();
  return { progress, results: items.map((i) => results.get(i.id)).filter(Boolean) };
}
