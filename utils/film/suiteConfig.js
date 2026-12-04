// Root settings for the agentic film suite — the single source of truth for how
// every agent behaves: which models they call, their default parameters, runtime
// timings. Their prompts live in the skills folder, one file per tool.

// The image size every picture agent starts from.
const DEFAULT_IMAGE_SIZE = '2K';

export const ROOT_CONFIG = {
  // NO BUILT-IN MODEL IDS. Every slot is configured via .env (MODELARK_MODEL_*, see
  // .env.example) or the request ERRORS with the exact variable to set — endpoint ids
  // are account-scoped, so a silent default would bill/break someone else's account.
  // The keys here define the SLOTS (enumeration for the config route + option lists).
  models: {
    seedream: null,      // Seedream 5.0 Lite image endpoint  (MODELARK_MODEL_SEEDREAM)
    seedreamPro: null,   // Seedream 5.0 Pro                  (MODELARK_MODEL_SEEDREAM_PRO)
    seedream55: null,    // Seedream 5.5                      (MODELARK_MODEL_SEEDREAM_55)
    seedance: null,      // Seedance 2.0 video endpoint       (MODELARK_MODEL_SEEDANCE)
    seedanceFast: null,  // Seedance 2.0 Fast                 (MODELARK_MODEL_SEEDANCE_FAST)
    seedanceMini: null,  // Seedance 2.0 Mini                 (MODELARK_MODEL_SEEDANCE_MINI)
    seedance25: null,    // Seedance 2.5 — 30s takes, 50 refs  (MODELARK_MODEL_SEEDANCE_25)
    seedance25Premium: null, // Seedance 2.5 Premium              (MODELARK_MODEL_SEEDANCE_25_PREMIUM)
    reasoner: null,      // Seed 2.0 Pro reasoner             (MODELARK_MODEL_REASONER)
    reasonerSC: null,    // Seed-SC reasoner                  (MODELARK_MODEL_REASONER_SC)
    reasoner21Turbo: null, // Seed 2.1 Turbo reasoner          (MODELARK_MODEL_REASONER_21_TURBO)
    reasonerEvolving: null, // Seed-Evolving reasoner           (MODELARK_MODEL_REASONER_EVOLVING)
    reasonerDeepseek: null, // DeepSeek V4.1 Flash reasoner     (MODELARK_MODEL_REASONER_DEEPSEEK)
  },
  runtime: {
    defaultImageSize: DEFAULT_IMAGE_SIZE,
    reasoningEffort: 'low',  // Reasoning EFFORT for every planner call — one of
                             // REASONING_EFFORTS, set in Project settings. Sent as
                             // reasoning.effort, only to slots whose `effort` is true.
    // WHICH LLM every planner calls. One switch, because every agent asks for the
    // 'reasoner' slot by name and getModel redirects — 19 call sites, none of which
    // should have to know there is a choice.
    reasonerSlot: 'reasoner21Turbo', // the DEFAULT planner — Seed 2.1 Turbo
  },
  // Per-agent default parameters (the headless equivalent of the UI's defaultSettings).
  defaults: {
    inspiration: { count: 6, size: DEFAULT_IMAGE_SIZE },
    characterVariations: { count: 4, size: DEFAULT_IMAGE_SIZE, direction: '' },
    locationVariations: { count: 4, size: DEFAULT_IMAGE_SIZE, direction: '' },
    // A shot is 10 s at 1080p: long enough to trim, sharp enough to ship. No camera or lens:
    // those are the director's, and one not given is not sent.
    animate: { duration: 10, resolution: '1080p', ratio: 'adaptive', generateAudio: true },
  },
};

// ---- client-config override layer (localStorage; browser only) ----

const STORAGE_KEY = 'film-agent-suite-config';

const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

const deepMerge = (base, override) => {
  if (!isObject(override)) return override === undefined ? base : override;
  const out = { ...base };
  Object.keys(override).forEach((k) => {
    out[k] = isObject(base?.[k]) && isObject(override[k]) ? deepMerge(base[k], override[k]) : override[k];
  });
  return out;
};

export const getClientConfig = () => {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}') || {};
  } catch {
    return {};
  }
};

