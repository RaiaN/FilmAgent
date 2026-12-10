import { promptStep } from './skills';

// ---- bible roles (the Short Film's cast & world) ---------------------------------
// The bible IS the board: a tagged image node carries data.bibleRole. These are the
// roles the user tags assets into (or Cast & World auto-tags), and that every shot
// pulls its references from. character + location are the load-bearing pair (Cast &
// World produces them, the pipeline gates on them); prop is an optional tag.
export const BIBLE_ROLES = ['character', 'location', 'prop', 'frame'];

export const BIBLE_ROLE_META = {
  character: { label: 'Character', kind: 'image', hint: 'a character — person, animal or creature (face = locked identity)' },
  location: { label: 'Location', kind: 'image', hint: 'the set / environment the scene lives in' },
  prop: { label: 'Prop', kind: 'image', hint: 'a supporting object that recurs in the film' },
  frame: { label: 'Frame', kind: 'image', hint: 'a still frame — e.g. a key frame the Deconstruct agent pulls from a take; reuse it as a visual reference' },
};

// ---- the camera library (the Shot agent's vocabulary) — 19 DISTINCT setups --------
// Every entry does a DIFFERENT job on screen. Framing / Angle / Composition entries are
// STILL-legible (no move — the video model or the action text decides movement unless a
// Movement entry is picked); Movement entries are VIDEO-only and never offered on still
// surfaces. `cinematography` is a minimal lens/DOF line — the LOOK (light, grade, grain)
// belongs to the style sentence, never baked in here. What each setup is FOR is prompt
// text: the storyboard skill's `camera-library` step, one line per id.
export const SHOT_TEMPLATES = [
  { id: 'wide-establisher', name: 'Wide Establisher', category: 'Framing', framing: 'wide shot', angle: '', move: '', cinematography: '24mm, deep focus' },
  { id: 'full-shot', name: 'Full Shot', category: 'Framing', framing: 'full shot, head to toe', angle: '', move: '', cinematography: '35mm, deep focus' },
  { id: 'medium-shot', name: 'Medium Shot', category: 'Framing', framing: 'medium shot, waist up', angle: '', move: '', cinematography: '40mm, moderate DOF' },
  { id: 'close-up', name: 'Close-Up', category: 'Framing', framing: 'close-up on the face', angle: '', move: '', cinematography: '85mm, shallow DOF' },
  { id: 'extreme-close-up', name: 'Extreme Close-Up / Insert', category: 'Framing', framing: 'extreme close-up', angle: '', move: '', cinematography: '100mm macro, razor-shallow DOF' },
  { id: 'two-shot', name: 'Two-Shot', category: 'Framing', framing: 'two-shot, both subjects in frame', angle: '', move: '', cinematography: '40mm, moderate DOF' },
  { id: 'low-angle', name: 'Low Angle', category: 'Angle', framing: '', angle: 'low angle, looking up', move: '', cinematography: '28mm' },
  { id: 'high-angle', name: 'High Angle', category: 'Angle', framing: '', angle: 'high angle, looking down', move: '', cinematography: '35mm' },
  { id: 'top-down', name: 'Top-Down / Overhead', category: 'Angle', framing: '', angle: 'top-down overhead', move: '', cinematography: '24mm, deep focus' },
  { id: 'dutch-tilt', name: 'Dutch Tilt', category: 'Angle', framing: '', angle: 'canted dutch angle', move: '', cinematography: '32mm' },
  { id: 'over-the-shoulder', name: 'Over-the-Shoulder', category: 'Composition', framing: 'over-the-shoulder shot', angle: '', move: '', cinematography: '85mm, shallow DOF on the far face' },
  { id: 'pov-subjective', name: 'POV / Subjective', category: 'Composition', framing: 'first-person POV shot', angle: '', move: '', cinematography: '28mm, moderate DOF' },
  { id: 'static-lockoff', name: 'Static Lock-Off', category: 'Movement', framing: '', angle: '', move: 'static lock-off', cinematography: 'locked static camera' },
  { id: 'push-in', name: 'Push-In', category: 'Movement', framing: '', angle: '', move: 'push-in toward the subject', cinematography: 'push-in' },
  { id: 'pull-back', name: 'Pull-Back', category: 'Movement', framing: '', angle: '', move: 'pull-back away from the subject', cinematography: 'pull-back' },
  { id: 'tracking-follow', name: 'Tracking Follow', category: 'Movement', framing: '', angle: '', move: 'tracking follow with the subject', cinematography: 'tracking follow' },
  { id: 'orbit', name: 'Orbit / Arc', category: 'Movement', framing: '', angle: '', move: 'orbit around the subject', cinematography: 'orbital arc' },
  { id: 'crane', name: 'Crane', category: 'Movement', framing: '', angle: '', move: 'crane rise (or descend)', cinematography: 'crane move' },
  { id: 'whip-pan', name: 'Whip Pan', category: 'Movement', framing: '', angle: '', move: 'whip pan', cinematography: 'whip pan' },
];

