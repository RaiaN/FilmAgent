// WHAT PLAYS WHEN. A reel as segments in time, and a position in it: the segment's id and how far into
// it. A position holds through an edit, so changing the tempo never throws the viewer elsewhere.

export const ENDING = 'ending';

// → { segments: [{ id, start, ms, beat? }], total }
export const timelineOf = (reel) => {
  let start = 0;
  const add = (id, length, beat) => { const s = { id, start, ms: length, ...(beat ? { beat } : {}) }; start += length; return s; };
  const segments = (reel?.beats || []).map((b) => add(b.id, b.durationMs, b));
  if (reel?.endingCard) segments.push(add(ENDING, reel.endingCard.durationMs));
  return { segments, total: start };
};

// The position after `dt` more ms. `cuts` counts the segments entered on the way.
// → { index, offset, cuts, ended }
export const advance = ({ segments }, { index, offset }, dt, loop) => {
  let i = index;
  let at = offset + dt;
  let cuts = 0;
  while (segments[i] && at >= segments[i].ms) {
    if (i === segments.length - 1 && !loop) return { index: i, offset: segments[i].ms, cuts, ended: true };
    at -= segments[i].ms;
    i = (i + 1) % segments.length;
    cuts += 1;
  }
  return { index: i, offset: at, cuts, ended: false };
};

// Where a position is after the reel changed under it: the same segment, as far into it as it was; in
// another direction, the beat that stands for the same moment.
export const keepPlace = (before, after, { index, offset }) => {
  const was = before.segments[index];
  if (!was || !after.segments.length) return { index: 0, offset: 0 };
  const twin = (s) => s.beat?.twin || s.id;
  const same = after.segments.findIndex((s) => s.id === was.id);
  const i = same >= 0 ? same : after.segments.findIndex((s) => twin(s) === twin(was));
  if (i < 0) return { index: Math.min(index, after.segments.length - 1), offset: 0 };
  return { index: i, offset: Math.min(after.segments[i].ms - 1, Math.round((offset / was.ms) * after.segments[i].ms)) };
};

export const clock = (t) => `${Math.floor(t / 60000)}:${String(Math.floor((t % 60000) / 1000)).padStart(2, '0')}`;