export const setClientConfig = (partial) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(deepMerge(getClientConfig(), partial)));
  } catch { /* non-fatal */ }
};

export const resetClientConfig = () => {
  if (typeof window !== 'undefined') {
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* noop */ }
  }
};

// ---- deployment overrides (the customer-shipping layer) --------------------------
// Every model/endpoint id above is only a DEFAULT: a deployment remaps any slot with
// an env var (ids like ep-… are ACCOUNT-scoped — a customer's account has different
// ones). Server code reads the env directly; the browser can't see server env, so the
// canvas hydrates the same values once from GET /api/film/config (applyDeployModels).
export const MODEL_ENV_VARS = {
  seedream: 'MODELARK_MODEL_SEEDREAM',
  seedreamPro: 'MODELARK_MODEL_SEEDREAM_PRO',
  seedream55: 'MODELARK_MODEL_SEEDREAM_55',
  seedance: 'MODELARK_MODEL_SEEDANCE',
  seedanceFast: 'MODELARK_MODEL_SEEDANCE_FAST',
  seedanceMini: 'MODELARK_MODEL_SEEDANCE_MINI',
  seedance25: 'MODELARK_MODEL_SEEDANCE_25',
  seedance25Premium: 'MODELARK_MODEL_SEEDANCE_25_PREMIUM',
  reasoner: 'MODELARK_MODEL_REASONER',
  reasonerSC: 'MODELARK_MODEL_REASONER_SC',
  reasoner21Turbo: 'MODELARK_MODEL_REASONER_21_TURBO',
  reasonerEvolving: 'MODELARK_MODEL_REASONER_EVOLVING',
  reasonerDeepseek: 'MODELARK_MODEL_REASONER_DEEPSEEK',
};

let hydratedDeployModels = null; // client-side: set once from /api/film/config

export const applyDeployModels = (models) => {
  hydratedDeployModels = models && typeof models === 'object' ? { ...models } : null;
};

const deployModelLayer = () => {
  if (hydratedDeployModels) return hydratedDeployModels;
  const out = {};
  if (typeof process !== 'undefined' && process.env) {
    Object.entries(MODEL_ENV_VARS).forEach(([key, envVar]) => {
      const v = String(process.env[envVar] || '').trim();
      if (v) out[key] = v;
    });
  }
  return out;
};

// ---- resolver + accessors ----

// THE FILM'S PICKS from Project settings (planner, effort, image, video), kept on the project.
// The browser applies the open project's picks; the tools route runs each call inside the
// picks of the project it was handed (setFilmScope), since a server serves many projects.
let filmModels = {};
let filmScope = () => null;
export const applyFilmModels = ({ image, video, planner, effort } = {}) => { filmModels = { image: image || null, video: video || null, planner: planner || null, effort: effort || null }; };
export const setFilmScope = (fn) => { filmScope = fn; };
const film = () => filmScope() || filmModels;
export const filmModelOf = (kind) => film()[kind] || null;
const filmRuntime = () => {
  const { planner, effort } = film();
  return { runtime: { ...(planner ? { reasonerSlot: planner } : {}), ...(effort ? { reasoningEffort: effort } : {}) } };
};

// Resolve the effective config: ROOT ← deployment (env / hydrated) ← client ← the film ← per-call.
export const resolveConfig = (perCall = {}) => deepMerge(deepMerge(deepMerge(deepMerge(ROOT_CONFIG, { models: deployModelLayer() }), getClientConfig()), filmRuntime()), perCall || {});

// Non-throwing resolver (enumeration/config-route use): id or null.
export const resolveModelId = (key, perCall) => resolveConfig(perCall).models[key] || null;

