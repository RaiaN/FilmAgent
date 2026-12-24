// THE TEASER REEL: 10 to 16 fast beats in 3 or 4 colour phases, 15 to 30 seconds, cut from the
// film's script and changed by operations, the director's and the agent's alike. Pure functions; the
// hook owns the state, editor.js the planner calls, timeline.js what plays when.
//
// @typedef {{ id, order, label, paletteHex: string[], lightingQuality, audioMood }} ColorPhase
// @typedef {{ id, kind: 'person'|'thing', name, castingEnergy, wardrobeTexture, keyVisualCue, imageUrl? }} CharacterAnchor, a person or a
//   thing the reel comes back to; its picture goes with every beat that `shows` it
// @typedef {{ id, order, phaseId, role, durationMs, motion, transitionIn, soundCue, sceneRef, subtext,
//   captionText, voiceLine?, idea? (a new picture in a line), imagePrompt (its full description, written from the idea when there is one), negativeAvoidance, shows: string[], imageUrl?, drawnFor?: '9:16'|'16:9', videoUrl?,
//   videoTask?, clipError?, audioUrl?, status: 'idle'|'queued'|'generating'|'ready'|'error', error?, version: number }} TeaserBeat
// @typedef {{ id, sourceScript, directorNote?, format: '9:16'|'16:9', visualThesis, hookQuestion,
//   targetDurationMs, colorArc: ColorPhase[], characterAnchors: CharacterAnchor[], beats: TeaserBeat[],
//   medium (what it is made in), made (how, laid over every picture), look (the director's words for it),
//   endingCard: { text, durationMs }|null, nextMoves: string[] (notes the planner suggests), updatedAt }} TeaserReel
// @typedef {{ id, label, note, reel: TeaserReel, createdAt }} TakeSnapshot
// @typedef {{ reel: TeaserReel, takes: TakeSnapshot[], takeId, takeCount, on, chat: object[], seq, voice, at }} Bay
//   `on` is the take each direction was last seen as, by its key (directions.js)
//
// `seq` only counts up. Ids and versions come from it, so a version is never used twice, in any take:
// a picture that comes back lands only where its beat still has the version it was asked for.

import { MEDIA } from '../medium';

export const FORMATS = ['9:16', '16:9'];
export const ROLES = ['hook', 'open_loop', 'hero_concept', 'escalation', 'contrast_hit', 'silence_hold', 'cliffhanger'];
export const MOTIONS = ['slow_push_in', 'slow_pull_out', 'pan_left', 'pan_right', 'snap_zoom', 'handheld_drift', 'static_hold'];
export const TRANSITIONS = ['hard_cut', 'cut_to_black', 'flash_white', 'whip_blur', 'cross_dissolve'];
export const CUES = ['sub_hit', 'riser', 'drone_shift', 'heartbeat', 'silence_drop', 'sharp_tick', 'none'];
export const MOODS = ['warm_pulse', 'sterile_hum', 'driving_tension', 'raw_impact', 'hollow_air'];
export const KINDS = ['person', 'thing'];
export const BEATS = [10, 16];
export const PHASES = [3, 4];
export const TOTAL_MS = [15000, 30000];
export const BEAT_MS = [500, 2800];
// what the duration slider and a tempo change may reach
export const REACH_MS = [300, 4000];
export const CAPTION_WORDS = 8;
export const VOICE_WORDS = 10;
// The longest script a teaser is cut from, in characters.
export const SCRIPT_LIMIT = 400000;
// How hard a beat's move is, from barely to violently.
export const FORCES = [1, 5];
// The longest prompt a soundtrack is made from, in characters.
export const SCORE_CHARS = 1900;
const ENDING_WORDS = 6;
export const COLOURS = [3, 5];
export const HOOK_MS = 2000;
const HOOK_CUES = ['sub_hit', 'sharp_tick'];
const HERO_BEATS = 3;
const WIDE_BEATS = 3;
const SAME_MS = 100;
const TAKES_KEPT = 40;
export const PLACES = 4;
// The first cut writes a beat as a row, in this order: field names alone would double its length.
export const ROW = ['phaseId', 'role', 'durationMs', 'motion', 'transitionIn', 'soundCue', 'sceneRef', 'subtext', 'captionText', 'voiceLine', 'shows', 'shot', 'place', 'imagePrompt'];
// Every list and limit above as the prompt file names it (`{motions}`): it is written here alone.
const range = ([lo, hi]) => `${lo} to ${hi}`;
const oneOf = (all) => `${all.slice(0, -1).join(', ')} or ${all[all.length - 1]}`;
export const FACTS = {
  roles: oneOf(ROLES), motions: oneOf(MOTIONS), transitions: oneOf(TRANSITIONS), cues: oneOf(CUES), moods: oneOf(MOODS), hookCues: oneOf(HOOK_CUES), kinds: oneOf(KINDS), rowParts: ROW.length,
  beatCount: range(BEATS), phaseCount: range(PHASES), colourCount: range(COLOURS), reelMs: range(TOTAL_MS), reelSeconds: range(TOTAL_MS.map((x) => x / 1000)), beatMs: range(BEAT_MS),
  hookMs: HOOK_MS, hookSeconds: HOOK_MS / 1000, sameMs: SAME_MS, heroBeats: HERO_BEATS, wideBeats: WIDE_BEATS, captionWords: CAPTION_WORDS, voiceWords: VOICE_WORDS, endingWords: ENDING_WORDS, places: PLACES, forces: range(FORCES), scoreChars: SCORE_CHARS, media: MEDIA.join(', '),
};
const OPERATIONS = ['update_thesis', 'update_tempo', 'update_phase', 'update_beat', 'add_beat', 'remove_beat', 'reorder_beats', 'set_ending', 'full_recut'];
const PHASE_FIELDS = ['label', 'paletteHex', 'lightingQuality', 'audioMood'];
const BEAT_FIELDS = ['phaseId', 'role', 'durationMs', 'motion', 'transitionIn', 'soundCue', 'sceneRef', 'subtext', 'captionText', 'voiceLine', 'idea', 'imagePrompt', 'negativeAvoidance', 'shows'];