export const SHOT_TEMPLATE_CATEGORIES = ['Framing', 'Angle', 'Composition', 'Movement'];
export const SHOT_TEMPLATE_BY_ID = SHOT_TEMPLATES.reduce((m, t) => { m[t.id] = t; return m; }, {});
// Grouped for the SHOT card's CINEMATOGRAPHY dropdown (Select.OptGroup per category).
export const SHOT_TEMPLATES_BY_CATEGORY = SHOT_TEMPLATE_CATEGORIES.map((category) => ({ category, templates: SHOT_TEMPLATES.filter((t) => t.category === category) }));
// The catalog the Shot agent reads to choose: `id — name (category): what it does`, one per line.
export const shotTemplateCatalog = () => promptStep('canvas-storyboard', 'camera-library');
// The cinematography line for a chosen template id — empty when the id is unknown
// (the LOOK line simply doesn't ride; no fallback taste is ever injected).
export const shotTemplateCinematography = (id) => (SHOT_TEMPLATE_BY_ID[id] && SHOT_TEMPLATE_BY_ID[id].cinematography) || '';

// Resolve a SHOT card's references into the ordered [{url, assetId, desc}] list that
// becomes [Image1..N]: the bible cast/location plates + per-shot attached assets.
export const shotReferences = (data = {}, bibleEntries = []) => {
  const refs = [];
  // assetId (the portrait-library asset:// id) rides alongside each ref so the shoot
  // can send a registered person/place plate as image_asset_id (trusted) rather than a
  // screened raw url.
  (data.refIds || []).forEach((id) => {
    const e = (bibleEntries || []).find((b) => b.id === id);
    if (e && e.url) refs.push({ url: e.url, assetId: e.assetId || null, nodeId: e.nodeId || null, name: e.name || '', role: e.role || '', desc: [e.name, e.role].filter(Boolean).join(' — ') });
  });
  (data.assetRefs || []).forEach((a) => { if (a && a.url) refs.push({ url: a.url, assetId: a.assetId || null, nodeId: a.nodeId || null, name: a.label || '', role: a.role || '', desc: a.label || 'asset' }); });
  return refs; // all of them — over the model's limit is the shoot's error, never a cut
};


// Someone's own words inside a step: they go in after the step is filled, so nothing in them is
// read as a placeholder or respaced. Words that are empty leave their slot empty.
const stepWith = async (file, step, vars, words) => {
  const keys = Object.keys(words).filter((k) => String(words[k]));
  const mark = (k) => `@@${k.toUpperCase()}@@`;
  const text = await promptStep(file, step, { ...vars, ...Object.fromEntries(Object.keys(words).map((k) => [k, keys.includes(k) ? mark(k) : ''])) });
  return keys.reduce((t, k) => t.split(mark(k)).join(String(words[k])), text);
};

