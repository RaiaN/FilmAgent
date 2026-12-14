import fs from 'fs';
import sharp from 'sharp';
import { getServerTosConfig, headTosObject, presignTosObject } from './tosUpload';
import { CLOUD_MEDIA_PREFIX, checkInBytes, mediaFileExists, mediaFilePath, mirrorKeyToTos, readStoreBytes, storeKeyFromUrl } from './mediaStore';

// A media-store url (/api/film/media?key=…) points at this server, so no model backend
// can fetch it. The same bytes live content-addressed in TOS at projects/media/<key>;
// presign that object and hand the model a link it can read. Mirrors first when the
// object exists on disk but never reached TOS. Returns null when it cannot be presigned.
export const presignStoreKey = async (storeKey, { expires } = {}) => {
  const tosConfig = getServerTosConfig();
  if (!storeKey || !tosConfig.accessKey || !tosConfig.secretKey || !tosConfig.tosBucket) return null;
  const objectKey = `${CLOUD_MEDIA_PREFIX}/${storeKey}`;
  const head = await headTosObject({ ...tosConfig, objectKey }).catch(() => ({ exists: false }));
  // A link to an object that is not there is a 404 at the model: a mirror that fails is the answer.
  if (!head.exists && mediaFileExists(storeKey)) {
    const m = await mirrorKeyToTos(storeKey, fs.readFileSync(mediaFilePath(storeKey))).catch((e) => { throw new Error(`${storeKey} could not be put in the cloud: ${e.message}`); });
    if (!m.mirrored) throw new Error(`${storeKey} could not be put in the cloud: ${m.reason}`);
  }
  if (!head.exists && !mediaFileExists(storeKey)) return null;
  try {
    return presignTosObject({ ...tosConfig, objectKey, ...(expires ? { expires } : {}) });
  } catch {
    return null;
  }
};

// Any url → one a model backend can fetch: store urls are presigned, everything else
// passes through unchanged.
export const presignStoreUrl = async (url, opts) => {
  const storeKey = storeKeyFromUrl(url);
  if (!storeKey) return url;
  return presignStoreKey(storeKey, opts);
};

// A store picture as a link a model backend reads. Ark takes a picture of at most 10 MiB, so a bigger
// one goes as its JPEG copy, made once and kept in the store; `maxEdge` also caps that copy's size
// for a backend that only looks at it.
const READABLE_BYTES = 9 * 1024 * 1024;
const readableKeys = globalThis.modelarkReadableKeys || (globalThis.modelarkReadableKeys = new Map());
export const pictureLink = async (url, { maxEdge = 0, expires = 3600 } = {}) => {
  const storeKey = storeKeyFromUrl(url);
  if (!storeKey) return url;
  const memo = `${storeKey}@${maxEdge}`;
  let key = readableKeys.get(memo);
  if (!key) {
    const { buffer } = await readStoreBytes(storeKey);
    const { width = 0, height = 0 } = await sharp(buffer).metadata();
    const tooBig = buffer.length > READABLE_BYTES || (maxEdge && Math.max(width, height) > maxEdge);
    key = tooBig
      ? (await checkInBytes(await sharp(buffer).rotate().resize(maxEdge || null, maxEdge || null, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer(), 'image/jpeg')).key
      : storeKey;
    readableKeys.set(memo, key);
  }
  const link = await presignStoreKey(key, { expires });
  if (!link) throw new Error('A picture could not be presigned for the model — check TOS credentials in .env.local.');
  return link;
};
