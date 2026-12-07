// THE SCENE: a top-down layout of one scene, in metres on the ground (z = 0). It is data, not a
// drawing: every element has a type, a name, a colour from a fixed palette, a position and a facing,
// so the geometry is computed exactly instead of read from a picture.
//
// Axes: x runs to the right of the plan, y runs away from the bottom of the plan (north). Facing is in
// degrees, 0 = facing +y (north), 90 = facing +x (east), measured clockwise as on a compass.

export const PALETTE = ['red', 'blue', 'green', 'yellow', 'magenta', 'cyan', 'orange', 'purple', 'white', 'grey'];
export const PALETTE_RGB = {
  red: [210, 48, 48], blue: [44, 96, 214], green: [46, 160, 72], yellow: [232, 196, 40], magenta: [206, 52, 170],
  cyan: [40, 186, 206], orange: [232, 124, 36], purple: [124, 70, 196], white: [232, 232, 228], grey: [150, 150, 150],
};

export const TYPES = ['character', 'camera', 'set', 'prop', 'light', 'note'];
export const MOVES = ['static', 'push', 'pan', 'track'];
// The elements a picture of the film can stand for: `plate` names it (C1, R4, or an @name). The look pass
// turns each one into its picture; the blockout and the previz stay plain shapes.
export const PLATED = ['character', 'set', 'prop'];
export const RATIOS = ['16:9', '21:9'];
// A take's length in seconds: the shortest and the longest.
export const MIN_SECONDS = 5;
export const MAX_SECONDS = 30;

// Footprint w (along x when facing 0) × d (along y) × height h, in metres.
export const PRESETS = {
  car: { w: 1.8, d: 4.5, h: 1.45 },
  table: { w: 1.6, d: 0.9, h: 0.75 },
  chair: { w: 0.5, d: 0.5, h: 0.9 },
  door: { w: 0.9, d: 0.1, h: 2.1 },
  wall: { w: 4, d: 0.2, h: 2.6 },
  window: { w: 1.4, d: 0.12, h: 1.3, z: 0.9 },
  building: { w: 8, d: 8, h: 7 },
  tree: { w: 1.2, d: 1.2, h: 5 },
  box: { w: 1, d: 1, h: 1 },
};
export const CHARACTER = { radius: 0.25, height: 1.72, head: 0.12 };
export const CAMERA_DEFAULTS = { height: 1.5, lens: 35, move: 'static', seconds: 5 };

const num = (v) => typeof v === 'number' && Number.isFinite(v);

// The footprint and height an element stands on: its own w/d/h, else its preset's.
export const sizeOf = (el) => {
  const p = PRESETS[el.preset] || {};
  return { w: num(el.w) ? el.w : p.w, d: num(el.d) ? el.d : p.d, h: num(el.h) ? el.h : p.h, z: num(el.z) ? el.z : p.z || 0 };
};