// The LLM slots a planner can run on. Every agent asks for 'reasoner'; runtime
// .reasonerSlot decides which of these that resolves to.
// `effort`: whether the endpoint takes reasoning.effort — live-probed 2026-09-29. Seed-SC's
// endpoint runs with thinking DISABLED and rejects any effort ("low + disabled").
export const REASONER_OPTIONS = [
  { key: 'reasoner21Turbo', label: 'Seed 2.1 Turbo', effort: true },
  { key: 'reasoner', label: 'Seed 2.0 Pro', effort: true },
  { key: 'reasonerSC', label: 'Seed-SC', effort: false },
  { key: 'reasonerEvolving', label: 'Seed-Evolving', effort: true },
  { key: 'reasonerDeepseek', label: 'DeepSeek V4.1 Flash', effort: true },
];
// The deep-reasoning effort levels offered for planner calls (the API also takes
// none/minimal/xhigh). 'minimal' turns reasoning OFF; only the AI Analysis tab offers it.
// FilmAgent's session runs on this planner, at this effort, when the film has picked none in Project
// settings. The tools' planner calls run at runtime.reasoningEffort.
export const AGENT_PLANNER = 'reasonerDeepseek';
export const AGENT_EFFORT = 'medium';
export const REASONING_EFFORTS = ['low', 'medium', 'high', 'max'];
export const REASONING_EFFORTS_ALL = ['minimal', ...REASONING_EFFORTS];
// The reasoner slot an id belongs to (null for a non-planner model) — server-safe.
export const reasonerOptionOfId = (id) => REASONER_OPTIONS.find((o) => id && resolveModelId(o.key) === id) || null;
const REASONER_KEYS = REASONER_OPTIONS.map((o) => o.key);

// Which LLM slot 'reasoner' currently means. An unknown stored choice resolves to the
// DEFAULT slot (ROOT_CONFIG.runtime.reasonerSlot) — a stale value must not brick agents.
export const reasonerSlotOf = (perCall) => {
  const chosen = resolveConfig(perCall).runtime?.reasonerSlot;
  return REASONER_KEYS.includes(chosen) ? chosen : ROOT_CONFIG.runtime.reasonerSlot;
};

// WHAT AN ENDPOINT ID IS. Account-scoped ids (ep-…) carry no meaning on their face, so
// a log line that prints one cannot tell you which model actually ran — and with the
// planner slot selectable, "which reasoner was this?" is a question the History panel
// has to answer. Reverse-map a resolved id back to the slot that owns it.
// Built lazily: the option lists are declared further down this module, so reading them
// at module scope here is a temporal-dead-zone crash at import.
const slotLabels = () => ({
  ...Object.fromEntries(VIDEO_MODEL_OPTIONS.map((o) => [o.key, o.label])),
  ...Object.fromEntries(IMAGE_MODEL_OPTIONS.map((o) => [o.key, o.label])),
  ...Object.fromEntries(REASONER_OPTIONS.map((o) => [o.key, o.label])),
  seedanceFast: 'Seedance 2.0 Fast',
  seedAudio: 'Seed Audio 1.0',
});

// 'Seed-SC · …292sg' — the slot that owns this id, plus enough of the id to tell two
// endpoints apart. An id no slot claims prints as itself.
export const modelLabelOf = (id) => {
  const raw = String(id || '').trim();
  if (!raw) return '';
  const models = resolveConfig().models || {};
  const slot = Object.keys(models).find((k) => models[k] === raw);
  if (!slot) return raw;
  const label = slotLabels()[slot] || slot;
  return raw.startsWith('ep-') ? `${label} · …${raw.slice(-6)}` : label;
};

// STRICT resolver: configured id or a clear error naming the env var. No fallbacks —
// an unconfigured slot must never silently ride another account's endpoint.
//
// 'reasoner' is the one INDIRECT key: it means "whichever LLM the project is set to
// plan with". Resolving it here keeps every call site writing getModel('reasoner').
export const getModel = (key, perCall) => {
  const slot = key === 'reasoner' ? reasonerSlotOf(perCall) : key;
  const id = resolveModelId(slot, perCall);
  if (!id) {
    throw new Error(`Model '${slot}' is not configured — set ${MODEL_ENV_VARS[slot] || 'its MODELARK_MODEL_* variable'} in .env.local (see .env.example).`);
  }
  return id;
};

