import { getServerTosConfig, hasServerTosConfig, putTosObject, downloadTosObject, listTosCommonPrefixes, listTosObjects, deleteTosObject, headTosObject } from '../../../utils/server/tosUpload';
import { CLOUD_MEDIA_PREFIX, checkInBytes, mediaFilePath, mediaFileExists, mirrorKeyToTos, clearUnmirrored, listUnmirrored, deleteStoreKey } from '../../../utils/server/mediaStore';
import fs from 'fs';
import { hasStudioWork } from '../../../utils/film/studio/model';
import { mergeStudio, nameVersions } from '../../../utils/film/studio/sync';
import { forgetManifest, keepManifest, readManifest } from '../../../utils/server/filmManifests';

// CLOUD PROJECT STORE — save/list/load whole film projects against the user's own TOS
// bucket. The bytes are (normally) ALREADY up: the media route mirrors every check-in
// to projects/media/<sha256>.<ext> as it happens, so SAVE is mostly writing the
// MANIFEST — projects/<id>/project.json = the full project JSON + the media key set.
// Rules that make restores expiry-proof:
//   • the manifest stores OBJECT KEYS only — never a signed url (those cap at 7 days);
//   • inline data: blobs are checked into the store and the field rewritten to the
//     stable store url (manifests stay small, bytes become content-addressed);
//   • a node whose only display source is a dying remote url gets a RESCUE attempt
//     (fetch while alive → check in → cacheUrl added in the manifest copy);
//   • anything unrecoverable is REPORTED BY NAME in the response — never silent.
// LOAD returns the manifest project untouched: the read-through media route makes
// every cacheUrl resolve on any machine, streaming from TOS on first paint.

export const config = {
  api: { bodyParser: { sizeLimit: '60mb' }, responseLimit: false },
};

// Saves to one project run one at a time: the check that a save is based on the latest copy and the
// write are one step. Next reloads this module while developing; the queue and revisions outlive that.
const saveQueues = globalThis.filmCloudSaveQueues || new Map();
globalThis.filmCloudSaveQueues = saveQueues;
const revisions = globalThis.filmCloudRevisions || new Map();
globalThis.filmCloudRevisions = revisions;
const oneSaveAtATime = (id, work) => {
  const run = (saveQueues.get(id) || Promise.resolve()).then(work, work);
  saveQueues.set(id, run.catch(() => {}));
  return run;
};
// What a tab's save is checked against: the last save from a tab. The film tools save too, and those
// merge rather than conflict. A manifest from before `tabSavedAt` was saved by a tab.
const tabBaseOf = (m) => ('tabSavedAt' in m ? m.tabSavedAt : m.savedAt) ?? null;

const MANIFEST_VERSION = 1;
const PROJECTS_PREFIX = 'projects';
const STORE_URL_RE = /\/api\/film\/media\?key=([a-f0-9]{16,64}\.[a-z0-9]{1,5})/g;

const sanitizeId = (id) => String(id || '').replace(/[^a-zA-Z0-9-_]+/g, '-').slice(0, 80);
const manifestKey = (id) => `${PROJECTS_PREFIX}/${id}/project.json`;

// Every media-store key referenced anywhere in the project — one regex pass over the
// serialized JSON, so NEW fields are covered automatically (no hand-maintained list).
const collectStoreKeys = (json) => {
  const keys = new Set();
  let m;
  STORE_URL_RE.lastIndex = 0;
  while ((m = STORE_URL_RE.exec(json)) !== null) keys.add(m[1]);
  return keys;
};

// Deep-walk that REWRITES rescue-able strings in a cloned project:
//   data: blobs → checked in → store url. Returns the count rewritten.
const rescueDataUrls = async (obj) => {
  let rescued = 0;
  const walk = async (node) => {
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        const v = node[i];
        if (typeof v === 'string' && v.startsWith('data:') && v.length > 2048) {
          const parsed = parseDataUrlSafe(v);
          if (parsed) { const { url } = await checkInBytes(parsed.buffer, parsed.contentType); node[i] = url; rescued += 1; }
        } else if (v && typeof v === 'object') await walk(v);
      }
      return;
    }
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (typeof v === 'string' && v.startsWith('data:') && v.length > 2048) {
        const parsed = parseDataUrlSafe(v);
        if (parsed) { const { url } = await checkInBytes(parsed.buffer, parsed.contentType); node[k] = url; rescued += 1; }
      } else if (v && typeof v === 'object') await walk(v);
    }
  };
  await walk(obj);
  return rescued;
};

const parseDataUrlSafe = (value) => {
  const semi = value.indexOf(';');
  const comma = value.indexOf(',');
  if (semi === -1 || comma === -1 || value.slice(semi + 1, comma) !== 'base64') return null;
  try { return { contentType: value.slice(5, semi), buffer: Buffer.from(value.slice(comma + 1), 'base64') }; } catch { return null; }
};