// Every problem with a scene, as plain sentences; an empty list is a valid scene.
export const sceneProblems = (scene) => {
  const out = [];
  if (!scene || typeof scene !== 'object') return ['The layout is not an object.'];
  if (scene.ratio !== undefined && !RATIOS.includes(scene.ratio)) out.push(`ratio must be one of ${RATIOS.join(', ')}.`);
  if (scene.seconds !== undefined && !(num(scene.seconds) && scene.seconds >= MIN_SECONDS && scene.seconds <= MAX_SECONDS)) out.push(`The duration must be ${MIN_SECONDS}–${MAX_SECONDS} s.`);
  const els = Array.isArray(scene.elements) ? scene.elements : null;
  if (!els) return [...out, 'The layout has no elements list.'];
  const ids = new Set();
  els.forEach((el, i) => {
    const tag = `${el?.name || el?.id || `element ${i + 1}`}`;
    if (!el?.id) out.push(`${tag}: no id.`);
    else if (ids.has(el.id)) out.push(`${tag}: id ${el.id} is used twice.`);
    else ids.add(el.id);
    if (!TYPES.includes(el?.type)) { out.push(`${tag}: type must be one of ${TYPES.join(', ')}.`); return; }
    if (!String(el.name || '').trim()) out.push(`${tag}: no name.`);
    if (el.color !== undefined && !PALETTE.includes(el.color)) out.push(`${tag}: colour ${el.color} is not in the palette (${PALETTE.join(', ')}).`);
    if (!num(el.x) || !num(el.y)) out.push(`${tag}: x and y must be numbers in metres.`);
    if (el.facing !== undefined && !num(el.facing)) out.push(`${tag}: facing must be degrees.`);
    if (el.plate !== undefined && !PLATED.includes(el.type)) out.push(`${tag}: only people and objects take a plate.`);
    if (el.plate !== undefined && !String(el.plate || '').trim()) out.push(`${tag}: its plate has no name.`);
    if (el.type === 'set' || el.type === 'prop') {
      const s = sizeOf(el);
      if (el.preset !== undefined && !PRESETS[el.preset]) out.push(`${tag}: preset ${el.preset} is not one of ${Object.keys(PRESETS).join(', ')}.`);
      if (!num(s.w) || !num(s.d) || !num(s.h)) out.push(`${tag}: needs a preset or w, d and h.`);
    }
    if (el.type === 'prop' && el.with !== undefined && !els.some((o) => o.type === 'character' && o.id === el.with)) out.push(`${tag}: goes with ${el.with}, who is not a person of the layout.`);
    if (el.type === 'character' && el.moves !== undefined) {
      if (!Array.isArray(el.moves)) out.push(`${tag}: moves must be a list.`);
      else el.moves.forEach((m, k) => {
        if (!num(m?.step) || !num(m?.x) || !num(m?.y)) out.push(`${tag}: move ${k + 1} needs step, x and y.`);
        if (!String(m?.action || '').trim()) out.push(`${tag}: move ${k + 1} says no action.`);
      });
    }
    if (el.type === 'camera') {
      if (el.lens !== undefined && !(num(el.lens) && el.lens >= 8 && el.lens <= 800)) out.push(`${tag}: lens must be 8–800 mm.`);
      if (el.height !== undefined && !(num(el.height) && el.height > 0)) out.push(`${tag}: height must be above the ground.`);
      if (el.move !== undefined && !MOVES.includes(el.move)) out.push(`${tag}: move must be one of ${MOVES.join(', ')}.`);
      if (el.move === 'track' && !(Array.isArray(el.path) && el.path.length >= 1 && el.path.every((p) => num(p?.x) && num(p?.y)))) out.push(`${tag}: a track needs a path of points.`);
      if (el.seconds !== undefined && !(num(el.seconds) && el.seconds >= 2 && el.seconds <= MAX_SECONDS)) out.push(`${tag}: seconds must be 2–${MAX_SECONDS}.`);
      if (!num(el.order)) out.push(`${tag}: needs order, its place in the cut.`);
      if (el.beats !== undefined && !(Array.isArray(el.beats) && el.beats.length && el.beats.every((n) => (scene.beats || []).some((b) => b.n === n)))) out.push(`${tag}: its beats must be beats of the layout.`);
    }
  });
  if (scene.beats !== undefined) {
    if (!Array.isArray(scene.beats) || !scene.beats.every((b, i) => b?.n === i + 1 && String(b.text || '').trim() && num(b.seconds) && b.seconds > 0)) out.push('beats must be a list numbered from 1, each with its text and its seconds.');
  }
  // a layout is built in passes: the place and the moves stand before any camera does
  const cams = els.filter((e) => e.type === 'camera');
  const orders = cams.map((c) => c.order);
  if (new Set(orders).size !== orders.length) out.push('Two cameras share a place in the cut (order).');
  const total = cams.reduce((n, c) => n + (num(c.seconds) ? c.seconds : CAMERA_DEFAULTS.seconds), 0);
  if (scene.seconds === undefined && total > MAX_SECONDS) out.push(`The cameras run ${total} s together; a take is at most ${MAX_SECONDS} s.`);
  return out;
};

// A scene with every default filled in, or an error naming what is wrong.
export const normalizeScene = (scene) => {
  const problems = sceneProblems(scene);
  if (problems.length) throw new Error(`The layout is not valid: ${problems.join(' ')}`);
  let next = 0;
  const colour = (el) => el.color || (el.type === 'character' ? PALETTE[next++ % PALETTE.length] : 'grey');
  const elements = scene.elements.map((el) => {
    const base = { ...el, facing: el.facing || 0, color: colour(el) };
    if (el.type === 'camera') return { ...CAMERA_DEFAULTS, ...base };
    if (el.type === 'set' || el.type === 'prop') return { ...base, ...sizeOf(el) };
    if (el.type === 'character') return { ...base, moves: [...(el.moves || [])].sort((a, b) => a.step - b.step) };
    return base;
  });
  // The take's duration is the scene's, 5–30 s. A camera that covers beats runs as long as they do;
  // otherwise the shots share the take evenly in cut order. A layout with no duration of its own
  // runs as long as its shots together.
  const cams = elements.filter((e) => e.type === 'camera').sort((a, b) => a.order - b.order);
  const beats = Array.isArray(scene.beats) ? scene.beats : null;
  const seconds = num(scene.seconds) ? scene.seconds : Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, cams.reduce((n, c) => n + c.seconds, 0)));
  const byBeats = beats && cams.length && cams.every((c) => Array.isArray(c.beats));
  const each = cams.length ? Math.round((seconds / cams.length) * 10) / 10 : 0;
  const share = new Map(cams.map((c, i) => [c.id, byBeats
    ? Math.round(c.beats.reduce((n, k) => n + beats.find((b) => b.n === k).seconds, 0) * 10) / 10
    : i === cams.length - 1 ? Math.round((seconds - each * (cams.length - 1)) * 10) / 10 : each]));
  return { ratio: scene.ratio || '16:9', title: scene.title || '', seconds, ...(beats ? { beats } : {}), elements: elements.map((e) => (share.has(e.id) ? { ...e, seconds: share.get(e.id) } : e)) };
};

export const camerasOf = (scene) => scene.elements.filter((e) => e.type === 'camera').sort((a, b) => a.order - b.order);