// HOW A STILL MOVES OVER ITS BEAT: { scale, x and y in % of the frame, turn in degrees }, and where in
// the beat (`offset`, else evenly spread). The planner says which move and how hard (`force`); the path
// is the beat's own, drawn from its id, so no two are alike and the stage and the file show the same one.
// The picture is always scaled up enough that no edge shows.
const WIDEST = 16 / 9;
const covering = (x, y, turn) => { const r = (Math.abs(turn) * Math.PI) / 180; return Math.cos(r) + WIDEST * Math.sin(r) + Math.max(Math.abs(x), Math.abs(y)) / 50; };
const diceOf = (id) => {
  let h = 2166136261;
  for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (lo, hi) => { h = Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9 | 0; const t = Math.imul(h ^ (h >>> 13), 3266489917); return lo + (((t ^ (t >>> 16)) >>> 0) / 4294967296) * (hi - lo); };
};
const FORCE = 3; // of a beat that does not say
const SHAKE_STEP_MS = 40;
// A hand holding a camera: slow sway, unsteady steps and tremor, each in its own time on each axis.
// [Hz from, to, share at force 1, share at force 5]
const HAND = [[0.4, 0.9, 1, 0.7], [1.6, 2.8, 0.3, 0.9], [5, 9, 0.04, 0.5]];
const shake = (dice, force, ms) => {
  const hard = (force - 1) / 4;
  const reach = 0.5 * 5 ** hard;
  const axis = (size) => { const waves = HAND.map(([lo, hi, soft, rough]) => [dice(lo, hi), dice(0, 2 * Math.PI), (soft + (rough - soft) * hard) * dice(0.7, 1.3)]); return (t) => size * waves.reduce((v, [hz, phase, share]) => v + share * Math.sin(2 * Math.PI * hz * t + phase), 0); };
  const [x, y, turn] = [axis(reach), axis(reach * 0.8), axis(reach * 0.35)];
  const steps = Math.max(2, Math.ceil(ms / SHAKE_STEP_MS));
  const path = Array.from({ length: steps + 1 }, (_, i) => { const t = (i / steps) * (ms / 1000); return { x: x(t), y: y(t), turn: turn(t) }; });
  const scale = Math.max(...path.map((p) => covering(p.x, p.y, p.turn)));
  return path.map((p) => ({ scale, ...p }));
};
const still = (scale = 1) => ({ scale, x: 0, y: 0, turn: 0 });
// Two ends, the picture larger at one of them, drifting a little on the way.
const zoom = (dice, by) => { const [x, y, turn] = [dice(-0.8, 0.8), dice(-0.6, 0.6), dice(-0.3, 0.3)]; const far = 1.01; return [still(far), { x, y, turn, scale: Math.max(far + by, covering(x, y, turn)) }]; };
const pan = (dice, by) => { const [y, turn] = [dice(-0.7, 0.7), dice(-0.3, 0.3)]; const scale = covering(by, y, turn); return [{ scale, x: by, y, turn }, { scale, x: -by, y: -y, turn: -turn }]; };
const MOVES = {
  slow_push_in: (dice, force) => ({ frames: zoom(dice, 0.04 * force * dice(0.8, 1.2)) }),
  slow_pull_out: (dice, force) => ({ frames: zoom(dice, 0.04 * force * dice(0.8, 1.2)).reverse() }),
  pan_left: (dice, force) => ({ frames: pan(dice, 1.6 * force * dice(0.8, 1.2)) }),
  pan_right: (dice, force) => ({ frames: pan(dice, 1.6 * force * dice(0.8, 1.2)).reverse() }),
  snap_zoom: (dice, force) => {
    const [when, by, x, y] = [dice(0.18, 0.42), 0.11 * force * dice(0.85, 1.15), dice(-1.5, 1.5), dice(-1, 1)];
    const scale = Math.max(1.02 + by, covering(x, y, 0));
    return { frames: [{ ...still(), offset: 0, easing: 'linear' }, { ...still(1.02), offset: when, easing: 'cubic-bezier(.2,.9,.2,1)' }, { x, y, turn: 0, scale, offset: when + 0.16, easing: 'linear' }, { x, y, turn: 0, scale: scale + 0.04, offset: 1 }] };
  },
  handheld_drift: (dice, force, ms) => ({ frames: shake(dice, force, ms) }),
  static_hold: () => ({ frames: [still(), still()] }),
};
const moveOf = ({ id, motion, force = FORCE, durationMs }) => (MOVES[motion] ? { easing: 'linear', ...MOVES[motion](diceOf(id), force, durationMs) } : null);

// How a beat arrives: what its layer does (`x` in % of the frame, `blur` in px), and what lies over it, for the first `ms` of it.
const ARRIVALS = {
  hard_cut: null,
  cut_to_black: { ms: 180, veil: { color: '#000', frames: [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.85 }, { opacity: 0, offset: 1 }] } },
  flash_white: { ms: 260, veil: { color: '#fff', frames: [{ opacity: 0.95 }, { opacity: 0 }] } },
  whip_blur: { ms: 240, layer: [{ x: 22, blur: 26 }, { x: 0, blur: 0 }] },
  cross_dissolve: { ms: 450, layer: [{ opacity: 0 }, { opacity: 1 }] },
};
const ARRIVES = 'ease-out';