// The Seedance (video) endpoints a SHOT card can shoot a take on. `key` indexes
// ROOT_CONFIG.models; the card stores the key in data.videoModel ('seedance' = default).
export const VIDEO_MODEL_OPTIONS = [
  { key: 'seedance25', label: 'Seedance 2.5 · 30s' },
  { key: 'seedance25Premium', label: 'Seedance 2.5 Premium · 30s' },
  { key: 'seedance', label: 'Seedance 2.0' },
  { key: 'seedanceMini', label: 'Seedance 2.0 Mini' },
];

// The Seedream (image) models the Storyboard keyframes can render on. `key` indexes
// ROOT_CONFIG.models; agents store the key in settings/data.imageModel
// ('seedreamPro' = Pro = the suite-wide default; 'seedream' = Lite).
// Pro accepts up to 10 reference images; Lite is capped lower.
export const IMAGE_MODEL_OPTIONS = [
  { key: 'seedreamPro', label: 'Seedream 5.0 Pro' },
  { key: 'seedream55', label: 'Seedream 5.5' },
  { key: 'seedream', label: 'Seedream 5.0 Lite' },
];
// Per-slot IMAGE capability table — same contract as VIDEO_MODEL_TRAITS: behavior
// keys off traits, never off slot-name comparisons.
// keyframeSize: the storyboard-still render size — Pro caps the image AREA at
// 4,194,304 px (2048²), so its largest 16:9 is 2560×1440; Lite allows the full 2K 16:9.
// editArea: the pixel budget of an EDIT, which keeps the source's own aspect ratio.
// maxArea: the largest image the endpoint renders (null = its presets are the limit);
// an explicit 'WxH' over it scales down, a bare tier name becomes the largest square
// unless it is one of the endpoint's own presets.
// thinkingParam: whether the endpoint takes optimize_prompt_options.thinking at all —
// 5.5 refuses the field even set to 'disabled'.
const IMAGE_MODEL_TRAITS = {
  seedream: { refCap: 6, shortLabel: 'Lite', thinkingToggle: false, thinkingParam: true, keyframeSize: '2848x1600', editArea: 2848 * 1600, maxArea: null },
  seedreamPro: { refCap: 10, shortLabel: 'Pro', thinkingToggle: true, thinkingParam: true, keyframeSize: '2560x1440', editArea: 2048 * 2048, maxArea: 2048 * 2048 },
  seedream55: { refCap: 10, shortLabel: '5.5', thinkingToggle: false, thinkingParam: false, keyframeSize: '2736x1536', editArea: 2848 * 1600, maxArea: 3840 * 2160, presets: ['2K'] },
};
// The image slot that owns an endpoint id, or null.
export const imageSlotOfId = (id) => IMAGE_MODEL_OPTIONS.find((o) => id && resolveModelId(o.key) === id)?.key || null;
export const imageTraits = (key) => IMAGE_MODEL_TRAITS[key] || IMAGE_MODEL_TRAITS[imageModelKeyOf(key)] || IMAGE_MODEL_TRAITS.seedream;
export const IMAGE_REF_CAP = Object.fromEntries(Object.entries(IMAGE_MODEL_TRAITS).map(([k, t]) => [k, t.refCap]));
export const imageRefCap = (key) => imageTraits(key).refCap;
export const keyframeImageSize = (key) => imageTraits(key).keyframeSize;
export const editImageArea = (key) => imageTraits(key).editArea;
// 'WxH' with the source's aspect ratio inside a pixel budget: the multiple-of-16 pair
// closest to that ratio between 88% and 100% of the budget (the floor keeps every
// result above Seedream's 2560×1440 minimum). Seedream renders 1:16 … 16:1.
export const sizeForAspect = (width, height, area) => {
  const w = Number(width); const h = Number(height); const a = Number(area);
  if (!(w > 0 && h > 0 && a > 0)) throw new Error(`sizeForAspect needs a source size and a budget (got ${width}×${height}, ${area})`);
  const r = w / h;
  if (r > 16 || r < 1 / 16) throw new Error(`The source is ${w}×${h} — Seedream only renders aspect ratios between 1:16 and 16:1.`);
  const top = Math.floor(Math.sqrt(a * r) / 16) * 16;
  let best = null;
  for (let W = top; W >= Math.max(16, top - 16 * 24); W -= 16) {
    const H = Math.round(W / r / 16) * 16;
    if (H < 16 || W * H > a || W * H < a * 0.88) continue;
    const err = Math.abs(W / H - r) / r;
    if (!best || err < best.err - 1e-4) best = { W, H, err }; // ties keep the larger (earlier) size
  }
  if (!best) throw new Error(`No ${w}×${h}-shaped size fits a ${a}-pixel budget.`);
  return `${best.W}x${best.H}`;
};
// Clamp ANY size for the chosen image model: a model without maxArea passes through;
// otherwise an explicit 'WxH' over the area cap scales down to fit (aspect kept,
// snapped to multiples of 16), and a bare tier name ('2K'/'4K' — the model would pick
// its own, possibly over-cap, dimensions) becomes the largest square under the cap.
// A tier the endpoint accepts as a preset (traits.presets) passes.
export const clampSizeForModel = (modelKey, size) => {
  const MAX = IMAGE_MODEL_TRAITS[modelKey]?.maxArea;
  if (!MAX) return size;
  const s = String(size || '').trim();
  const m = /^(\d+)[xX](\d+)$/.exec(s);
  if (!m) {
    if ((IMAGE_MODEL_TRAITS[modelKey].presets || []).includes(s.toUpperCase())) return s.toUpperCase();
    const side = Math.floor(Math.sqrt(MAX) / 16) * 16;
    return `${side}x${side}`;
  }
  const w = Number(m[1]);
  const h = Number(m[2]);
  if (!w || !h || w * h <= MAX) return s;
  const k = Math.sqrt(MAX / (w * h));
  const snap = (v) => Math.max(64, Math.floor((v * k) / 16) * 16);
  return `${snap(w)}x${snap(h)}`;
};

