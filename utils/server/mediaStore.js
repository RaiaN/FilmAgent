import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getServerTosConfig, hasServerTosConfig, putTosObject, downloadTosObject, listTosObjects } from './tosUpload';
import { STORE_DIR } from './assetGroup';

// CLOUD-FIRST content-addressed MEDIA STORE. Two tiers, one identity:
//   • TOS `projects/media/<sha256>.<ext>` — the SOURCE OF TRUTH;
//   • local `~/.modelark-starter-kit/media/<sha256>.<ext>` — a WORKING AREA of at most
//     WORKING_BYTES: what a step on this machine needs as a file (a new result on its way up, a
//     video to seek or cut, a frame to grab). The oldest files go first, and only once TOS holds them.
// Server code imports THESE functions (check-in at generation, direct reads for ffmpeg — never an
// HTTP hop to ourselves). The browser's window into the same store is /api/film/media.
// Check-in answers once the bytes are in the working area: the TOS copy is made behind it, and the
// key stays in .unmirrored.json until that copy lands. Whoever needs the cloud copy (a presign, a
// cloud save) calls mirrorKeyToTos itself and waits for it there.

const MEDIA_DIR = path.join(STORE_DIR, 'media');
const UNMIRRORED_FILE = path.join(MEDIA_DIR, '.unmirrored.json');
export const CLOUD_MEDIA_PREFIX = 'projects/media';

const EXT_BY_TYPE = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'application/json': 'json', 'model/gltf-binary': 'glb' };
export const TYPE_BY_EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', json: 'application/json', glb: 'model/gltf-binary' };

export const KEY_RE = /^[a-f0-9]{16,64}\.[a-z0-9]{1,5}$/i; // hash.ext only — nothing path-shaped

// ---- unmirrored ledger (keys whose TOS mirror failed; reconciled at cloud-save) ----
const readUnmirrored = () => {
  try { const v = JSON.parse(fs.readFileSync(UNMIRRORED_FILE, 'utf8')); return Array.isArray(v) ? v : []; } catch { return []; }
};
const writeUnmirrored = (keys) => {
  try { fs.mkdirSync(MEDIA_DIR, { recursive: true }); fs.writeFileSync(UNMIRRORED_FILE, JSON.stringify([...new Set(keys)])); } catch { /* ledger is best-effort */ }
};
export const markUnmirrored = (key) => writeUnmirrored([...readUnmirrored(), key]);
export const clearUnmirrored = (key) => writeUnmirrored(readUnmirrored().filter((k) => k !== key));
export const listUnmirrored = () => readUnmirrored();

