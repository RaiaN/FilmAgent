import { CHARACTER, MOVES, PALETTE, PRESETS, normalizeScene } from './format';
import { SENSOR_W, SIGHT_HEIGHT, blockerOf, insideBox, poseAt, ratioOf, seen } from './geometry';

// SCENE BUILD — a FilmJam layout made in passes, each adding one layer to the layout as it stands:
//   place    the set, the people and the big things where they start, and who rides or pushes what
//   moves    the shot's text cut into beats, and every walk per beat
//   cameras  one camera for each run of beats, said as who it watches and how, never as metres
// A pass's answer is a list of steps in plan metres (x east, y north) that say where things are and
// what they look at; code works out every facing, turn, opening and camera position. Each builder
// returns the layout and its problems, { why, ...facts }: the caller words them.

const POST = 0.6; // m: each side of an opening
const SMALL = 0.4; // m: a thing smaller than this across is held, not placed
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const key = (v) => clean(v).normalize('NFC').toLowerCase();
const pt = (v) => Array.isArray(v) && v.length === 2 && num(v[0]) && num(v[1]);
const round = (v) => Math.round(v * 100) / 100 || 0;
const RAD = Math.PI / 180;
const compass = (from, to) => ((Math.atan2(to.x - from.x, to.y - from.y) / RAD) + 360) % 360;
// a block whose w runs along the compass direction c faces c − 90 (its front to the right of the run)
const alongFacing = (c) => (c - 90 + 360) % 360;
const frontToward = (facing, at, target) => ((Math.sin(facing * RAD) * (target.x - at.x) + Math.cos(facing * RAD) * (target.y - at.y)) >= 0 ? facing : (facing + 180) % 360);
const listOf = (v) => (Array.isArray(v) ? v.filter((s) => s && typeof s === 'object') : []);

// ids unique within a layout
const ids = (elements) => {
  const used = new Set(elements.map((e) => e.id));
  return (v) => {
    const base = key(v).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'el';
    let id = base; let n = 2;
    while (used.has(id)) { id = `${base}-${n}`; n += 1; }
    used.add(id);
    return id;
  };
};

// a point, or where something named stands
const finder = (spots, bad) => (v, s, field) => {
  if (pt(v)) return { x: v[0], y: v[1] };
  const hit = typeof v === 'string' && spots.get(key(v));
  if (!hit) bad('not-a-point', s, { field });
  return hit || null;
};
const spotsOf = (elements) => new Map(elements.filter((e) => e.type !== 'camera').map((e) => [key(e.name), { x: e.x, y: e.y }]));
const problemOf = (problems) => (why, s, more = {}) => problems.push({ why, step: clean(s?.do), about: clean(s?.name || ''), ...more });
// the set piece a point stands inside, or null
const pieceAt = (norm, p) => norm.elements.find((e) => e.type === 'set' && e.w > 0 && e.d > 0 && insideBox(p, e).inside) || null;
// whether the straight way from a to b crosses a set piece, low or high
const crosses = (piece, a, b) => Boolean(blockerOf({ elements: [{ ...piece, h: SIGHT_HEIGHT }] }, a, b));

