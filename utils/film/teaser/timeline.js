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

// How a still moves over its beat, as Web Animations keyframes. Every move starts scaled up enough
// that no edge of the picture shows.
const T = (scale, x = 0, y = 0, turn = 0) => `translate3d(${x}%, ${y}%, 0) scale(${scale}) rotate(${turn}deg)`;
export const MOTION = {
  slow_push_in: { frames: [{ transform: T(1.02) }, { transform: T(1.14) }], easing: 'linear' },
  slow_pull_out: { frames: [{ transform: T(1.16) }, { transform: T(1.02) }], easing: 'linear' },
  pan_left: { frames: [{ transform: T(1.14, 5) }, { transform: T(1.14, -5) }], easing: 'linear' },
  pan_right: { frames: [{ transform: T(1.14, -5) }, { transform: T(1.14, 5) }], easing: 'linear' },
  snap_zoom: { frames: [{ transform: T(1), offset: 0, easing: 'linear' }, { transform: T(1.02), offset: 0.3, easing: 'cubic-bezier(.2,.9,.2,1)' }, { transform: T(1.34), offset: 0.46, easing: 'linear' }, { transform: T(1.38), offset: 1 }], easing: 'linear' },
  handheld_drift: { frames: [{ transform: T(1.1, 0, 0, 0) }, { transform: T(1.1, -1.4, 0.8, -0.35) }, { transform: T(1.11, 1.1, -0.7, 0.3) }, { transform: T(1.11, -0.6, -1.2, -0.2) }, { transform: T(1.12, 0.9, 0.6, 0.25) }], easing: 'ease-in-out' },
  static_hold: { frames: [{ transform: T(1) }, { transform: T(1) }], easing: 'linear' },
};

// How a beat arrives: what its layer does, and what lies over it, for the first `ms` of it.
export const TRANSITION = {
  hard_cut: null,
  cut_to_black: { ms: 180, veil: { color: '#000', frames: [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.85 }, { opacity: 0, offset: 1 }] } },
  flash_white: { ms: 260, veil: { color: '#fff', frames: [{ opacity: 0.95 }, { opacity: 0 }] } },
  whip_blur: { ms: 240, layer: [{ transform: 'translate3d(22%,0,0)', filter: 'blur(26px)' }, { transform: 'translate3d(0,0,0)', filter: 'blur(0px)' }] },
  cross_dissolve: { ms: 450, layer: [{ opacity: 0 }, { opacity: 1 }], over: true },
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
