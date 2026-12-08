import path from 'path';
import { execFileSync } from 'child_process';
import { callAssetApi } from './assetApi';

// The BytePlus key set that signs TOS and Assets API calls, and the ModelArk API key.
//
// MODELARK_TSP_ACCOUNT_ID set → temporary keys (access key + secret key + session token)
// requested through `bytedcli tsp` under the developer's ByteCloud login; nothing is
// written to disk. Unset → the static pair MODELARK_ASSET_ACCESS_KEY /
// MODELARK_ASSET_SECRET_KEY (deployments, where there is no ByteCloud login).
//
// With temporary keys the ModelArk API key is minted from them (GetApiKey), for the
// endpoints the MODELARK_MODEL_* variables name; MODELARK_API_KEY is not read.
//
// Temporary keys are kept in memory and replaced when less than an hour of their life
// is left. The request runs synchronously (about 2 s, a few times a day) so callers
// stay synchronous.

const REFRESH_BEFORE_EXPIRY_MS = 60 * 60 * 1000;

// One key set for the whole server process, whichever route bundle asks first.
const cache = (globalThis.__modelarkCloudKeys ||= { keys: null, apiKey: null });

const requestTspKeys = (accountId) => {
  const site = String(process.env.MODELARK_TSP_SITE || '').trim();
  if (!site) throw new Error('MODELARK_TSP_SITE is not configured — set it in .env.local next to MODELARK_TSP_ACCOUNT_ID (see .env.example).');
  const args = ['--site', site, '--json', '--nomask', 'tsp', 'sts', 'user-token', 'get', '--account-id', accountId];
  const user = String(process.env.MODELARK_TSP_USER || '').trim();
  if (user) args.push('--user-name', user);

  let stdout;
  try {
    // A global npm install puts bytedcli next to node, which a server started from an app may not have on PATH.
    const env = { ...process.env, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH || ''}` };
    stdout = execFileSync('bytedcli', args, { encoding: 'utf8', env, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('bytedcli is not installed — temporary BytePlus keys need it (see DEPLOYMENT.md).');
    stdout = String(e.stdout || '');
    if (!stdout.trim()) throw new Error(`bytedcli could not be run: ${e.message}`);
  }

  // The last line is the result; earlier lines are progress events.
  let result;
  try { result = JSON.parse(stdout.trim().split('\n').pop()); } catch { throw new Error('bytedcli returned no readable result for the temporary keys request.'); }
  if (result.status !== 'success') {
    const hint = result.error?.hint ? ` ${result.error.hint}` : '';
    throw new Error(`Temporary BytePlus keys were refused: ${result.error?.message || 'no reason given'}.${hint} If the ByteCloud login has lapsed, run: bytedcli --site ${site} auth login`);
  }
  const r = result.data?.Result || {};
  if (!r.AccessKey || !r.SecretKey || !r.SessionToken || !r.ExpiredTimestamp) throw new Error('The temporary keys response is missing a key, the session token or the expiry time.');
  return { accessKey: r.AccessKey, secretKey: r.SecretKey, sessionToken: r.SessionToken, expiresAt: r.ExpiredTimestamp * 1000 };
};

// → { accessKey, secretKey, sessionToken? }. Static keys that are not set come back undefined.
export const getCloudKeys = () => {
  const accountId = String(process.env.MODELARK_TSP_ACCOUNT_ID || '').trim();
  if (!accountId) return { accessKey: process.env.MODELARK_ASSET_ACCESS_KEY, secretKey: process.env.MODELARK_ASSET_SECRET_KEY };
  if (!cache.keys || cache.keys.expiresAt - Date.now() < REFRESH_BEFORE_EXPIRY_MS) cache.keys = requestTspKeys(accountId);
  const { accessKey, secretKey, sessionToken } = cache.keys;
  return { accessKey, secretKey, sessionToken };
};

// The session token that belongs to an access key (undefined for a static key). The two
// signers call this, so the code between a route and a signer passes the key pair only.
export const sessionTokenFor = (accessKey) => (cache.keys && cache.keys.accessKey === accessKey ? cache.keys.sessionToken : undefined);

const tspMode = () => !!String(process.env.MODELARK_TSP_ACCOUNT_ID || '').trim();

// A minted key lives a week, so an agent process started with it can run for days, and
// is replaced after half a day, so every request and every new process gets a fresh one.
const API_KEY_SECONDS = 7 * 24 * 60 * 60;
const API_KEY_REPLACE_AFTER_MS = 12 * 60 * 60 * 1000;
const configuredEndpoints = () => [...new Set(Object.entries(process.env)
  .filter(([name, value]) => name.startsWith('MODELARK_MODEL_') && String(value).trim().startsWith('ep-'))
  .map(([, value]) => String(value).trim()))].sort();

// THE ARK KEY for model calls: minted in memory from the temporary keys, or the static
// MODELARK_API_KEY. It comes from the server and nowhere else — a key a request carries
// is never used, so a key the browser has stored cannot override it.
export const arkKey = async () => {
  if (!tspMode()) return process.env.MODELARK_API_KEY || '';
  const endpoints = configuredEndpoints();
  if (!endpoints.length) throw new Error('No MODELARK_MODEL_* variable holds an endpoint id (ep-…) — a minted ModelArk API key covers endpoints only.');
  const covers = endpoints.join(',');
  if (!cache.apiKey || cache.apiKey.covers !== covers || Date.now() - cache.apiKey.mintedAt > API_KEY_REPLACE_AFTER_MS) {
    cache.apiKey = (cache.apiKey?.covers === covers && cache.apiKey.minting) || { covers, mintedAt: Date.now(), minting: null };
    cache.apiKey.minting = cache.apiKey.minting || callAssetApi({ action: 'GetApiKey', payload: { DurationSeconds: API_KEY_SECONDS, ResourceType: 'endpoint', ResourceIds: endpoints }, ...getCloudKeys() })
      .then((out) => {
        if (!out?.Result?.ApiKey) throw new Error('GetApiKey returned no key.');
        return out.Result.ApiKey;
      })
      .catch((e) => { cache.apiKey = null; throw new Error(`The ModelArk API key could not be minted: ${e.message}`); });
  }
  return cache.apiKey.minting;
};

// A minted key works for endpoint ids only: name the fix before the model call answers 401.
export const assertArkKeyCovers = (modelId) => {
  if (tspMode() && modelId && !String(modelId).startsWith('ep-')) {
    throw new Error(`"${modelId}" is a model name, and the minted ModelArk API key covers endpoints only — create an endpoint for it in the Ark console and set its ep-… id in .env.local.`);
  }
};