// PER-SLOT CAPABILITY TABLE — the ONE place a video slot's behavior is declared.
// Everything downstream (keyframe support, duration/resolution caps, prompt
// density) keys off these TRAITS, never off slot-name comparisons — a new slot
// is one entry here, zero call-site edits.
const VIDEO_MODEL_TRAITS = {
  seedance: {
    maxSeconds: 15,
    res: ['480p', '720p', '1080p', '4K'],
    resDefault: '1080p',
    keyframes: false,                 // 2.0 has NO first/last-frame control — refs are references, full stop
    refPrefix: '',                    // 2.0 cites references as "Image 1" — no sigil, no brackets
    overallBlock: false,              // no closing Overall-requirements section
    refCap: 30,                       // reference images per request
  },
  seedanceFast: {
    maxSeconds: 15,
    res: ['480p', '720p', '1080p', '4K'],
    resDefault: '1080p',
    keyframes: false,
    refPrefix: '',
    overallBlock: false,
    refCap: 30,
  },
  seedanceMini: {
    maxSeconds: 15,
    res: ['480p', '720p'],
    resDefault: '720p',
    keyframes: false,
    refPrefix: '',
    overallBlock: false,
    refCap: 30,
  },
  seedance25: {
    maxSeconds: 30,
    res: ['480p', '720p', '1080p'],
    resDefault: '720p',
    keyframes: true,                  // ordered first/last-frame anchors are real here
    refPrefix: '@',                   // 2.5 cites references as "@Image1"
    overallBlock: true,               // closes with the Overall-requirements section
    refCap: 30,
    draftFinals: ['1080p'],           // Draft mode: final resolutions a 480p draft renders to (live-probed: 720p and 4K rejected)
    movAt: ['1080p'],                 // MOV master (HEVC 10-bit 4:4:4) via output_format: 'mov' — verified at 1080p
  },
  // Same model family and prompt grammar as 2.5; Premium additionally renders 4K.
  seedance25Premium: {
    maxSeconds: 30,
    res: ['480p', '720p', '1080p', '4K'],
    resDefault: '720p',
    keyframes: true,
    refPrefix: '@',
    overallBlock: true,
    refCap: 30,
    draftFinals: ['1080p', '4K'],     // live-probed: 1080p and 4K finals render (HEVC Main 10); 480p and 720p rejected
    movAt: ['1080p', '4K'],           // MOV master (HEVC 10-bit 4:4:4) via output_format: 'mov'
  },
};