const str = (x) => (typeof x === 'string' ? x.trim() : '');
const list = (x) => (Array.isArray(x) ? x : []);
const ms = (x) => Math.round(Number(x)) || 0;
export const within = (x, [lo, hi]) => Math.min(hi, Math.max(lo, x));
export const wordCount = (text) => (str(text) ? str(text).split(/\s+/).length : 0);
export const pad = (n) => String(n).padStart(2, '0');
export const HEX = /^#[0-9a-f]{6}$/i;

// What a reel is made in. One that does not say was filmed.
export const mediumOf = (reel) => reel.medium || MEDIA[0];
export const emptyBay = () => ({ reel: null, takes: [], takeId: null, takeCount: 0, on: {}, chat: [], seq: 0, voice: false, at: 0 });
export const totalMs = (reel) => reel.beats.reduce((t, b) => t + b.durationMs, 0) + (reel.endingCard?.durationMs || 0);

// ---- reading what the planner wrote ---------------------------------------------------------

// Words shown or spoken come without the quotation marks they were quoted in.
const line = (x) => str(x).replace(/^["'“”«„]+(?=\S)(.*?)["'“”»]+$/su, '$1').trim();
const LINES = ['captionText', 'voiceLine'];
const readField = (k, v) => (LINES.includes(k) ? line(v) : ['paletteHex', 'shows'].includes(k) ? list(v).map(str) : k === 'durationMs' ? ms(v) : str(v));
// A move as it is written, its force after it: 'handheld_drift 4'.
export const moveIn = (cell) => { const [, motion, force] = /^(\S+)\s+(\d+)$/.exec(str(cell)) || [null, str(cell)]; return { motion, ...(force ? { force: within(Number(force), FORCES) } : {}) }; };
const moved = (x) => (x.motion === undefined ? x : { ...x, ...moveIn(x.motion) });
const readFields = (x, fields) => moved(Object.fromEntries(fields.map((k) => [k, readField(k, x?.[k])])));
const readEnding = (x) => (str(x?.text) ? { text: line(x.text), durationMs: ms(x.durationMs) && within(ms(x.durationMs), REACH_MS) } : null);

// A picture's words from their parts: its shot or framing, where it is, what is seen.
export const pictureWords = ({ shot, place, imagePrompt }) => [shot, [place, imagePrompt].map((x) => str(x).replace(/[.\s]+$/, '')).filter(Boolean).join('. ')].map((x) => str(x).replace(/[:.\s]+$/, '')).filter(Boolean).join(': ');
const readRow = (x) => { if (!Array.isArray(x)) return x; const b = Object.fromEntries(ROW.map((k, i) => [k, x[i]])); return { ...b, imagePrompt: str(b.imagePrompt) && pictureWords(b) }; };

// Who and what a picture shows: those listed, and a thing its words call by its whole name.
export const seenIn = (words, listed, anchors) => anchors.filter((a) => listed.includes(a.id) || (a.kind === KINDS[1] && a.name && saysWord(words, a.name))).map((a) => a.id);

// A whole reel as the planner answered it, under ids of our own. → { reel, seq }
export const readReel = (raw, seq = 0) => {
  let n = seq;
  const next = (p) => { n += 1; return `${p}${n}`; };
  const ids = new Map();
  const colorArc = list(raw?.colorArc).map((x, i) => {
    const id = next('p');
    ids.set(str(x?.id), id);
    return { id, order: i + 1, ...readFields(x, PHASE_FIELDS) };
  });
  const characterAnchors = list(raw?.characterAnchors).map((x) => { const id = next('c'); ids.set(str(x?.id), id); ids.set(str(x?.name).toLowerCase(), id); return { id, kind: str(x?.kind).toLowerCase(), name: str(x?.name), castingEnergy: str(x?.castingEnergy), wardrobeTexture: str(x?.wardrobeTexture), keyVisualCue: str(x?.keyVisualCue) }; });
  const beats = list(raw?.beats).map((x, i) => {
    const fields = readFields(readRow(x), BEAT_FIELDS);
    const id = next('b');
    return { id, order: i + 1, ...fields, phaseId: ids.get(fields.phaseId) || '', shows: seenIn(fields.imagePrompt, fields.shows.map((x) => ids.get(x) || ids.get(x.toLowerCase())), characterAnchors), status: 'idle', version: n };
  });
  return { reel: { visualThesis: str(raw?.visualThesis), hookQuestion: str(raw?.hookQuestion), ...(str(raw?.medium) ? { medium: str(raw.medium) } : {}), ...(str(raw?.made) ? { made: str(raw.made) } : {}), targetDurationMs: ms(raw?.targetDurationMs), colorArc, characterAnchors, beats, endingCard: readEnding(raw?.endingCard), nextMoves: list(raw?.nextMoves).map(str).filter(Boolean) }, seq: n };
};

// A picture's words without the ones the picture model should not get.
export const clean = (text, banned = []) => banned.reduce((t, w) => t.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${w}(?![\\p{L}\\p{N}]),?\\s*`, 'giu'), '$1'), str(text)).trim();
// What code puts right by itself in a new cut: a time out of reach, a banned word.
export const tidy = (reel, banned = []) => ({ ...reel, beats: reel.beats.map((b, i) => ({ ...b, durationMs: b.durationMs ? within(b.durationMs, i ? BEAT_MS : [BEAT_MS[0], HOOK_MS]) : 0, imagePrompt: clean(b.imagePrompt, banned) })) });

// A reel with nothing in it yet, and the reel as more of it is read. A beat that is there keeps its own
// media; one that is new comes in waiting for its picture.
export const blankReel = (more) => ({ visualThesis: '', hookQuestion: '', targetDurationMs: 0, colorArc: [], characterAnchors: [], beats: [], endingCard: null, ...more });
export const grown = (reel, next) => {
  const anchor = new Map(reel.characterAnchors.map((a) => [a.id, a]));
  const beat = new Map(reel.beats.map((b) => [b.id, b]));
  const media = ({ status, imageUrl, drawnFor, error, audioUrl }) => ({ status, ...(imageUrl ? { imageUrl, drawnFor } : {}), ...(error ? { error } : {}), ...(audioUrl ? { audioUrl } : {}) });
  return {
    ...reel,
    ...next,
    characterAnchors: next.characterAnchors.map((a) => ({ ...a, ...(anchor.get(a.id)?.imageUrl ? { imageUrl: anchor.get(a.id).imageUrl } : {}) })),
    beats: next.beats.map((b) => ({ ...b, ...(beat.has(b.id) ? media(beat.get(b.id)) : { status: 'queued' }) })),
  };
};

// A cut that runs over or under is scaled to fit, its tempo kept.
export const fitLength = (reel) => {
  const total = totalMs(reel);
  const card = reel.endingCard?.durationMs || 0;
  if (total >= TOTAL_MS[0] && total <= TOTAL_MS[1]) return reel;
  const by = (within(total, TOTAL_MS) - card) / (total - card);
  const beats = reel.beats.map((b) => ({ ...b, durationMs: within(Math.floor((b.durationMs * by) / 10) * 10, BEAT_MS) }));
  return { ...reel, beats };
};

// ---- the checks -------------------------------------------------------------------------------

// A colour as lightness and two opponent axes (OKLab), so distance is how different it looks.
const labOf = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459939 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const SAME_LOOK = 0.06;
// How far apart two palettes look: each colour to its nearest in the other, both ways.
export const paletteDistance = (a, b) => {
  const [x, y] = [a, b].map((p) => p.filter((h) => HEX.test(h)).map(labOf));
  if (!x.length || !y.length) return 0;
  const gap = (from, to) => from.reduce((t, c) => t + Math.min(...to.map((d) => Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2]))), 0) / from.length;
  return (gap(x, y) + gap(y, x)) / 2;
};

// The colour of a palette that reads best as a thin line on black: bright, and a colour rather than a grey.
export const tintOf = (palette = []) => {
  const score = (hex) => { const [l, a, b] = labOf(hex); return l + 2 * Math.hypot(a, b); };
  return palette.filter((h) => HEX.test(h)).sort((a, b) => score(b) - score(a))[0] || '#ffffff';
};

// The third of three neighbours that are alike, or -1.
const threeAlike = (beats, alike) => beats.findIndex((b, i) => i >= 2 && alike(b, beats[i - 1]) && alike(b, beats[i - 2]) && alike(beats[i - 1], beats[i - 2]));
// The third of three beats in a row that last the same, or -1.
export const flatAt = (beats) => threeAlike(beats, (a, b) => Math.abs(a.durationMs - b.durationMs) <= SAME_MS);
// A banned word counts as itself, not as a part of a longer one.
const bare = (x) => ` ${x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const saysWord = (text, w) => bare(text).includes(bare(w));

const phaseProblems = (p, tag) => {
  const out = [];
  if (!p.label || !p.lightingQuality) out.push(`${tag} needs label and lightingQuality`);
  if (p.paletteHex.length < COLOURS[0] || p.paletteHex.length > COLOURS[1] || !p.paletteHex.every((h) => HEX.test(h))) out.push(`${tag}: paletteHex must be ${range(COLOURS)} colours written #rrggbb`);
  if (!MOODS.includes(p.audioMood)) out.push(`${tag}: audioMood must be one of ${MOODS.join(', ')}`);
  return out;
};
const beatProblems = (b, tag, phaseIds) => {
  const out = [];
  if (!phaseIds.has(b.phaseId)) out.push(`${tag}: phaseId names no phase`);
  if (!(b.durationMs >= REACH_MS[0] && b.durationMs <= REACH_MS[1])) out.push(`${tag}: durationMs must be ${BEAT_MS[0]} to ${BEAT_MS[1]}`);
  if (!b.imagePrompt && !b.idea) out.push(`${tag} needs an idea`);
  if (!b.subtext) out.push(`${tag} needs a subtext`);
  return out;
};

export const bannedIn = (text, banned) => banned.filter((w) => saysWord(text, w));

// → { broken, off }: `broken` cannot be played, `off` breaks an editing rule. `banned` are the words
// the prompt file keeps out of image prompts.
export const reelProblems = (r, banned = []) => {
  const broken = [];
  const off = [];
  const phaseIds = new Set(r.colorArc.map((p) => p.id));
  if (!r.visualThesis) broken.push('visualThesis is empty');
  if (r.endingCard && !r.endingCard.durationMs) broken.push('endingCard has no durationMs');
  if (r.colorArc.length < PHASES[0] || r.colorArc.length > PHASES[1]) broken.push(`colorArc has ${r.colorArc.length} phases, not ${PHASES[0]} to ${PHASES[1]}`);
  r.colorArc.forEach((p) => broken.push(...phaseProblems(p, `phase ${p.order}`)));
  r.characterAnchors.filter((a) => !KINDS.includes(a.kind)).forEach((a) => broken.push(`${a.name}: kind must be ${FACTS.kinds}`));
  if (r.beats.length < BEATS[0] || r.beats.length > BEATS[1]) broken.push(`there are ${r.beats.length} beats, not ${BEATS[0]} to ${BEATS[1]}`);
  r.beats.forEach((b, i) => broken.push(...beatProblems(b, `beat ${i + 1}`, phaseIds)));

  const total = totalMs(r);
  if (total < TOTAL_MS[0] || total > TOTAL_MS[1]) off.push(`the reel lasts ${total} ms, not ${TOTAL_MS[0]} to ${TOTAL_MS[1]}`);
  if (wordCount(r.endingCard?.text) > ENDING_WORDS) off.push(`endingCard is ${wordCount(r.endingCard.text)} words, at most ${ENDING_WORDS}`);
  r.colorArc.forEach((p, i) => {
    if (!r.beats.some((b) => b.phaseId === p.id)) off.push(`phase ${p.order} has no beat`);
    const before = r.colorArc[i - 1];
    if (before && paletteDistance(before.paletteHex, p.paletteHex) < SAME_LOOK) off.push(`phases ${before.order} and ${p.order} have palettes that look the same`);
  });
  const orderOf = new Map(r.colorArc.map((p) => [p.id, p.order]));
  if (r.beats.some((b, i) => i && orderOf.get(b.phaseId) < orderOf.get(r.beats[i - 1].phaseId))) off.push("the beats are not grouped by phase, in the phases' order");
  const hook = r.beats[0];
  if (hook && hook.role !== 'hook') off.push('beat 1 must have the role hook');
  if (hook && !HOOK_CUES.includes(hook.soundCue)) off.push(`beat 1 must hit: soundCue ${HOOK_CUES.join(' or ')}`);
  if (hook && hook.durationMs > HOOK_MS) off.push(`beat 1 lasts ${hook.durationMs} ms, at most ${HOOK_MS}`);
  // a value that is not one of its kind plays as none: a still frame, a plain cut, no sound
  r.beats.forEach((b, i) => [['role', ROLES], ['motion', MOTIONS], ['transitionIn', TRANSITIONS], ['soundCue', CUES]].forEach(([k, all]) => { if (!all.includes(b[k])) off.push(`beat ${i + 1}: ${k} must be one of ${all.join(', ')}`); }));
  r.beats.forEach((b, i) => {
    if (b.durationMs < BEAT_MS[0] || b.durationMs > BEAT_MS[1]) off.push(`beat ${i + 1}: durationMs ${b.durationMs} is outside ${BEAT_MS[0]} to ${BEAT_MS[1]}`);
    if (wordCount(b.captionText) > CAPTION_WORDS) off.push(`beat ${i + 1}: captionText is ${wordCount(b.captionText)} words, at most ${CAPTION_WORDS}`);
    if (wordCount(b.voiceLine) > VOICE_WORDS) off.push(`beat ${i + 1}: voiceLine is ${wordCount(b.voiceLine)} words, at most ${VOICE_WORDS}`);
    const used = bannedIn(b.imagePrompt, banned);
    if (used.length) off.push(`beat ${i + 1}: imagePrompt uses ${used.join(', ')}`);
  });
  const heroes = r.beats.filter((b) => b.role === 'hero_concept').length;
  if (heroes < HERO_BEATS) off.push(`there are ${heroes} hero_concept beats, at least ${HERO_BEATS}`);
  const flat = flatAt(r.beats);
  if (flat >= 0) off.push(`beats ${flat - 1} to ${flat + 1} last the same, within ${SAME_MS} ms`);
  const moved = threeAlike(r.beats, (a, b) => a.motion === b.motion);
  if (moved >= 0) off.push(`beats ${moved - 1} to ${moved + 1} share the motion ${r.beats[moved].motion}`);
  return { broken, off };
};

// What an operation gets wrong before it is even applied: ids that are not there, fields that are not its own.
export const operationProblems = (r, operations) => {
  const out = [];
  const beats = new Set(r.beats.map((b) => b.id));
  const phases = new Set(r.colorArc.map((p) => p.id));
  if (operations.some((o) => o?.type === 'full_recut') && operations.length > 1) out.push('a full_recut stands alone');
  operations.forEach((o, i) => {
    const tag = `operation ${i + 1} (${o?.type || 'no type'})`;
    if (!OPERATIONS.includes(o?.type)) { out.push(`${tag}: type must be one of ${OPERATIONS.join(', ')}`); return; }
    const need = (id, among, name) => { if (!among.has(id)) out.push(`${tag}: ${name} "${id || ''}" is not in the reel`); };
    if (o.type === 'update_phase') need(o.phaseId, phases, 'phaseId');
    if (o.type === 'update_beat' || o.type === 'remove_beat') need(o.beatId, beats, 'beatId');
    if (o.type === 'reorder_beats') list(o.orderedIds).forEach((id) => need(id, beats, 'id'));
    if (o.type === 'update_tempo') {
      Object.keys(o.beatDurations || {}).forEach((id) => need(id, beats, 'beat'));
      if (o.multiplier !== undefined && !(Number(o.multiplier) > 0)) out.push(`${tag}: multiplier must be above 0`);
      if (o.multiplier === undefined && !Object.keys(o.beatDurations || {}).length) out.push(`${tag} needs a multiplier or beatDurations`);
    }
    const allowed = { update_phase: PHASE_FIELDS, update_beat: BEAT_FIELDS }[o.type];
    const wrong = allowed ? Object.keys(o.patch || {}).filter((k) => !allowed.includes(k)) : [];
    if (wrong.length) out.push(`${tag}: patch cannot set ${wrong.join(', ')}`);
    if (o.type === 'add_beat' && !Number.isFinite(Number(o.afterOrder))) out.push(`${tag}: afterOrder must be a number`);
    if (o.type === 'full_recut' && o.format !== undefined && !FORMATS.includes(o.format)) out.push(`${tag}: format must be ${FORMATS.join(' or ')}`);
  });
  return out;
};

// ---- the operations ------------------------------------------------------------------------------

const only = (patch, fields) => moved(Object.fromEntries(Object.entries(patch || {}).filter(([k, v]) => fields.includes(k) && v !== undefined).map(([k, v]) => [k, readField(k, v)])));
const numbered = (beats) => beats.map((b, i) => (b.order === i + 1 ? b : { ...b, order: i + 1 }));
const timed = (b, durationMs) => { const d = within(durationMs, REACH_MS); return d === b.durationMs ? b : { ...b, durationMs: d }; };
const CHANGED = { durationMs: 'Retimed', motion: 'New motion on', force: 'New motion on', transitionIn: 'New cut into', soundCue: 'New sound on', captionText: 'New caption on', voiceLine: 'New line on' };

// Operations on a bay. Whatever none of them names comes back as the same object. Only a new picture
// prompt, `regenerate`, a new beat or a recut asks for pictures; everything else is instant.
// → { bay, touched: beat ids, renders: [{ id, version, from }], pills }. `from` is the last still a
// reworked beat starts from; the same prompt rendered again starts from nothing.
export const applyOperations = (bay, operations, { at = Date.now() } = {}) => {
  let { seq, reel } = bay;
  const touched = new Set();
  const pills = [];
  const renders = new Map();
  const first = reel.beats;
  const lastAfter = new Map();
  const beatOf = (id) => reel.beats.find((b) => b.id === id);
  const numberOf = (id) => pad(beatOf(id)?.order || 0);
  const setBeats = (beats) => { reel = { ...reel, beats: numbered(beats) }; };
  const swap = (id, fn) => setBeats(reel.beats.map((b) => (b.id === id ? fn(b) : b)));
  const render = (id, from) => {
    seq += 1;
    renders.set(id, { id, version: seq, from: from || null });
    // the old still plays until the new one lands; a clip made from it does not outlive it
    swap(id, ({ error: _e, videoUrl: _v, videoTask: _t, clipError: _c, ...b }) => ({ ...b, version: seq, status: 'queued' }));
    touched.add(id);
  };
  const DO = {
    update_thesis: (o) => {
      reel = { ...reel, ...(str(o.visualThesis) ? { visualThesis: str(o.visualThesis) } : {}), ...(str(o.hookQuestion) ? { hookQuestion: str(o.hookQuestion) } : {}) };
      pills.push('New thesis');
    },
    update_tempo: (o) => {
      const set = o.beatDurations || {};
      const by = Number(o.multiplier) > 0 ? Number(o.multiplier) : 1;
      const was = reel.beats;
      setBeats(was.map((b) => timed(b, b.id in set ? ms(set[b.id]) : Math.round(b.durationMs * by))));
      const moved = reel.beats.filter((b, i) => b !== was[i]);
      moved.forEach((b) => touched.add(b.id));
      if (by !== 1) pills.push(`Tempo ${Number(by.toFixed(2))}×`);
      else if (moved.length) pills.push(moved.length === 1 ? `Retimed Beat ${pad(moved[0].order)}` : `Retimed ${moved.length} beats`);
    },
    update_phase: (o) => {
      const phase = reel.colorArc.find((p) => p.id === o.phaseId);
      if (!phase) return;
      const patch = only(o.patch, PHASE_FIELDS);
      reel = { ...reel, colorArc: reel.colorArc.map((p) => (p.id === phase.id ? { ...p, ...patch } : p)) };
      const its = reel.beats.filter((b) => b.phaseId === phase.id);
      its.forEach((b) => touched.add(b.id));
      pills.push(patch.paletteHex ? `Shifted Phase ${phase.order} palette` : patch.audioMood ? `New sound under Phase ${phase.order}` : `Changed Phase ${phase.order}`);
      if (o.regeneratePhaseBeats) {
        its.forEach((b) => render(b.id, b.imageUrl));
        pills.push(`Re-rendering ${its.length} beats`);
      }
    },
    update_beat: (o) => {
      const beat = beatOf(o.beatId);
      if (!beat) return;
      const patch = only(o.patch, BEAT_FIELDS);
      if (patch.durationMs !== undefined) patch.durationMs = within(patch.durationMs, REACH_MS);
      const changed = Object.keys(patch).filter((k) => JSON.stringify(patch[k]) !== JSON.stringify(beat[k] ?? (k === 'shows' ? [] : '')));
      // a new idea alone is a new picture: its description is written again
      if (changed.includes('idea') && !changed.includes('imagePrompt')) { patch.imagePrompt = ''; changed.push('imagePrompt'); }
      const redrawn = changed.includes('imagePrompt');
      if (!changed.length && !o.regenerate) return;
      swap(beat.id, (b) => {
        const next = { ...b, ...patch };
        if (changed.includes('voiceLine')) delete next.audioUrl;
        return next;
      });
      touched.add(beat.id);
      if (redrawn || o.regenerate) render(beat.id, redrawn ? beat.imageUrl : null);
      const word = redrawn || o.regenerate ? 'Re-rendering' : (changed.length === 1 && CHANGED[changed[0]]) || 'Changed';
      pills.push(`${word} Beat ${numberOf(beat.id)}`);
    },
    add_beat: (o) => {
      seq += 1;
      const id = `b${seq}`;
      // The place is an order as the reel stood at first; a beat gone since hands it to the one before.
      const anchor = first.slice(0, within(ms(o.afterOrder), [0, first.length])).reverse().find((b) => beatOf(b.id))?.id || '';
      const after = lastAfter.get(anchor) || anchor;
      const i = reel.beats.findIndex((b) => b.id === after) + 1;
      const beat = readFields(o.beat, BEAT_FIELDS);
      setBeats([...reel.beats.slice(0, i), { id, order: 0, ...beat, status: 'idle', version: seq }, ...reel.beats.slice(i)]);
      lastAfter.set(anchor, id);
      render(id, null);
      pills.push(`Added Beat ${numberOf(id)}`);
    },
    remove_beat: (o) => {
      if (!beatOf(o.beatId)) return;
      pills.push(`Cut Beat ${numberOf(o.beatId)}`);
      setBeats(reel.beats.filter((b) => b.id !== o.beatId));
      renders.delete(o.beatId);
      touched.delete(o.beatId);
    },
    // Beats the new order leaves out keep their order after it.
    reorder_beats: (o) => {
      const ids = [...new Set(list(o.orderedIds))];
      const place = new Map(ids.map((id, i) => [id, i]));
      const rank = (b) => (place.has(b.id) ? place.get(b.id) : ids.length + b.order);
      const was = reel.beats;
      setBeats([...was].sort((a, b) => rank(a) - rank(b)));
      const moved = reel.beats.filter((b, i) => was[i].id !== b.id);
      moved.forEach((b) => touched.add(b.id));
      if (moved.length) pills.push('Reordered beats');
    },
    set_ending: (o) => {
      reel = { ...reel, endingCard: readEnding(o.endingCard) };
      pills.push(reel.endingCard ? 'New ending card' : 'Removed the ending card');
    },
    // The director's own two: another format shows the stills it has cropped, until they are redrawn for it.
    set_format: (o) => {
      if (!FORMATS.includes(o.format) || o.format === reel.format) return;
      reel = { ...reel, format: o.format };
      pills.push(o.format);
    },
    redraw_format: () => {
      const off = reel.beats.filter((b) => b.imageUrl && b.drawnFor !== reel.format);
      off.forEach((b) => render(b.id, b.imageUrl));
      if (off.length) pills.push(`Re-rendering ${off.length} beats for ${reel.format}`);
    },
    full_recut: (o) => {
      const read = readReel(o.reel, seq);
      seq = read.seq;
      reel = { ...reel, ...read.reel, ...(FORMATS.includes(o.format) ? { format: o.format } : {}), ...(str(o.directorNote) ? { directorNote: str(o.directorNote) } : {}) };
      renders.clear();
      touched.clear();
      reel.beats.forEach((b) => render(b.id, null));
      pills.push(`Recut: ${reel.beats.length} beats`);
    },
  };
  operations.forEach((o) => DO[o.type]?.(o));
  return { bay: { ...bay, seq, reel: pills.length ? { ...reel, updatedAt: at } : reel }, touched: [...touched], renders: [...renders.values()], pills };
};

// The beats an answer changes that are not selected. Tempo, order, adding and a recut are no one beat's change.
export const outsideSelection = (r, operations, { beatIds = [], phaseId = '' } = {}) => {
  if (!beatIds.length && !phaseId) return [];
  const inside = new Set([...beatIds, ...r.beats.filter((b) => b.phaseId === phaseId).map((b) => b.id)]);
  const named = operations.flatMap((o) => {
    if (o.type === 'update_beat' || o.type === 'remove_beat') return [o.beatId];
    if (o.type === 'update_phase') return o.phaseId === phaseId ? [] : r.beats.filter((b) => b.phaseId === o.phaseId).map((b) => b.id);
    if (o.type === 'update_tempo') return o.multiplier !== undefined && Number(o.multiplier) !== 1 ? r.beats.map((b) => b.id) : Object.keys(o.beatDurations || {});
    return o.type === 'full_recut' ? r.beats.map((b) => b.id) : [];
  });
  return r.beats.filter((b) => named.includes(b.id) && !inside.has(b.id)).map((b) => b.id);
};

// ---- media and takes ----------------------------------------------------------------------------

export const jobKey = ({ id, version }) => `${id}:${version}`;

// Media news (a field set to undefined goes), wherever `is` finds its beat: in the reel on screen and in every take that holds it.
export const land = (bay, is, patch) => {
  const into = (r) => (r?.beats.some(is) ? { ...r, beats: r.beats.map((b) => { if (!is(b)) return b; const { error: _old, ...rest } = b; return { ...rest, ...patch }; }) } : r);
  return { ...bay, reel: into(bay.reel), takes: bay.takes.map((k) => { const reel = into(k.reel); return reel === k.reel ? k : { ...k, reel }; }) };
};
// A picture, or a clip made from it, lands where that beat has that version; a spoken line where it still says it.
export const landMedia = (bay, { id, version }, patch) => land(bay, (b) => b.id === id && b.version === version, patch);
export const landVoice = (bay, { id, line }, audioUrl) => land(bay, (b) => b.id === id && b.voiceLine === line, { audioUrl });

// THE SOUNDTRACK of a reel, made for its beats as they are timed: `key` is what it was made for, and a
// reel whose beats are timed otherwise needs another. `words` are what it was made from.
export const scoreKey = (reel) => [...reel.beats.map((b) => `${b.id}:${b.durationMs}:${b.soundCue}`), reel.endingCard?.durationMs || 0].join(' ');
export const scoreOf = (reel) => (reel?.score && reel.score.key === scoreKey(reel) ? reel.score : null);
const reelsOf = (bay) => [bay.reel, ...bay.takes.map((k) => k.reel)].filter(Boolean);
export const reelFor = (bay, key) => reelsOf(bay).find((r) => scoreKey(r) === key) || null;
export const scoresIn = (bay) => [...new Set(reelsOf(bay).map((r) => r.score?.words).filter(Boolean))];
export const landScore = (bay, key, score) => {
  const into = (r) => (r && scoreKey(r) === key ? { ...r, score: { ...score, key } } : r);
  return { ...bay, reel: into(bay.reel), takes: bay.takes.map((k) => ({ ...k, reel: into(k.reel) })) };
};

// An anchor's picture, for every take that has that anchor.
export const landAnchor = (bay, id, imageUrl) => {
  const into = (r) => (r?.characterAnchors.some((a) => a.id === id) ? { ...r, characterAnchors: r.characterAnchors.map((a) => (a.id === id ? { ...a, imageUrl } : a)) } : r);
  return { ...bay, reel: into(bay.reel), takes: bay.takes.map((k) => ({ ...k, reel: into(k.reel) })) };
};

// A beat whose picture did not come, or was never asked for.
export const unmade = (b) => b.status === 'error' || (b.status === 'idle' && !b.imageUrl);
// The reason alone: a service's request number is for its log.
export const reasonOf = (error) => String(error || '').replace(/\s*Request id:\s*\S+/i, '').trim();

// Small edits to one beat in a row (`merge`) stay one take; a change that draws pictures is always its own.
export const addTake = (bay, note, { at = Date.now(), merge = '' } = {}) => {
  const last = bay.takes[bay.takes.length - 1];
  if (merge && last?.merge === merge && last.id === bay.takeId) return { ...bay, takes: [...bay.takes.slice(0, -1), { ...last, note, reel: bay.reel, createdAt: at }] };
  const n = bay.takeCount + 1;
  const take = { id: `t${n}`, label: `Take ${n}`, note, reel: bay.reel, createdAt: at, ...(merge ? { merge } : {}) };
  return kept({ ...bay, takeCount: n, takeId: take.id, on: seenAs(bay, take), takes: [...bay.takes, take] });
};
const seenAs = (bay, take) => { const key = take.reel.direction?.key; return key ? { ...bay.on, [key]: take.id } : bay.on; };
// The oldest takes go first, never one that a direction is seen as.
const kept = (bay) => {
  let over = bay.takes.length - TAKES_KEPT;
  const held = [bay.takeId, ...Object.values(bay.on || {})];
  return over > 0 ? { ...bay, takes: bay.takes.filter((k) => held.includes(k.id) || (over -= 1) < 0) } : bay;
};
// A take that waits beside the reel on screen.
export const addBeside = (bay, reel, note, at = Date.now()) => {
  const n = bay.takeCount + 1;
  const take = { id: `t${n}`, label: `Take ${n}`, note, reel, createdAt: at };
  return kept({ ...bay, takeCount: n, on: seenAs(bay, take), takes: [...bay.takes, take] });
};

// Beats whose picture nobody is drawing any more wait to be asked for. `live` holds the job keys at work.
export const settled = (reel, live = new Set()) => (reel ? { ...reel, beats: reel.beats.map((b) => (['queued', 'generating'].includes(b.status) && !live.has(jobKey(b)) ? { ...b, status: 'idle' } : b)) } : reel);

export const restoreTake = (bay, takeId, live) => {
  const take = bay.takes.find((k) => k.id === takeId);
  return take ? { ...bay, takeId, on: seenAs(bay, take), reel: settled(take.reel, live) } : bay;
};

// Saved, a script and a beat are written once however many takes hold them.
export const packBay = (bay) => {
  const pool = (all, seen = new Map()) => (x) => { const k = JSON.stringify(x); if (!seen.has(k)) { seen.set(k, all.length); all.push(x); } return seen.get(k); };
  const scripts = [];
  const beats = [];
  const [script, beat] = [pool(scripts), pool(beats)];
  const pack = (r) => (r ? { ...r, sourceScript: script(r.sourceScript), beats: r.beats.map(beat) } : r);
  return { ...bay, reel: pack(bay.reel), takes: bay.takes.map((k) => ({ ...k, reel: pack(k.reel) })), scripts, beats };
};
export const unpackBay = (saved) => {
  if (!saved?.reel) return { ...emptyBay(), at: saved?.at || 0 };
  const { scripts, beats, ...bay } = saved;
  const unpack = (r) => ({ ...r, sourceScript: scripts[r.sourceScript], beats: r.beats.map((n) => beats[n]) });
  return { ...emptyBay(), ...bay, reel: settled(unpack(bay.reel)), takes: bay.takes.map((k) => ({ ...k, reel: settled(unpack(k.reel)) })) };
};