// ---- the working area's size ----------------------------------------------------------------
const WORKING_BYTES = 2 * 1024 ** 3;
const IN_USE_MS = 10 * 60 * 1000;
const inCloud = globalThis.modelarkInCloud || (globalThis.modelarkInCloud = new Set());
const trimming = globalThis.modelarkTrim || (globalThis.modelarkTrim = { running: null, last: 0 });
// Oldest-used first, down to 80% of the cap: a file goes only when TOS lists it, never while it is
// waiting to go up or was used in the last ten minutes. One listing of the bucket answers for all.
export const trimWorkingArea = async () => {
  const cfg = getServerTosConfig();
  if (!hasServerTosConfig(cfg) || !fs.existsSync(MEDIA_DIR)) return { removed: 0, kept: 0 };
  const waiting = new Set(readUnmirrored());
  const files = fs.readdirSync(MEDIA_DIR).filter((k) => KEY_RE.test(k)).map((k) => {
    try { const st = fs.statSync(path.join(MEDIA_DIR, k)); return { k, size: st.size, used: Math.max(st.atimeMs, st.mtimeMs) }; } catch { return null; }
  }).filter(Boolean).sort((a, b) => a.used - b.used);
  let total = files.reduce((n, f) => n + f.size, 0);
  if (total <= WORKING_BYTES) return { removed: 0, kept: 0 };
  (await listTosObjects({ ...cfg, prefix: `${CLOUD_MEDIA_PREFIX}/`, maxKeys: Infinity })).forEach((o) => inCloud.add(o.key.split('/').pop()));
  let removed = 0;
  let kept = 0;
  for (const f of files) {
    if (total <= WORKING_BYTES * 0.8) break;
    if (waiting.has(f.k) || !inCloud.has(f.k) || Date.now() - f.used < IN_USE_MS) { kept += 1; continue; } // eslint-disable-line no-continue
    try { fs.unlinkSync(path.join(MEDIA_DIR, f.k)); total -= f.size; removed += 1; } catch { kept += 1; }
  }
  console.info(`[media] working area: ${removed} file(s) removed, ${kept} kept, ${(total / 1024 ** 3).toFixed(1)} GB left`);
  return { removed, kept };
};
// At most one trim at a time, and not more than once a minute.
const trimSoon = () => {
  if (trimming.running || Date.now() - trimming.last < 60000) return;
  trimming.last = Date.now();
  trimming.running = trimWorkingArea().catch((e) => console.warn(`[media] trimming the working area failed: ${e.message}`)).finally(() => { trimming.running = null; });
};
// A file a step reads counts as used now.
const touch = (file) => { try { const st = fs.statSync(file); fs.utimesSync(file, new Date(), st.mtime); } catch { /* the trim only reads it */ } };

// Mirror one store file to TOS (content-addressed key; no-op when already up). One upload
// per key at a time: a second caller waits on the one already going.
const mirroring = globalThis.modelarkMirroring || (globalThis.modelarkMirroring = new Map());
export const mirrorKeyToTos = (key, buf) => {
  if (mirroring.has(key)) return mirroring.get(key);
  const run = (async () => {
    const cfg = getServerTosConfig();
    if (!hasServerTosConfig(cfg)) return { mirrored: false, reason: 'TOS not configured' };
    const bytes = buf || fs.readFileSync(path.join(MEDIA_DIR, key));
    const ext = key.split('.').pop().toLowerCase();
    await putTosObject({ ...cfg, objectKey: `${CLOUD_MEDIA_PREFIX}/${key}`, buffer: bytes, contentType: TYPE_BY_EXT[ext] || 'application/octet-stream' });
    inCloud.add(key);
    return { mirrored: true };
  })().finally(() => mirroring.delete(key));
  mirroring.set(key, run);
  return run;
};

// Check BYTES into the store → the stable store url. The bytes are on disk when this answers.
export const checkInBytes = async (buf, contentType = '') => {
  const ctype = String(contentType || '').split(';')[0].trim().toLowerCase();
  const ext = EXT_BY_TYPE[ctype] || 'bin';
  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32);
  const key = `${hash}.${ext}`;
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const file = path.join(MEDIA_DIR, key);
  if (!fs.existsSync(file)) fs.writeFileSync(file, buf);
  else touch(file);
  markUnmirrored(key);
  mirrorKeyToTos(key, buf).then((m) => { if (m.mirrored) clearUnmirrored(key); trimSoon(); }).catch((e) => console.warn(`[media] ${key} is not in the cloud yet: ${e.message}`));
  return { key, url: `/api/film/media?key=${encodeURIComponent(key)}` };
};