// A board node with NO store-backed display source and a still-alive remote url gets a
// last-chance rescue: fetch → check in → stamp cacheUrl in the MANIFEST copy. Nodes
// where nothing is recoverable are returned as { label, kind } for the honest report.
const rescueNakedNodes = async (project) => {
  const nodes = project?.canvas?.nodes || [];
  const missing = [];
  for (const n of nodes) {
    const d = n?.data;
    if (!d || !['image', 'video', 'audio'].includes(d.kind)) continue;
    // Store-backed already? Then its key is in the collected set and the ensure step
    // verifies/uploads/reports it — nothing to rescue here.
    const hasStore = /\/api\/film\/media\?key=/.test(String(d.cacheUrl || '')) || /\/api\/film\/media\?key=/.test(String(d.url || ''));
    if (hasStore) continue;
    const remote = typeof d.url === 'string' && /^https?:\/\//.test(d.url) ? d.url : null;
    if (remote) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(new Error('timeout')), 60000);
        try {
          const resp = await fetch(remote, { signal: ctrl.signal });
          if (resp.ok) {
            const buf = Buffer.from(await resp.arrayBuffer());
            const { url } = await checkInBytes(buf, resp.headers.get('content-type') || '');
            d.cacheUrl = url; // manifest copy only — restore gets a working display source
            continue;
          }
        } finally { clearTimeout(timer); }
      } catch { /* fall through to missing */ }
    }
    missing.push({ label: d.label || n.id, kind: d.kind });
  }
  return missing;
};

// A save does not wait for media bytes. A key this machine holds goes to TOS behind the save
// (one upload per key; it stays on the unmirrored ledger until it lands, and the next save
// starts it again if it failed). A key with no local file is looked up in TOS, and reported
// as lost when it is in neither place.
const ensureKeysMirrored = async (keys, cfg) => {
  const uploaded = [];
  const lost = [];
  const list = [...keys];
  const away = list.filter((key) => !mediaFileExists(key));
  list.filter((key) => mediaFileExists(key)).forEach((key) => {
    uploaded.push(key);
    mirrorKeyToTos(key).then((m) => { if (m.mirrored) clearUnmirrored(key); }).catch((e) => console.warn(`[film/cloud] ${key} is not in the cloud yet: ${e.message}`));
  });
  const CONC = 6;
  for (let i = 0; i < away.length; i += CONC) {
    // eslint-disable-next-line no-await-in-loop
    await Promise.all(away.slice(i, i + CONC).map(async (key) => {
      const head = await headTosObject({ ...cfg, objectKey: `${CLOUD_MEDIA_PREFIX}/${key}` }).catch(() => ({ exists: false }));
      if (head.exists) clearUnmirrored(key); else lost.push(key);
    }));
  }
  return { uploaded, lost };
};

// The keys a save checks against TOS. A key is its content's hash, so one the last manifest lists
// as checked stays there: only keys new to the film, keys that manifest could not find, and keys
// this machine failed to mirror are checked. A manifest that does not say what it could not find
// gives no such list, so every key is checked.
export const keysToCheck = (keys, prevManifest, unmirrored = []) => {
  if (!prevManifest || !Array.isArray(prevManifest.media) || !Array.isArray(prevManifest.lost)) return new Set(keys);
  const checked = new Set(prevManifest.media.filter((k) => !prevManifest.lost.includes(k)));
  return new Set([...keys].filter((k) => !checked.has(k) || unmirrored.includes(k)));
};

