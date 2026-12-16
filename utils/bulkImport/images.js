import AdmZip from 'adm-zip';
import cloudinary from '../../config/cloudinary.js';
import { ALLOWED_IMAGE_EXT, extOf, baseName } from './text.js';

export const MAX_ZIP_UNCOMPRESSED = 1024 * 1024 * 1024; // 1 GB safety limit against zip bombs

/**
 * Opens the uploaded images ZIP and indexes it by lower-case filename (folders are ignored).
 * Returns { hasZip, index: Map(lowerName -> { name, size, count }), read(name) -> Buffer, issues }
 */
export function openZip(zipPath) {
  if (!zipPath) return { hasZip: false, index: new Map(), read: () => null, issues: [] };
  const issues = [];
  let zip;
  try { zip = new AdmZip(zipPath); }
  catch { return { hasZip: false, index: new Map(), read: () => null, issues: [{ level: 'error', sheet: null, message: 'The images file could not be read as a ZIP. Please upload a .zip file.' }] }; }

  const index = new Map();
  let total = 0;
  for (const e of zip.getEntries()) {
    if (e.isDirectory) continue;
    const base = baseName(e.entryName);
    if (!base || base.startsWith('.') || /(^|\/)__MACOSX\//.test(e.entryName)) continue;
    if (!ALLOWED_IMAGE_EXT.includes(extOf(base))) continue;
    total += e.header.size;
    const k = base.toLowerCase();
    const hit = index.get(k);
    if (hit) hit.count++; else index.set(k, { name: e.entryName, size: e.header.size, count: 1 });
  }
  if (total > MAX_ZIP_UNCOMPRESSED) {
    return { hasZip: false, index: new Map(), read: () => null, issues: [{ level: 'error', sheet: null, message: 'The images ZIP is too large when unpacked (limit 1 GB).' }] };
  }
  if (!index.size) issues.push({ level: 'warning', sheet: null, message: 'The images ZIP does not contain any jpg, png or webp pictures.' });
  return { hasZip: true, index, read: (name) => zip.readFile(name), issues };
}

const OPTIONS = {
  products: { folder: 'products', transformation: [{ width: 1200, height: 1200, crop: 'limit' }, { quality: 'auto' }] },
  catalog: { folder: 'catalog', transformation: [{ width: 1000, height: 1000, crop: 'limit' }, { quality: 'auto' }] }
};

/**
 * Real uploader: same folders, size limits and transformations as the normal admin uploads,
 * so bulk-imported pictures look exactly like hand-uploaded ones.
 * ref = { type: 'url'|'zip', value }  ->  { url, publicId }
 */
export const makeCloudinaryUploader = (zipReader) => async (ref, kind) => {
  const opts = { ...OPTIONS[kind], allowed_formats: ALLOWED_IMAGE_EXT, resource_type: 'image' };
  const attempt = async () => {
    if (ref.type === 'url') return cloudinary.uploader.upload(ref.value, opts);
    const buf = zipReader(ref.value);
    if (!buf) throw new Error(`"${ref.value}" is no longer available. Please check the file again.`);
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(opts, (e, r) => (e ? reject(e) : resolve(r)));
      stream.end(buf);
    });
  };
  let res;
  try { res = await attempt(); } catch (e1) { res = await attempt(); }   // one retry for network blips
  return { url: res.secure_url, publicId: res.public_id };
};

export const destroyCloudinary = async (publicId) => {
  if (!publicId) return;
  try { await cloudinary.uploader.destroy(publicId); }
  catch (e) { console.error(`Cloudinary cleanup failed for ${publicId}:`, e.message); }
};