// ── PASS 1: PLACE ───────────────────────────────────────────────────────────────────────────────────
// steps: block | row | opening | prop | person. `cast` is who and what of the film may stand in it
// ({ name, kind: character|prop, plate? }): a person or prop named as the cast names it gets its
// plate; anyone or anything else stands as itself. A prop "with" a person rides, or is pushed, with
// them and starts where they stand. The layout on the board stays: a step for something already on
// it is passed over, unless the director's note asks for changes (`edit`); then a step for it puts it
// anew, keeping its colour, plate and moves, and remove takes it off. Nobody and nothing stands
// inside a piece of the set.
export const buildPlace = ({ steps, cast = [], scene = null, title = '', seconds, edit = false }) => {
  const problems = [];
  const bad = problemOf(problems);
  const before = scene ? [...scene.elements] : [];
  const has = new Set(before.filter((e) => e.type !== 'camera').map((e) => key(e.name)));
  const all = listOf(steps);
  const removes = all.filter((s) => s.do === 'remove');
  if (removes.length && !edit) bad('needs-note', removes[0]);
  const gone = new Set(edit ? removes.map((s) => key(s.name)) : []);
  removes.forEach((s) => { if (edit && !has.has(key(s.name))) bad('not-on-layout', s, { name: clean(s.name) }); });
  const list = all.filter((s) => s.do !== 'remove' && (edit || !has.has(key(s.name))));
  const anew = new Set(list.map((s) => key(s.name)).filter((n) => has.has(n)));
  const kept = before.filter((e) => e.type === 'camera' || (!gone.has(key(e.name)) && !anew.has(key(e.name))));
  // what is put anew keeps its id, colour, plate, moves and rider
  const olds = before.filter((e) => anew.has(key(e.name)));
  const slug = ids(kept);
  const idFor = (name) => { const k = olds.findIndex((e) => key(e.name) === key(name)); return k >= 0 ? olds.splice(k, 1)[0] : null; };
  const spots = spotsOf(kept);
  list.forEach((s) => { if (clean(s.name) && pt(s.at)) spots.set(key(s.name), { x: s.at[0], y: s.at[1] }); });
  list.filter((s) => s.do === 'row').forEach((s) => { if (clean(s.name) && pt(s.from) && pt(s.to)) spots.set(key(s.name), { x: (s.from[0] + s.to[0]) / 2, y: (s.from[1] + s.to[1]) / 2 }); });
  const where = finder(spots, bad);
  const castOf = (s, kind) => cast.find((c) => c.kind === kind && key(c.name) === key(s.name));
  const sized = (s) => {
    const preset = PRESETS[key(s.kind)] ? key(s.kind) : null;
    if (!preset && !(num(s.w) && num(s.d) && num(s.h) && s.w > 0 && s.d > 0 && s.h > 0)) { bad('needs-size', s, { kinds: Object.keys(PRESETS).join(', ') }); return null; }
    return preset ? { preset } : { w: s.w, d: s.d, h: s.h };
  };
  const block = (s, type) => {
    if (!clean(s.name) || !pt(s.at)) { bad('needs-fields', s); return null; }
    const size = sized(s);
    if (!size) return null;
    const at = { x: s.at[0], y: s.at[1] };
    let facing = 0;
    if (s.faces !== undefined) { const t = where(s.faces, s, 'faces'); if (!t) return null; facing = round(compass(at, t)); }
    return { id: slug(s.name), type, name: clean(s.name), x: at.x, y: at.y, facing, ...size };
  };
  const made = [];
  const riders = [];
  list.forEach((s) => {
    if (s.do === 'block') { const e = block(s, 'set'); if (e) made.push(e); return; }
    if (s.do === 'row') {
      // from and to are the ends of its centre line
      if (!clean(s.name) || !pt(s.from) || !pt(s.to) || !(num(s.d) && num(s.h) && s.d > 0 && s.h > 0)) { bad('needs-fields', s); return; }
      const a = { x: s.from[0], y: s.from[1] }; const b = { x: s.to[0], y: s.to[1] };
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length <= 0) { bad('same-point', s); return; }
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      let facing = alongFacing(compass(a, b));
      if (s.faces !== undefined) { const t = where(s.faces, s, 'faces'); if (!t) return; facing = frontToward(facing, mid, t); }
      made.push({ id: slug(s.name), type: 'set', name: clean(s.name), x: round(mid.x), y: round(mid.y), facing: round(facing), w: round(length), d: s.d, h: s.h });
      return;
    }
    if (s.do === 'opening') {
      if (!clean(s.name) || !pt(s.at) || !(num(s.width) && num(s.h) && s.width > 0 && s.h > 0)) { bad('needs-fields', s); return; }
      const at = { x: s.at[0], y: s.at[1] };
      const t = where(s.toward, s, 'toward');
      if (!t) return;
      const run = compass(at, t);
      // the two sides stand either side of the way through, across it
      const across = (run + 90) * RAD;
      const off = s.width / 2 + POST / 2;
      [-1, 1].forEach((side) => made.push({ id: slug(s.name), type: 'set', name: clean(s.name), x: round(at.x + Math.sin(across) * off * side), y: round(at.y + Math.cos(across) * off * side), facing: round(alongFacing(run)), w: POST, d: POST, h: s.h }));
      return;
    }
    if (s.do === 'prop') {
      const c = castOf(s, 'prop');
      const e = block({ ...s, name: c ? c.name : s.name, ...(s.with !== undefined && !pt(s.at) ? { at: [0, 0] } : {}) }, 'prop');
      if (!e) return;
      const z = e.preset ? PRESETS[e.preset] : e;
      if (Math.max(z.w, z.d) < SMALL) { bad('too-small', s, { name: e.name }); return; }
      if (c?.plate) e.plate = c.plate;
      made.push(e);
      if (s.with !== undefined) riders.push({ s, e });
      return;
    }
    if (s.do === 'person') {
      if (!clean(s.name) || !pt(s.at)) { bad('needs-fields', s); return; }
      const c = castOf(s, 'character');
      const at = { x: s.at[0], y: s.at[1] };
      const t = where(s.faces, s, 'faces');
      if (!t) return;
      made.push({ id: slug(s.name), type: 'character', name: c ? c.name : clean(s.name), x: at.x, y: at.y, facing: round(compass(at, t)), moves: [], ...(c?.plate ? { plate: c.plate } : {}) });
      return;
    }
    bad('unknown-step', s);
  });
  // what is put anew takes the place of what it was
  made.forEach((e) => {
    const old = idFor(e.name);
    if (!old) return;
    e.id = old.id;
    if (old.color) e.color = old.color;
    if (old.plate && !e.plate) e.plate = old.plate;
    if (e.type === 'character') e.moves = old.moves || [];
    if (old.with && e.type === 'prop' && !riders.some((r) => r.e === e)) Object.assign(e, { with: old.with });
  });
  // what was taken off is no one's ride any more
  const elements = [...kept, ...made].map((e) => (e.with && !kept.concat(made).some((o) => o.id === e.with) ? (({ with: _gone, ...rest }) => rest)(e) : e));
  // a thing that goes with someone starts where they stand
  riders.forEach(({ s, e }) => {
    const p = elements.find((x) => x.type === 'character' && key(x.name) === key(s.with));
    if (!p) { bad('bad-with', s, { name: e.name, with: clean(s.with) }); return; }
    Object.assign(e, { with: p.id, x: p.x, y: p.y, facing: p.facing });
  });
  // colours: each new person and prop one no one has yet; each new set piece one no person or prop
  // has, the two sides of an opening the same; grey once the palette runs out
  const taken = new Set(elements.map((e) => e.color).filter(Boolean));
  const free = () => { const c = PALETTE.find((x) => !taken.has(x) && x !== 'grey' && x !== 'white'); if (c) taken.add(c); return c || 'grey'; };
  made.filter((e) => e.type !== 'set' && !e.color).forEach((e) => { e.color = free(); });
  const byName = new Map(made.filter((e) => e.type === 'set' && e.color).map((e) => [key(e.name), e.color]));
  made.filter((e) => e.type === 'set' && !e.color).forEach((e) => { if (!byName.has(key(e.name))) byName.set(key(e.name), free()); e.color = byName.get(key(e.name)); });
  const next = { title: scene?.title ?? title, ...(scene?.ratio ? { ratio: scene.ratio } : {}), ...(num(seconds) ? { seconds } : num(scene?.seconds) ? { seconds: scene.seconds } : {}), ...(scene?.beats ? { beats: scene.beats } : {}), elements };
  // nobody and nothing stands inside a piece of the set
  const norm = normalizeScene(next);
  made.filter((e) => e.type !== 'set' && !e.with).forEach((e) => {
    const piece = pieceAt(norm, e);
    if (piece) problems.push({ why: 'inside', step: e.type === 'character' ? 'person' : 'prop', about: e.name, name: e.name, piece: piece.name });
  });
  return { scene: next, problems };
};

