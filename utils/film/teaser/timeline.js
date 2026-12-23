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

// How a still moves over its beat: { scale, x and y in % of the frame, turn in degrees }, and where in
// the beat (`offset`, else evenly spread). Every move starts scaled up enough that no edge shows.
const at = (scale, x = 0, y = 0, turn = 0, more = {}) => ({ scale, x, y, turn, ...more });
const MOVES = {
  slow_push_in: { frames: [at(1.02), at(1.14)] },
  slow_pull_out: { frames: [at(1.16), at(1.02)] },
  pan_left: { frames: [at(1.14, 5), at(1.14, -5)] },
  pan_right: { frames: [at(1.14, -5), at(1.14, 5)] },
  snap_zoom: { frames: [at(1, 0, 0, 0, { offset: 0, easing: 'linear' }), at(1.02, 0, 0, 0, { offset: 0.3, easing: 'cubic-bezier(.2,.9,.2,1)' }), at(1.34, 0, 0, 0, { offset: 0.46, easing: 'linear' }), at(1.38, 0, 0, 0, { offset: 1 })] },
  handheld_drift: { frames: [at(1.1), at(1.1, -1.4, 0.8, -0.35), at(1.11, 1.1, -0.7, 0.3), at(1.11, -0.6, -1.2, -0.2), at(1.12, 0.9, 0.6, 0.25)], easing: 'ease-in-out' },
  static_hold: { frames: [at(1), at(1)] },
};

// How a beat arrives: what its layer does (`x` in % of the frame, `blur` in px), and what lies over it, for the first `ms` of it.
const ARRIVALS = {
  hard_cut: null,
  cut_to_black: { ms: 180, veil: { color: '#000', frames: [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.85 }, { opacity: 0, offset: 1 }] } },
  flash_white: { ms: 260, veil: { color: '#fff', frames: [{ opacity: 0.95 }, { opacity: 0 }] } },
  whip_blur: { ms: 240, layer: [{ x: 22, blur: 26 }, { x: 0, blur: 0 }] },
  cross_dissolve: { ms: 450, layer: [{ opacity: 0 }, { opacity: 1 }] },
};
const ARRIVES = 'ease-out';

// The same tables as Web Animations keyframes, for the stage.
const kept = ({ offset, easing }) => ({ ...(offset === undefined ? {} : { offset }), ...(easing ? { easing } : {}) });
const each = (table, fn) => Object.fromEntries(Object.entries(table).map(([k, v]) => [k, v && fn(v)]));
export const MOTION = each(MOVES, ({ frames, easing = 'linear' }) => ({ frames: frames.map((f) => ({ transform: `translate3d(${f.x}%, ${f.y}%, 0) scale(${f.scale}) rotate(${f.turn}deg)`, ...kept(f) })), easing }));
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
export const moveAt = (motion, p) => between(MOVES[motion].frames, MOVES[motion].easing, p);
// How a beat looks `ms` after it came. → { x, blur, opacity, veil: { color, opacity }|null }
export const arrivalAt = (transition, ms) => {
  const a = ARRIVALS[transition];
  const still = { x: 0, blur: 0, opacity: 1, veil: null };
  if (!a || ms >= a.ms) return still;
  return { ...still, ...(a.layer ? between(a.layer, ARRIVES, ms / a.ms) : {}), ...(a.veil ? { veil: { color: a.veil.color, ...between(a.veil.frames, 'linear', ms / a.ms) } } : {}) };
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