// The same as Web Animations keyframes, for the stage.
const kept = ({ offset, easing }) => ({ ...(offset === undefined ? {} : { offset }), ...(easing ? { easing } : {}) });
const each = (table, fn) => Object.fromEntries(Object.entries(table).map(([k, v]) => [k, v && fn(v)]));
export const motionOf = (beat) => { const m = moveOf(beat); return m && { frames: m.frames.map((f) => ({ transform: `translate3d(${f.x}%, ${f.y}%, 0) scale(${f.scale}) rotate(${f.turn}deg)`, ...kept(f) })), easing: m.easing }; };
export const TRANSITION = each(ARRIVALS, ({ layer, ...arrival }) => ({ ...arrival, ...(layer ? { easing: ARRIVES, layer: layer.map((f) => (f.x === undefined ? f : { transform: `translate3d(${f.x}%,0,0)`, filter: `blur(${f.blur}px)` })) } : {}) }));

// ---- the same tables read at a moment, for a frame of the saved video ----------------------------------
const CURVES = { linear: null, 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1] };
export const eased = (name = 'linear', p = 0) => {
  const curve = name in CURVES ? CURVES[name] : /^cubic-bezier\((.*)\)$/.exec(name)[1].split(',').map(Number);
  if (!curve || p <= 0 || p >= 1) return Math.min(1, Math.max(0, p));
  const [x1, y1, x2, y2] = curve;
  const on = (a, b, t) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 24; i += 1) { const mid = (lo + hi) / 2; if (on(x1, x2, mid) < p) lo = mid; else hi = mid; }
  return on(y1, y2, (lo + hi) / 2);
};
const between = (frames, easing, p) => {
  const q = eased(easing, p);
  const all = frames.map((f, i) => ({ ...f, offset: f.offset ?? i / (frames.length - 1) }));
  const i = Math.max(0, all.findLastIndex((f, n) => n < all.length - 1 && f.offset <= q));
  const [a, b] = [all[i], all[i + 1]];
  const r = eased(a.easing, (q - a.offset) / (b.offset - a.offset));
  return Object.fromEntries(Object.keys(a).filter((k) => typeof a[k] === 'number' && k !== 'offset').map((k) => [k, r === 1 ? b[k] : a[k] + (b[k] - a[k]) * r]));
};
// Where a still is, `p` of the way through its beat. → { scale, x, y, turn }
export const moveAt = (beat, p) => { const { frames, easing } = moveOf(beat); return between(frames, easing, p); };
// How a beat looks `ms` after it came. → { x, blur, opacity, veil: { color, opacity }|null }
export const arrivalAt = (transition, ms) => {
  const a = ARRIVALS[transition];
  const over = { x: 0, blur: 0, opacity: 1, veil: null };
  if (!a || ms >= a.ms) return over;
  return { ...over, ...(a.layer ? between(a.layer, ARRIVES, ms / a.ms) : {}), ...(a.veil ? { veil: { color: a.veil.color, ...between(a.veil.frames, 'linear', ms / a.ms) } } : {}) };
};
// Which segment is on at `t` ms, and which was before it. → { segment, before, offset }
export const segmentAt = ({ segments }, t) => {
  const i = Math.max(0, segments.findLastIndex((s) => s.start <= t));
  return { segment: segments[i], before: segments[i - 1] || null, offset: t - segments[i].start };
};

// THE GALLERY: the same stills as a scroll, laid out from the cut itself. A hook, a hero or a
// contrast stands large, a silence small in empty space, two fast beats in a row stand side by side.
// → [{ phase, rows: [{ size: 'large'|'middle'|'small'|'pair', beats }] }]
const FAST_MS = 1000;
const LARGE = ['hook', 'hero_concept', 'contrast_hit', 'cliffhanger'];
export const galleryOf = (reel) => reel.colorArc.map((phase) => {
  const beats = reel.beats.filter((b) => b.phaseId === phase.id);
  const rows = [];
  for (let i = 0; i < beats.length; i += 1) {
    const [a, b] = [beats[i], beats[i + 1]];
    if (b && a.durationMs <= FAST_MS && b.durationMs <= FAST_MS) { rows.push({ size: 'pair', beats: [a, b] }); i += 1; } else rows.push({ size: a.role === 'silence_hold' ? 'small' : LARGE.includes(a.role) ? 'large' : 'middle', beats: [a] });
  }
  return { phase, rows };
}).filter((x) => x.rows.length);