// ── PASS 2: MOVES ───────────────────────────────────────────────────────────────────────────────────
// answer: { beats: [{ text, seconds }], steps: [walk] }. The beats, joined, are the shot's text word
// for word, and their seconds add up to the shot's. walk: { beat, name, to, action } moves a person;
// nobody walks into or through a piece of the set. The board stays: beats already cut are kept, and
// so is everyone's walk, unless the director's note asks for changes (`edit`). Then the beats may be
// cut anew, and a person the answer walks has their walks replaced; when the beats change, everyone
// who walks walks again, and the cameras covering the old beats go.
const words = (t) => clean(t).normalize('NFC');
const SECONDS_SLACK = 0.5;
export const buildMoves = ({ answer, text, seconds, scene, edit = false }) => {
  const problems = [];
  const bad = problemOf(problems);
  const beats = listOf(answer?.beats).map((b, i) => ({ n: i + 1, text: clean(b.text), seconds: num(b.seconds) ? b.seconds : NaN }));
  if (!beats.length) bad('no-beats', {});
  else {
    if (words(beats.map((b) => b.text).join(' ')) !== words(text)) bad('beats-not-text', {});
    if (beats.some((b) => !(b.seconds > 0))) bad('beat-seconds', {});
    else if (num(seconds) && Math.abs(beats.reduce((n, b) => n + b.seconds, 0) - seconds) > SECONDS_SLACK) bad('beats-add-up', {}, { seconds: String(seconds), sum: String(round(beats.reduce((n, b) => n + b.seconds, 0))) });
  }
  const had = scene.beats || [];
  const recut = had.length > 0 && had.map((b) => words(b.text)).join('\n') !== beats.map((b) => words(b.text)).join('\n');
  if (recut && !edit) bad('beats-kept', {});
  const steps = listOf(answer?.steps);
  steps.forEach((s) => { if (s.do !== 'walk') bad('unknown-step', s); });
  const walks = steps.filter((s) => s.do === 'walk');
  const walked = new Set(walks.map((s) => key(s.name)));
  // who walks anew: anyone with no walk yet, and with a note anyone the answer walks
  const anew = (e) => !(e.moves || []).length || (edit && walked.has(key(e.name)));
  scene.elements.filter((e) => e.type === 'character' && (e.moves || []).length && !walked.has(key(e.name))).forEach((e) => { if (recut && edit) bad('walk-again', {}, { name: e.name }); });
  const dropped = recut ? scene.elements.filter((e) => e.type === 'camera' && Array.isArray(e.beats)).map((c) => c.name) : [];
  const elements = scene.elements.filter((e) => !(e.type === 'camera' && dropped.includes(e.name))).map((e) => (e.type === 'character' && anew(e) ? { ...e, moves: [], anew: true } : e));
  const where = finder(spotsOf(elements), bad);
  const person = (name) => elements.find((e) => e.type === 'character' && key(e.name) === key(name));
  walks.forEach((s) => {
    const p = person(s.name);
    if (!p) { bad('not-placed', s, { name: clean(s.name) }); return; }
    if (!p.anew) return;
    if (!beats.some((b) => b.n === s.beat)) { bad('not-a-beat', s, { name: clean(s.name) }); return; }
    const to = where(s.to, s, 'to');
    if (!to) return;
    if (!clean(s.action)) { bad('needs-fields', s); return; }
    p.moves.push({ step: p.moves.length + 1, x: round(to.x), y: round(to.y), action: clean(s.action), beat: s.beat });
  });
  // a person's new moves in beat order: the steps of one beat in the order given
  const fresh = elements.filter((e) => e.anew);
  fresh.forEach((e) => { e.moves = [...e.moves].sort((a, b) => a.beat - b.beat).map((m, i) => ({ ...m, step: i + 1 })); delete e.anew; });
  // nobody walks into or through a piece of the set
  const next = linkShots({ ...scene, ...(beats.length ? { beats } : {}), elements });
  const norm = normalizeScene(next);
  fresh.forEach((p) => {
    let from = { x: p.x, y: p.y };
    p.moves.some((m) => {
      const piece = pieceAt(norm, m) || norm.elements.find((e) => e.type === 'set' && e.w > 0 && e.d > 0 && !insideBox(from, e).inside && crosses(e, from, m));
      if (piece) problems.push({ why: 'walks-through', step: 'walk', about: p.name, name: p.name, piece: piece.name, beat: String(m.beat) });
      from = m;
      return Boolean(piece);
    });
  });
  return { scene: next, problems, dropped };
};