// The KEYFRAME prompt (one still per shot). The reference-aware shot division writes the
// figure-addressed BODY (subject via [Image N] + what to keep from each, secondary subjects,
// environment, lighting/mood); here it is WRAPPED with the camera line (the shot template's
// framing · angle · lens, and the style) and the finish line. Only what the caller gave rides:
// no template means no framing, angle, lens or depth of field, and no style means no look.
// The shot's reference plates attach in [Image 1..N] order, so "[Image N]" in the body maps to
// the Nth attached image.
export const composeKeyframePrompt = async ({ body = '', shotTemplate = '', style = '', expression = '', ethnicity = '' } = {}) => {
  const t = SHOT_TEMPLATE_BY_ID[shotTemplate] || {};
  const [lens, dof] = String(t.cinematography || '').split(',').map((x) => x.trim());
  const sty = String(style || '').trim();
  const exp = String(expression || '').trim();
  const eth = String(ethnicity || '').trim();
  const camera = [
    t.framing,
    t.angle,
    lens ? await promptStep('canvas-storyboard', 'keyframe-lens', { lens }) : '',
    sty ? await stepWith('canvas-storyboard', 'keyframe-style', {}, { style: sty }) : '',
  ].filter(Boolean).join(', ');
  const overrides = [
    exp ? await stepWith('canvas-storyboard', 'keyframe-expression', {}, { expression: exp }) : '',
    eth ? await stepWith('canvas-storyboard', 'keyframe-ethnicity', {}, { ethnicity: eth }) : '',
  ].filter(Boolean).join(' ');
  return [
    camera ? await stepWith('canvas-storyboard', 'keyframe-camera', {}, { camera }) : '',
    [String(body || '').trim(), overrides].filter(Boolean).join(' '),
    [dof, await promptStep('canvas-storyboard', 'keyframe-finish')].filter(Boolean).join(', '),
  ].filter(Boolean).join('\n');
};

// The SINGLE-IMAGE storyboard SHEET: ONE image of the whole board — a grid of numbered panels,
// one per shot, in a cohesive look. Composed from the division `shots` (their beats and whole
// [Image N]-addressed bodies); the reference pool attaches in [Image 1..N] order so a body's
// [Image N] maps to the Nth attached image and the cast stays consistent across panels. The
// title rides only when the film has one.
export const composeStoryboardSheetPrompt = async ({ shots = [], style = '', title = '' } = {}) => {
  const n = Math.max(1, shots.length);
  const cols = Math.min(n, 4);
  const rows = Math.max(1, Math.ceil(n / cols));
  const panels = (await Promise.all(shots.map((s, i) => stepWith('canvas-storyboard', 'sheet-panel', { n: String(i + 1) }, { beat: String(s.beat || '').trim() ? ` — ${String(s.beat).trim()}` : '', body: String(s.body || '').replace(/\s+/g, ' ').trim() })))).join(' ');
  const sty = String(style || '').trim();
  const name = String(title || '').trim();
  return stepWith('canvas-storyboard', 'sheet-image', { rows: String(rows), cols: String(cols), count: String(n) }, {
    title: name ? await stepWith('canvas-storyboard', 'sheet-title', {}, { title: name }) : '',
    panels,
    style: sty ? `${await stepWith('canvas-storyboard', 'keyframe-style', {}, { style: sty })},` : '',
  });
};

// ---- the Short Film recipe ---------------------------------------------------------
// A film GROWS chunk by chunk: generate 10–15s → validate → correct by aspects →
// continue (not planned-and-batched upfront). Character consistency
// is the king (bible anchors + last-frame chaining on every step); storytelling is
// the queen (beats proposed from the story so far, the user picks). The timeline is
// just placement + zoom-out — the FilmingInspector drives.
export const SHORT_FILM_RECIPE = {
  id: 'shortFilm',
  label: 'Short Film',
  emoji: '🎞️',
  description: 'Film it chunk by chunk: I generate 10–15s, you approve or correct the shot\'s camera and action, then we continue the story together — your cast stays consistent throughout.',
  chunkSeconds: [10, 12, 15],
  defaultChunkSeconds: 12,
};

export const RECIPES = { shortFilm: SHORT_FILM_RECIPE };