export default async function cloudHandler(req, res) {
  const cfg = getServerTosConfig();
  if (!hasServerTosConfig(cfg)) return res.status(500).json({ error: 'TOS is not configured (MODELARK_ASSET_* / MODELARK_TOS_BUCKET in .env.local)' });

  try {
    if (req.method === 'POST') {
      const { project, baseSavedAt = null, force = false, writer = 'tab', baseRevision = null } = req.body || {};
      const id = sanitizeId(project?.id);
      if (!project || !id) return res.status(400).json({ error: 'a project with an id is required' });
      return await oneSaveAtATime(id, async () => {

      // NO BLIND OVERWRITES. A save names the cloud version it was based on (baseSavedAt —
      // the savedAt this session last loaded or saved). If the cloud copy has moved on since
      // (another tab, machine or person saved), the save is refused and the client says so;
      // overwriting it anyway is the director's explicit choice (force).
      const mKey = manifestKey(id);
      let prevBuffer = null;
      let prevSavedAt = null;
      let prevManifest = null;
      try {
        const prev = await readManifest(cfg, id);
        prevBuffer = prev.buffer;
        prevManifest = prev.manifest;
        prevSavedAt = prevManifest.savedAt || null;
      } catch { /* first save — nothing there */ }
      const prevTabBase = prevManifest ? tabBaseOf(prevManifest) : null;
      // The film tools change the latest copy, and try again if another save got in first.
      if (writer === 'tools' && prevManifest && prevSavedAt !== baseRevision) return res.status(409).json({ conflict: true, cloudSavedAt: prevSavedAt, error: 'Saved by someone else first.' });
      if (writer === 'tab' && prevManifest && !force && prevTabBase !== null && prevTabBase !== baseSavedAt) {
        return res.status(409).json({ conflict: true, cloudSavedAt: prevTabBase, error: 'The cloud copy changed since this session last saw it (another tab, machine or person saved it).' });
      }

      // An EMPTY canvas must never clobber a real save: a desynced client (the exact
      // failure that produced an empty "Glass Horizon" manifest over a full board) or
      // a fresh scratch saving by accident keeps the existing manifest intact.
      // Studio work, film-tools results and the FilmAgent talk count as work too — a project can live there alone.
      // The film tools' save is a change to the latest copy, checked above, so what it leaves is meant:
      // the first plan of a new film, a talk that was reset.
      const onLatest = writer === 'tools' && !!prevManifest;
      const incomingWork = (project?.canvas?.nodes || []).length || hasStudioWork(project?.studio) || (project?.film?.results || []).length || (project?.session || []).length;
      if (!incomingWork && !onLatest) {
        const existing = await headTosObject({ ...cfg, objectKey: manifestKey(sanitizeId(project?.id)) }).catch(() => ({ exists: false }));
        if (existing.exists) return res.status(409).json({ error: 'Refusing to overwrite a cloud save with an EMPTY board — open the cloud copy instead, or use a new project id.' });
      }

      // Work on a CLONE — rescues rewrite fields in the manifest, never the live board.
      const copy = JSON.parse(JSON.stringify(project));
      // A tab holds its own copy of the film while the tools change it: its save merges with what
      // they did. The session belongs to the tools.
      if (writer === 'tab' && prevManifest?.project) {
        if (prevManifest.project.studio && copy.studio) copy.studio = mergeStudio(prevManifest.project.studio, copy.studio);
        else if (prevManifest.project.studio) copy.studio = prevManifest.project.studio;
        if (prevManifest.project.session) copy.session = prevManifest.project.session;
      }
      if (copy.studio) copy.studio = nameVersions(copy.studio);
      const rescuedInline = await rescueDataUrls(copy);
      const missingNodes = await rescueNakedNodes(copy);
      const keys = collectStoreKeys(JSON.stringify(copy));
      const { uploaded, lost } = await ensureKeysMirrored(keysToCheck(keys, prevManifest, listUnmirrored()), cfg);

      // The previous manifest goes to the project's history, written alongside the new one.
      const history = prevBuffer
        ? putTosObject({ ...cfg, objectKey: `${PROJECTS_PREFIX}/${id}/history/project-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, buffer: prevBuffer, contentType: 'application/json', overwrite: true })
        : null;

      const manifest = {
        version: MANIFEST_VERSION,
        projectId: id,
        name: project.name || project.title || '',
        savedAt: new Date().toISOString(),
        media: [...keys],
        lost,
        project: copy,
      };
      manifest.tabSavedAt = writer === 'tab' ? manifest.savedAt : prevTabBase;
      const buf = Buffer.from(JSON.stringify(manifest));
      await Promise.all([putTosObject({ ...cfg, objectKey: mKey, buffer: buf, contentType: 'application/json', overwrite: true }), history]);
      keepManifest(id, buf);
      revisions.set(id, manifest.savedAt);

      return res.status(200).json({
        ok: true,
        projectId: id,
        savedAt: manifest.savedAt,
        revision: manifest.savedAt,
        mediaCount: keys.size,
        uploadedNow: uploaded.length,
        rescuedInline,
        manifestBytes: buf.length,
        // Honest report: assets whose bytes exist NOWHERE (expired before any check-in).
        missing: [...missingNodes.map((m) => m.label), ...lost],
      });
      });
    }

    if (req.method === 'GET') {
      const action = String(req.query.action || 'list');

      if (action === 'list') {
        // Delimiter listing → just the project FOLDERS (one cheap call; the media
        // mirror under projects/media/ is never swept, so thousands of blobs can't
        // slow this down or page manifests out). Manifests then download in PARALLEL —
        // sequential TOS round-trips made this dialog take 10s+.
        const prefixes = await listTosCommonPrefixes({ ...cfg, prefix: `${PROJECTS_PREFIX}/` });
        const ids = prefixes
          .map((p) => p.slice(`${PROJECTS_PREFIX}/`.length).replace(/\/$/, ''))
          .filter((id) => id && id !== 'media');
        const items = (await Promise.all(ids.map(async (id) => {
          try {
            const { manifest: j } = await readManifest(cfg, id);
            return { projectId: j.projectId, name: j.name, savedAt: j.savedAt, mediaCount: (j.media || []).length };
          } catch { return null; } // folder without a readable manifest — skip
        }))).filter(Boolean);
        items.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
        return res.status(200).json({ items });
      }

      if (action === 'load') {
        const id = sanitizeId(req.query.id);
        if (!id) return res.status(400).json({ error: 'id is required' });
        const { manifest } = await readManifest(cfg, id).catch((e) => {
          throw Object.assign(new Error(e?.statusCode === 404 ? 'No cloud save found for this project' : `manifest fetch failed: ${e.message}`), { statusCode: e?.statusCode === 404 ? 404 : 502 });
        });
        revisions.set(id, manifest.savedAt);
        return res.status(200).json({ project: manifest.project, media: manifest.media || [], savedAt: tabBaseOf(manifest) ?? manifest.savedAt, revision: manifest.savedAt, name: manifest.name });
      }

      // The film as it stands, for a tab following the tools' work. `since` saves the download when
      // nothing moved.
      if (action === 'studio') {
        const id = sanitizeId(req.query.id);
        if (!id) return res.status(400).json({ error: 'id is required' });
        if (req.query.since && revisions.get(id) === req.query.since) return res.status(200).json({ same: true, revision: req.query.since });
        try {
          const { manifest } = await readManifest(cfg, id);
          revisions.set(id, manifest.savedAt);
          // A tab that reads the film through the tools asks only whether it moved.
          if (req.query.only === 'revision') return res.status(200).json({ revision: manifest.savedAt });
          return res.status(200).json({ revision: manifest.savedAt, studio: manifest.project?.studio || null });
        } catch (e) {
          if (e?.statusCode === 404) return res.status(200).json({ revision: null, studio: null });
          throw e;
        }
      }

      return res.status(400).json({ error: `unknown action '${action}'` });
    }

    if (req.method === 'DELETE') {
      // PURGE a project: its folder (manifest + history) always goes; its media goes
      // ONLY where no surviving manifest still references the key — the media mirror
      // is content-addressed and SHARED across projects (a duplicated project reuses
      // every sha), so a blind prefix delete would corrupt the others.
      const id = sanitizeId(req.query.id);
      if (!id) return res.status(400).json({ error: 'id is required' });
      forgetManifest(id);
      revisions.delete(id);
      let targetMedia = [];
      try {
        const { buffer } = await downloadTosObject({ ...cfg, objectKey: manifestKey(id) });
        targetMedia = JSON.parse(buffer.toString('utf8')).media || [];
      } catch { /* no/unreadable manifest — still remove the folder */ }

      // Union of keys referenced by every OTHER project (parallel manifest reads).
      const prefixes = await listTosCommonPrefixes({ ...cfg, prefix: `${PROJECTS_PREFIX}/` });
      const otherIds = prefixes
        .map((p) => p.slice(`${PROJECTS_PREFIX}/`.length).replace(/\/$/, ''))
        .filter((x) => x && x !== 'media' && x !== id);
      const referenced = new Set();
      await Promise.all(otherIds.map(async (oid) => {
        try {
          const { buffer } = await downloadTosObject({ ...cfg, objectKey: manifestKey(oid) });
          (JSON.parse(buffer.toString('utf8')).media || []).forEach((k) => referenced.add(k));
        } catch { /* unreadable manifest: its keys just stay referenced-unknown — we only delete keys we KNOW are orphans, so skipping is the safe direction */ }
      }));
      const orphans = targetMedia.filter((k) => !referenced.has(k));

      const chunked = async (list, fn, width = 8) => {
        for (let i = 0; i < list.length; i += width) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.all(list.slice(i, i + width).map(fn));
        }
      };
      // The project folder: manifest, history/*, anything else under projects/<id>/.
      const folderObjects = await listTosObjects({ ...cfg, prefix: `${PROJECTS_PREFIX}/${id}/`, maxKeys: 10000 });
      await chunked(folderObjects, (o) => deleteTosObject({ ...cfg, objectKey: o.key }).catch(() => {}));
      // Orphaned media: TOS mirror + the local disk cache copy.
      await chunked(orphans, async (k) => {
        await deleteTosObject({ ...cfg, objectKey: `${CLOUD_MEDIA_PREFIX}/${k}` }).catch(() => {});
        deleteStoreKey(k);
      });
      return res.status(200).json({
        ok: true,
        projectId: id,
        removedObjects: folderObjects.length,
        removedMedia: orphans.length,
        keptShared: targetMedia.length - orphans.length, // still used by other projects
      });
    }

    res.setHeader('Allow', ['GET', 'POST', 'DELETE']);
    return res.status(405).json({ error: 'method not allowed' });
  } catch (error) {
    const status = error?.statusCode || 500;
    return res.status(status).json({ error: error.message });
  }
}