// Check a SOURCE URL in (http(s) while it's alive, or a data: url whose base64 IS the
// bytes) — the fetch-then-check-in every producing route uses.
// A download is dropped only when it stalls (`stallMs` without a byte), never for being long: a big
// master on a slow link still lands instead of starting over on every poll.
export const checkInUrl = async (url, { stallMs = 30000 } = {}) => {
  const src = String(url || '');
  if (!/^(https?:\/\/|data:)/.test(src)) throw new Error('an http(s) or data: url is required');
  const ctrl = new AbortController();
  let timer = null;
  const quiet = () => { clearTimeout(timer); timer = setTimeout(() => ctrl.abort(new Error(`source fetch stalled for ${stallMs / 1000} s`)), stallMs); };
  let buf; let ctype;
  try {
    quiet();
    const resp = await fetch(src, { signal: ctrl.signal });
    if (!resp.ok) throw new Error(`source fetch failed (${resp.status})`);
    const parts = [];
    if (resp.body) {
      // eslint-disable-next-line no-restricted-syntax
      for await (const part of resp.body) { parts.push(Buffer.from(part)); quiet(); }
    }
    buf = Buffer.concat(parts);
    ctype = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  } finally { clearTimeout(timer); }
  if (!buf || !buf.length) throw new Error('source returned no bytes');
  // Fall back to the url's own extension when the content-type is unhelpful.
  const urlExt = (src.split('?')[0].split('.').pop() || '').toLowerCase();
  const knownType = EXT_BY_TYPE[ctype] ? ctype : (TYPE_BY_EXT[urlExt] || ctype);
  return { ...(await checkInBytes(buf, knownType)), contentType: knownType, size: buf.length };
};

export const mediaFilePath = (key) => path.join(MEDIA_DIR, key);
export const mediaFileExists = (key) => fs.existsSync(path.join(MEDIA_DIR, key));

// Drop one key from the LOCAL store (disk file + unmirrored ledger). TOS mirror
// deletion is the caller's job (cloud purge does reference-counting first — the
// store itself can't know which projects still use a shared, content-addressed key).
export const deleteStoreKey = (key) => {
  if (!KEY_RE.test(String(key || ''))) return false;
  const file = path.resolve(MEDIA_DIR, key);
  if (!file.startsWith(MEDIA_DIR + path.sep)) return false;
  try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch { /* cache only — best effort */ }
  clearUnmirrored(key);
  return true;
};

// Extract a store key from ANY store-url shape (relative `/api/film/media?key=…` or an
// absolutized `http://host/api/film/media?key=…`). Null for non-store urls.
export const storeKeyFromUrl = (url) => {
  const m = /\/api\/film\/media\?key=([a-f0-9]{16,64}\.[a-z0-9]{1,5})\b/.exec(String(url || ''));
  return m ? m[1] : null;
};

// DIRECT in-process read-through: the working area, else TOS. With `keep` the bytes from TOS stay in
// the working area for the next step; without, they are only handed over. Server code calls THIS —
// never `fetch(http://<self>)`, which breaks behind https load balancers.
export const readStoreBytes = async (key, { keep = true } = {}) => {
  if (!KEY_RE.test(String(key || ''))) throw new Error('bad store key');
  const file = path.resolve(MEDIA_DIR, key);
  if (!file.startsWith(MEDIA_DIR + path.sep)) throw new Error('bad store key');
  const ext = key.split('.').pop().toLowerCase();
  const contentType = TYPE_BY_EXT[ext] || 'application/octet-stream';
  if (fs.existsSync(file)) { touch(file); return { buffer: fs.readFileSync(file), contentType }; }
  const cfg = getServerTosConfig();
  if (!hasServerTosConfig(cfg)) throw new Error('media not in the store (and no TOS mirror configured)');
  const { buffer } = await downloadTosObject({ ...cfg, objectKey: `${CLOUD_MEDIA_PREFIX}/${key}` });
  inCloud.add(key);
  if (keep) {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    fs.writeFileSync(file, buffer);
    trimSoon();
  }
  return { buffer, contentType };
};

// Ensure the file exists locally (read-through) and return its PATH — for ffmpeg-style
// consumers that want a file, not a buffer.
export const ensureStoreFile = async (key) => {
  const file = mediaFilePath(key);
  if (KEY_RE.test(String(key || '')) && fs.existsSync(file)) { touch(file); return file; }
  await readStoreBytes(key);
  return file;
};