// ── PASS 3: CAMERAS ─────────────────────────────────────────────────────────────────────────────────
// answer: { cameras: [{ name, beats, watches, size, side, height, lens, move, push? }] }. A camera
// covers a run of beats; together they cover every beat once, in order. It is said as a crew says it:
// the one person it watches, how big they are in frame, from which side of them, how high, which
// lens, and how it moves. Code finds where it stands: far enough for that size on that lens, on that
// side of them as they face (or as they travel), looking at them; a pan turns with them, a track
// travels with them, a push closes in. The cameras layer is made new; the cut follows the beats.
export const SIZES = { wide: 0.3, full: 0.8, medium: 1.6, close: 2.6 };
export const SIDES = { front: 0, 'front-right': 45, right: 90, 'back-right': 135, back: 180, 'back-left': 225, left: 270, 'front-left': 315 };
const TRAVELS = 0.3; // m: less than this between start and end is standing still

// a person's path through a run of beats: where they are as the first beat starts, and every move in it
const spanOf = (person, beats) => {
  const moves = person.moves || [];
  const before = moves.filter((m) => m.beat < beats[0]);
  const during = moves.filter((m) => beats.includes(m.beat));
  const a = before.length ? before[before.length - 1] : person;
  const b = during.length ? during[during.length - 1] : a;
  return { from: { x: a.x, y: a.y }, to: { x: b.x, y: b.y }, during };
};

