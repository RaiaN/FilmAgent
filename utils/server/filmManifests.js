import { downloadTosObject } from './tosUpload';

// The last manifest of each film this server read or wrote. Every save goes through this server
// (pages/api/film/cloud.js), so what it last wrote is what TOS holds: reads use it, not a download.
// Next reloads modules while developing; the map outlives that.
const manifests = globalThis.filmCloudManifests || new Map();
globalThis.filmCloudManifests = manifests;

export const manifestKey = (id) => `projects/${id}/project.json`;

export const keepManifest = (id, buffer) => { manifests.set(id, buffer); };
export const forgetManifest = (id) => { manifests.delete(id); };

// A film's manifest: the one kept here, else TOS. Throws TOS's error (404 when there is none).
export const readManifest = async (cfg, id) => {
  const held = manifests.get(id);
  if (held) return { buffer: held, manifest: JSON.parse(held.toString('utf8')) };
  const { buffer } = await downloadTosObject({ ...cfg, objectKey: manifestKey(id) });
  manifests.set(id, buffer);
  return { buffer, manifest: JSON.parse(buffer.toString('utf8')) };
};