// DRAFT MODE: a draft renders ONLY at 480p; its final renders on the draft's own model,
// at one of that model's `draftFinals`, within 7 days of the draft's creation.
export const DRAFT_MODE = { resolution: '480p', ttlMs: 7 * 24 * 3600 * 1000 };
export const draftFinalsOf = (key) => videoTraits(key).draftFinals || [];
// A draft renders on the model asked for or not at all: one with no draft mode is refused by name.
export const requireDraftMode = (key) => {
  if ((VIDEO_MODEL_TRAITS[key]?.draftFinals || []).length) return key;
  const drafting = VIDEO_MODEL_OPTIONS.filter((o) => (VIDEO_MODEL_TRAITS[o.key].draftFinals || []).length).map((o) => o.label);
  throw new Error(`${VIDEO_MODEL_OPTIONS.find((o) => o.key === key)?.label || key} has no draft mode, so it cannot render a ${DRAFT_MODE.resolution} draft. Video models that draft: ${drafting.join(', ')}.`);
};
export const videoTraits = (key) => VIDEO_MODEL_TRAITS[key] || VIDEO_MODEL_TRAITS[videoModelKeyOf(key)] || VIDEO_MODEL_TRAITS.seedance;
export const RES_BY_MODEL = Object.fromEntries(Object.entries(VIDEO_MODEL_TRAITS).map(([k, t]) => [k, t.res]));
export const resDefault = (model) => videoTraits(model).resDefault;
export const maxShotSeconds = (model) => videoTraits(model).maxSeconds;
// How THIS model cites an attached image. One speller, so the editor, the roster and
// the prompt verbs can never disagree about notation. Square brackets are gone.
export const imageTagOf = (model, n) => `${videoTraits(model).refPrefix}Image${videoTraits(model).refPrefix ? '' : ' '}${n}`;
// A SHOT card's length is either a NUMBER of seconds or 'auto'. 'auto' sends NO duration
// on the wire at all — the model runs the events as long as they take, which is what the
// Film button births; a number stays clamped to the endpoint's window.
export const AUTO_SECONDS = 'auto';
// The shortest take a video endpoint renders, on every slot.
export const MIN_SHOT_SECONDS = 5;
export const clampShotSeconds = (model, v) => (String(v) === AUTO_SECONDS
  ? AUTO_SECONDS
  : Math.min(maxShotSeconds(model), Math.max(MIN_SHOT_SECONDS, Math.round(Number(v) || 10))));

// The DEFAULT video slot for a card that hasn't picked one: the FIRST CONFIGURED
// slot in preference order (2.5 leads when its env var is set). Env-driven — never
// a hardcoded model id, and an unconfigured slot is skipped, not silently used.
// With nothing configured the seedance slot key is returned so the shoot fails
// loudly with getModel's exact MODELARK_MODEL_SEEDANCE message.
const VIDEO_SLOT_PREFERENCE = ['seedance25', 'seedance25Premium', 'seedance', 'seedanceFast', 'seedanceMini'];
export const defaultVideoModelKey = () => filmModelOf('video') || VIDEO_SLOT_PREFERENCE.find((k) => resolveModelId(k)) || 'seedance';
export const videoModelKeyOf = (picked) => (picked && VIDEO_MODEL_TRAITS[picked] ? picked : defaultVideoModelKey());
// The image twin — one source for the default Seedream slot (no scattered literals).
const IMAGE_SLOT_PREFERENCE = ['seedreamPro', 'seedream'];
export const defaultImageModelKey = () => filmModelOf('image') || IMAGE_SLOT_PREFERENCE.find((k) => resolveModelId(k)) || 'seedreamPro';
export const imageModelKeyOf = (picked) => picked || defaultImageModelKey();
export const clampResolution = (model, res) => {
  const opts = RES_BY_MODEL[model] || RES_BY_MODEL.seedance;
  return opts.includes(res) ? res : resDefault(model);
};

export const getRuntime = (perCall) => resolveConfig(perCall).runtime;

export const getAgentDefaults = (agentId, perCall) => (resolveConfig(perCall).defaults || {})[agentId] || {};