// every move belongs to the camera that covers its beat
const linkShots = (scene) => {
  const cams = scene.elements.filter((e) => e.type === 'camera' && Array.isArray(e.beats));
  const first = cams.reduce((a, c) => (!a || c.order < a.order ? c : a), null);
  return { ...scene, elements: scene.elements.map((e) => (e.type !== 'character' ? e : { ...e, moves: (e.moves || []).map((m) => {
    if (!num(m.beat)) return m;
    const cam = cams.find((c) => c.beats.includes(m.beat));
    const { shot: _old, ...rest } = m;
    return cam && cam !== first ? { ...rest, shot: cam.id } : rest;
  }) })) };
};

export const buildCameras = ({ answer, scene, edit = false }) => {
  const problems = [];
  const bad = problemOf(problems);
  const beats = scene.beats || [];
  const order = beats.map((b) => b.n);
  const ratio = ratioOf(scene.ratio);
  const people = scene.elements.filter((e) => e.type === 'character');
  const board = scene.elements.filter((e) => e.type === 'camera');
  const named = (n) => board.find((c) => key(c.name) === key(n));
  // what comes off: only with a note
  const removes = Array.isArray(answer?.remove) ? answer.remove.map(clean).filter(Boolean) : [];
  if (removes.length && !edit) bad('needs-note', { do: 'remove', name: removes[0] });
  removes.forEach((n) => { if (edit && !named(n)) bad('not-on-layout', { do: 'remove', name: n }, { name: n }); });
  const gone = new Set(edit ? removes.map(key) : []);
  const used = new Set(board.map((c) => c.id));
  const newId = () => { let n = 1; while (used.has(`cam${n}`)) n += 1; used.add(`cam${n}`); return `cam${n}`; };
  const solved = new Map(); // the board camera's id, or a new one → the camera it becomes
  listOf(answer?.cameras).forEach((c, i) => {
    const s = { do: 'camera', name: clean(c.name) || String(i + 1) };
    const run = Array.isArray(c.beats) ? c.beats.filter((n) => order.includes(n)) : [];
    const was = clean(c.name) ? named(c.name) : null;
    if (was && gone.has(key(was.name))) return;
    // a camera on the board stays; with no beats yet it takes the beats it is given, where it stands;
    // with a note it may be set anew from what it watches
    if (was && Array.isArray(was.beats) && !edit) return;
    if (was && (!edit || c.watches === undefined)) {
      if (!run.length) { bad('bad-camera', s, { sizes: Object.keys(SIZES).join(', '), sides: Object.keys(SIDES).join(', '), moves: MOVES.join(', ') }); return; }
      solved.set(was.id, { ...was, beats: run });
      return;
    }
    const subject = people.find((e) => key(e.name) === key(c.watches));
    if (!subject) { bad('not-placed', s, { name: clean(c.watches) }); return; }
    const ok = clean(c.name) && run.length && c.size in SIZES && c.side in SIDES && MOVES.includes(c.move)
      && num(c.lens) && c.lens >= 8 && c.lens <= 800 && num(c.height) && c.height > 0 && (c.move !== 'push' || (num(c.push) && c.push > 0));
    if (!ok) { bad('bad-camera', s, { sizes: Object.keys(SIZES).join(', '), sides: Object.keys(SIDES).join(', '), moves: MOVES.join(', ') }); return; }
    const { from, to } = spanOf(subject, run);
    const travels = Math.hypot(to.x - from.x, to.y - from.y) > TRAVELS;
    // which way they face: their way of travel when they travel, else the way they stand
    const facing = travels ? compass(from, to) : (subject.facing || 0);
    // a size is how much of a person's height fills the frame's height
    const distance = (CHARACTER.height * c.lens) / (SIZES[c.size] * (SENSOR_W / ratio));
    const bearing = (facing + SIDES[c.side]) * RAD;
    const off = { x: Math.sin(bearing) * distance, y: Math.cos(bearing) * distance };
    // a static camera or a pan watches from beside the middle of their way; a track keeps beside them;
    // a push starts that far back and closes in
    const centre = c.move === 'track' || !travels ? from : { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const back = c.move === 'push' ? c.push : 0;
    const at = { x: centre.x + off.x + Math.sin(bearing) * back, y: centre.y + off.y + Math.cos(bearing) * back };
    const looks = c.move === 'pan' || c.move === 'track' ? from : centre;
    const id = was ? was.id : newId();
    solved.set(id, {
      id, type: 'camera', name: clean(c.name), x: round(at.x), y: round(at.y), facing: round(compass(at, looks)),
      lens: c.lens, height: c.height, move: c.move, beats: run, watches: subject.id,
      ...(c.move === 'push' ? { push: c.push } : {}),
      ...(c.move === 'pan' ? { panTo: round(compass(at, to)) } : {}),
      ...(c.move === 'track' ? { path: [{ x: round(to.x + off.x), y: round(to.y + off.y) }] } : {}),
    });
  });
  // the cut: every camera in the order of the beats it covers; together they cover every beat once
  const cams = board.filter((c) => !gone.has(key(c.name))).map((c) => solved.get(c.id) || c);
  solved.forEach((c, id) => { if (!board.some((b) => b.id === id)) cams.push(c); });
  const first = (c) => (Array.isArray(c.beats) && c.beats.length ? c.beats[0] : Infinity);
  cams.sort((a, b) => first(a) - first(b));
  cams.filter((c) => !(Array.isArray(c.beats) && c.beats.length)).forEach((c) => bad('camera-no-beats', { do: 'camera', name: c.name }));
  const covered = cams.flatMap((c) => (Array.isArray(c.beats) ? c.beats : []));
  if (covered.join(',') !== order.join(',')) bad('beats-once', {}, { beats: order.join(', ') });
  const next = linkShots({ ...scene, elements: [...scene.elements.filter((e) => e.type !== 'camera'), ...cams.map((c, k) => ({ ...c, order: k + 1 }))] });
  return { scene: next, problems: problems.length ? problems : cameraProblems(next) };
};

// ── CHECKS ──────────────────────────────────────────────────────────────────────────────────────────
// Each camera, sampled along its move: standing inside a set piece, and whether the person it watches
// is in its frame and not hidden behind a set piece, at the start, the middle and the end of its beats.
const SAMPLES = [0, 0.5, 1];
export const cameraProblems = (scene) => {
  const norm = normalizeScene(scene);
  const out = [];
  norm.elements.filter((e) => e.type === 'camera' && Array.isArray(e.beats)).forEach((cam) => {
    const about = { step: 'camera', about: cam.name };
    const inside = SAMPLES.map((t) => { const p = poseAt(cam, t); return blockerOf(norm, p, p); }).find(Boolean);
    if (inside) { out.push({ why: 'camera-inside', ...about, piece: inside.name }); return; }
    const subject = norm.elements.find((e) => e.id === cam.watches);
    if (!subject) return;
    const { from, during } = spanOf(subject, cam.beats);
    const path = [from, ...during.map((m) => ({ x: m.x, y: m.y }))];
    const atT = (t) => {
      if (path.length < 2) return path[0];
      const seg = path.slice(1).map((q, k) => Math.hypot(q.x - path[k].x, q.y - path[k].y));
      let d = t * seg.reduce((a, b) => a + b, 0);
      for (let k = 0; k < seg.length; k += 1) { if (d <= seg[k] && seg[k] > 0) { const f = d / seg[k]; return { x: path[k].x + (path[k + 1].x - path[k].x) * f, y: path[k].y + (path[k + 1].y - path[k].y) * f }; } d -= seg[k]; }
      return path[path.length - 1];
    };
    const looks = SAMPLES.map((t) => {
      const p = poseAt(cam, t); const where = atT(t);
      return { t, inFrame: seen(norm, { ...subject, x: where.x, y: where.y }, p).inFrame, wall: blockerOf(norm, p, where) };
    });
    // when it loses them: seconds into the camera's run
    const when = (t) => String(Math.round(t * (cam.seconds || 0) * 10) / 10);
    const missed = looks.find((l) => !l.inFrame);
    if (missed) out.push({ why: 'out-of-frame', ...about, name: subject.name, at: when(missed.t), seconds: String(cam.seconds || 0) });
    const wall = looks.find((l) => l.inFrame && l.wall);
    if (wall) out.push({ why: 'hidden-behind', ...about, name: subject.name, piece: wall.wall.name });
  });
  return out;
};
