import { ASSET_PROJECT_NAME, callAssetApi, getAssetApiConfig, sleep } from '../../server/assetApi';
import { getDefaultAssetGroupId } from '../../assetGroupId';
import { getStableAssetGroupId, persistAssetGroupId } from '../../server/assetGroup';

// Register a URL into the ModelArk Assets library → returns an assetId, usable as
// an asset:// reference (the trusted source for Seedance / Animate).
//
// IMPORTANT: the Assets backend DOWNLOADS the URL to ingest it, so the URL must be
// publicly fetchable. On a private TOS bucket the unsigned objectUrl 403s — pass a
// PRESIGNED GET URL (staged.signedUrl) instead. Once ingested, the asset:// id is
// permanent (the Assets store keeps its own copy), so the short-lived presigned
// URL only needs to last through ingestion.
//
// Shared by /api/film/upload (local uploads) and /api/film/preserve (check-in).

// Poll GetAsset until the asset finishes ingesting, so a freshly-registered
// asset:// is actually resolvable by Seedance. The first checks come quickly and the
// gap grows to the configured interval; the wait in all is the configured attempts at
// that interval. Returns the last status seen
// ('Active' | 'Failed' | anything else = still ingesting or unknown).
const FIRST_POLL_MS = 500;
const POLL_GROWTH = 1.5;
async function waitForAssetActive({ accessKey, secretKey, assetId, projectName }) {
  let cfg;
  try { cfg = getAssetApiConfig(); } catch { return null; }
  const attempts = Math.min(cfg.pollMaxAttempts || 10, 15);
  const interval = cfg.pollIntervalMs || 2000;
  const budget = attempts * interval;
  let gap = Math.min(FIRST_POLL_MS, interval);
  for (let waited = 0; waited < budget;) {
    let resp;
    try {
      resp = await callAssetApi({ // eslint-disable-line no-await-in-loop
        action: 'GetAsset',
        payload: { Id: assetId, ProjectName: projectName || ASSET_PROJECT_NAME },
        accessKey,
        secretKey,
      });
    } catch {
      return null;
    }
    const status = resp?.Result?.Status;
    if (status === 'Active' || status === 'Failed') return status;
    const pause = Math.min(gap, budget - waited);
    await sleep(pause); // eslint-disable-line no-await-in-loop
    waited += pause;
    gap = Math.min(interval, gap * POLL_GROWTH);
  }
  return null;
}

export async function registerAsset({ accessKey, secretKey, url, name, assetType = 'Image', waitForActive = false }) {
  const projectName = ASSET_PROJECT_NAME;
  // STABLE group: env override, else the persisted machine-wide id. Only the very
  // first registration ever generates a name (and persists the group it creates) —
  // previously this generated per CALL, minting one throwaway group per asset.
  const groupId = getStableAssetGroupId() || getDefaultAssetGroupId(process.env.MODELARK_ASSET_GROUP_ID);
  const payload = {
    GroupId: groupId,
    URL: url,
    AssetType: assetType,
    ProjectName: projectName,
    Moderation: { Strategy: 'Skip' },
    ...(name ? { Name: String(name).slice(0, 120) } : {}),
  };

  const create = async (gid) => callAssetApi({
    action: 'CreateAsset',
    payload: { ...payload, GroupId: gid },
    accessKey,
    secretKey,
  });

  let response;
  let usedGroupId = groupId;
  try {
    response = await create(groupId);
  } catch (err) {
    const msg = String(err?.message || '');
    if (/asset_group/i.test(msg) && /not found/i.test(msg)) {
      const group = await callAssetApi({
        action: 'CreateAssetGroup',
        payload: { Name: groupId, Description: '', GroupType: 'AIGC', ProjectName: projectName },
        accessKey,
        secretKey,
      });
      usedGroupId = group?.Result?.Id || groupId;
      response = await create(usedGroupId);
    } else {
      throw err;
    }
  }

  const assetId = response?.Result?.Id || null;
  if (assetId) persistAssetGroupId(usedGroupId); // the group that WORKED is the stable one
  // A Failed asset's id resolves to nothing, so it is an error, never a return value.
  if (assetId && waitForActive) {
    const status = await waitForAssetActive({ accessKey, secretKey, assetId, projectName });
    if (status === 'Failed') throw new Error(`Asset ${assetId} failed ingestion — the Assets API rejected the file.`);
  }
  return assetId;
}
