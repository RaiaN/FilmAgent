import { randomUUID } from 'crypto';
import { CONFIG, getEndpointUrl, ARK_KEY_MISSING } from '../../../utils/config';
import { arkKey } from '../../../utils/server/cloudKeys';
import { getModel, defaultImageModelKey, sizeForAspect, imageSlotOfId, imageTraits } from '../../../utils/film/suiteConfig';
import { imageDims } from '../../../utils/server/imageDims';
import { checkInBytes, storeKeyFromUrl, readStoreBytes } from '../../../utils/server/mediaStore';
import { pictureLink } from '../../../utils/server/presignStore';
import '../../../utils/server/longCalls';

// Single-image generation for the canvas. Clients fire N of these in parallel
// so each finished image can drop onto the board incrementally.
// Optional reference image enables variation / mix-and-match layers.

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '20mb',
    },
  },
};

// fetch with a hard timeout — without it a hung upstream (a slow Seedream call or a
// reference URL that never responds) blocks the request indefinitely (observed: a 26-min
// hang → "fetch failed"). On timeout it aborts and throws, handled as a normal failure.
const fetchWithTimeout = async (url, opts = {}, ms = 120000) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(new Error(`Timed out after ${Math.round(ms / 1000)}s`)), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
};

async function imagine(req, res) {
  const {
    prompt,
    referenceImage,        // single URL/base64, or...
    referenceImages,       // ...array of URLs/base64 (multi-ref blend / mix & match)
    size = '2K',
    keepAspectArea,        // an EDIT: render at [Image 1]'s own aspect ratio within this pixel budget (replaces size)
    model,                 // optional override; defaults to the film's image model
    optimizePrompt,        // Seedream thinking: true = enabled, false = explicitly DISABLED (fast path), undefined = model default. Works for t2i AND i2i per the Pro docs; never sent to a model that takes no thinking field.
  } = req.body || {};
  let seedreamModel = model;
  if (!seedreamModel) {
    try { seedreamModel = getModel(defaultImageModelKey()); } catch (e) { return res.status(500).json({ error: e.message }); } // NO built-in default
  }

  if (!prompt || !String(prompt).trim()) {
    return res.status(400).json({ error: 'prompt is required' });
  }

  let token;

  try { token = await arkKey(); } catch (e) { return res.status(500).json({ error: e.message }); }
  if (!token) {
    return res.status(500).json({ error: ARK_KEY_MISSING });
  }
  if (!CONFIG.API_BASE_URL) return res.status(500).json({ error: 'MODELARK_API_BASE_URL is not configured — set it in .env.local (see .env.example).' });

  const rawRefs = []
    .concat(referenceImages || [])
    .concat(referenceImage ? [referenceImage] : [])
    .filter(Boolean);

  // A picture in the media store goes to Seedream as a signed link to its cloud copy. Another
  // service's link expires and may 403 when Seedream fetches it, so it is downloaded here and inlined.
  const inlineReference = async (ref) => {
    if (typeof ref !== 'string') return null;
    if (storeKeyFromUrl(ref)) return pictureLink(ref);
    if (!/^https?:\/\//i.test(ref)) return ref; // already a data: URL or asset id
    const resp = await fetchWithTimeout(ref, {}, 30000); // a reference download shouldn't take >30s
    if (!resp.ok) {
      throw new Error(
        `Reference image could not be loaded (HTTP ${resp.status}). Generated images expire after ~24h — re-generate the keyframe, then try again.`,
      );
    }
    const contentType = resp.headers.get('content-type') || 'image/jpeg';
    const buffer = Buffer.from(await resp.arrayBuffer());
    return `data:${contentType};base64,${buffer.toString('base64')}`;
  };

  try {
    const refs = await Promise.all(rawRefs.map(inlineReference));

    let outSize = size;
    if (keepAspectArea) {
      const first = String(rawRefs[0] || '');
      const m = /^data:[^;,]+;base64,(.*)$/.exec(String(refs[0] || ''));
      const key = storeKeyFromUrl(first);
      if (!m && !key) return res.status(400).json({ error: 'keepAspectArea needs the source frame as the first reference image' });
      let dims;
      try { dims = imageDims(m ? Buffer.from(m[1], 'base64') : (await readStoreBytes(key)).buffer); } catch (e) { return res.status(400).json({ error: `Could not read the source frame's size: ${e.message}` }); }
      try { outSize = sizeForAspect(dims.width, dims.height, keepAspectArea); } catch (e) { return res.status(400).json({ error: e.message }); }
    }

    const body = {
      model: seedreamModel,
      prompt: String(prompt).trim(),
      size: outSize,
      watermark: false,
      response_format: 'url',
    };
    if (refs.length === 1) {
      body.image = refs[0];
    } else if (refs.length > 1) {
      body.image = refs; // Seedream multi-image blend
    }
    // Seedream 5.0 Pro THINKING switch (per the Pro doc: works for BOTH text-to-image
    // and image-to-image): optimize_prompt: true arms the options block, thinking
    // 'enabled' | 'disabled' flips the chain-of-thought step. true → enabled (quality),
    // false → explicitly disabled (the FAST path — edits/variations), undefined → the
    // model's default (we send nothing).
    // Seedream 5.5 takes no thinking field at all, so neither value is sent to it.
    const slot = imageSlotOfId(seedreamModel);
    const takesThinking = !slot || imageTraits(slot).thinkingParam;
    if (takesThinking && optimizePrompt === true) {
      body.optimize_prompt = true;
      body.optimize_prompt_options = { thinking: 'enabled' };
    } else if (takesThinking && optimizePrompt === false) {
      body.optimize_prompt = true;
      body.optimize_prompt_options = { thinking: 'disabled' };
    }

    const response = await fetch(getEndpointUrl('image'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) {
      const seedreamMessage = data?.error?.message || data?.message || data?.error || `Image generation failed: ${response.status}`;
      // Surface the real reason in the dev server terminal so 400s are diagnosable.
      console.error(
        `[film/imagine] Seedream ${response.status} — refs=${refs.length} size=${outSize} :: ${typeof seedreamMessage === 'string' ? seedreamMessage : JSON.stringify(seedreamMessage)}`,
        JSON.stringify(data).slice(0, 600),
      );
      return res.status(response.status).json({
        error: typeof seedreamMessage === 'string' ? seedreamMessage : JSON.stringify(seedreamMessage),
        details: data,
      });
    }
    const url = data?.data?.[0]?.url;
    if (!url) {
      return res.status(502).json({ error: 'No image URL in response' });
    }
    // SOURCE-SIDE durability: check the image into the two-tier store (local disk +
    // TOS mirror) before responding — bytes are safe even if the tab dies right now.
    // Best-effort; the generation itself never fails on a store hiccup.
    let cacheUrl = null;
    try {
      const imgResp = await fetch(url);
      if (imgResp.ok) {
        const buf = Buffer.from(await imgResp.arrayBuffer());
        cacheUrl = (await checkInBytes(buf, imgResp.headers.get('content-type') || 'image/jpeg')).url;
      }
    } catch (e) { console.warn('[film/imagine] source check-in failed:', e.message); }
    return res.status(200).json({ url, cacheUrl, prompt: body.prompt, size: outSize, model: seedreamModel });
  } catch (error) {
    // A THROW here is NOT a Seedream rejection (those are handled above with the
    // real status/message) — it's an exception around the call: reference inlining
    // 403'd on an aged TOS URL, an upstream connection flake (fetch failed /
    // ECONNRESET), or a non-JSON gateway body. Surface the REAL message AS `error`
    // (not a generic "crashed" label) so the error the director sees says what happened.
    // Also log it so dev terminals can diagnose.
    console.error('[film/imagine] crashed —', error?.message, '::', (error?.stack || '').split('\n').slice(1, 3).join(' '));
    return res.status(500).json({ error: error?.message || 'Image generation crashed' });
  }
}

// MANY AT ONCE. A browser keeps about six connections to this server, so a page that wants a dozen
// pictures asks with `later: true`: each POST answers at once with a job, the picture is made here,
// and one GET ?jobs=a,b waits for whichever is ready first.
const jobs = globalThis.filmImageJobs || (globalThis.filmImageJobs = new Map());
const WAIT_MS = 2500;
const LOOK_MS = 150;
const KEPT_MS = 15 * 60 * 1000;

const start = (body) => {
  const id = randomUUID();
  const job = { answer: null };
  jobs.set(id, job);
  const res = { code: 200, status(code) { this.code = code; return this; }, json(answer) { job.answer = { status: this.code, answer }; setTimeout(() => jobs.delete(id), KEPT_MS).unref?.(); } };
  imagine({ body }, res);
  return id;
};
const ready = async (ids) => {
  const until = Date.now() + WAIT_MS;
  for (;;) {
    const done = ids.filter((id) => !jobs.has(id) || jobs.get(id).answer);
    if (done.length || Date.now() > until) return Object.fromEntries(done.map((id) => [id, jobs.get(id)?.answer || { status: 410, answer: { error: 'The server restarted while this picture was being made.' } }]));
    await new Promise((r) => setTimeout(r, LOOK_MS)); // eslint-disable-line no-await-in-loop
  }
};

export default async function imagineHandler(req, res) {
  if (req.method === 'GET') return res.status(200).json({ done: await ready(String(req.query.jobs || '').split(',').filter(Boolean)) });
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }
  if (req.body?.later) return res.status(202).json({ job: start(req.body) });
  return imagine(req, res);
}
