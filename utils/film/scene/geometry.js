// SCENE GEOMETRY: what each camera of a scene sees, computed, not guessed. Pure functions over a
// normalized scene (see format.js). The lens maths is the lens test's (tools/lens_test/blockout.py): a
// 36 mm full-frame sensor, horizontal field of view 2·atan(18 / f), the frame's height set by its ratio.
import { CHARACTER, camerasOf } from './format';
import { hydrateSkills, promptStepNow, promptsReady } from '../skills';

export const SENSOR_W = 36;
const NEAR = 0.1;
const RAD = Math.PI / 180;
export const ratioOf = (r) => (r === '21:9' ? 21 / 9 : 16 / 9);
export const hfovOf = (lens) => 2 * Math.atan(SENSOR_W / 2 / lens) / RAD;

// A camera at one moment: where it stands and which way it looks.
export const pose = (cam, phase = 'start') => {
  let { x, y } = cam;
  let facing = cam.facing || 0;
  if (phase === 'end') {
    if (cam.move === 'push') {
      const by = cam.push ?? 1.5;
      x += Math.sin(facing * RAD) * by; y += Math.cos(facing * RAD) * by;
    } else if (cam.move === 'pan') {
      facing = cam.panTo ?? facing + 30;
    } else if (cam.move === 'track') {
      const last = cam.path[cam.path.length - 1];
      x = last.x; y = last.y;
    }
  }
  return { x, y, z: cam.height, facing, lens: cam.lens, tilt: cam.tilt || 0 };
};

// A camera part-way through its shot, t from 0 (start) to 1 (end): its move shared out evenly.
export const poseAt = (cam, t) => {
  const a = pose(cam, 'start'); const b = pose(cam, 'end');
  return { ...a, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, facing: a.facing + (b.facing - a.facing) * t };
};

// A world point in a camera's view: depth along its axis and where it lands in the frame, u and v in
// −1…1 (left to right, bottom to top). Behind the camera, depth ≤ 0.
export const project = (p, ratio, pt) => {
  const yaw = p.facing * RAD;
  const tilt = p.tilt * RAD;
  const dx = pt.x - p.x; const dy = pt.y - p.y; const dz = (pt.z || 0) - p.z;
  const fwd = dx * Math.sin(yaw) + dy * Math.cos(yaw);
  const right = dx * Math.cos(yaw) - dy * Math.sin(yaw);
  const depth = fwd * Math.cos(tilt) - dz * Math.sin(tilt);
  const up = fwd * Math.sin(tilt) + dz * Math.cos(tilt);
  const halfW = SENSOR_W / 2; const halfH = halfW / ratioOf(ratio);
  return { depth, u: (p.lens * right / depth) / halfW, v: (p.lens * up / depth) / halfH, right, up };
};

const third = (u) => (u < -0.33 ? 'left' : u > 0.33 ? 'right' : 'centre');
const inside = (u, v) => u >= -1 && u <= 1 && v >= -1 && v <= 1;

// A person's size in frame, by how much of the frame height they fill.
export const shotSize = (frac) => {
  if (frac >= 3.2) return 'extreme close-up';
  if (frac >= 2.2) return 'close-up';
  if (frac >= 1.4) return 'medium shot';
  if (frac >= 0.95) return 'medium full shot';
  if (frac >= 0.4) return 'full shot';
  if (frac >= 0.12) return 'wide shot';
  return 'extreme wide shot';
};

// Where a character stands at the start of each shot: their moves happen in the shot they name, or
// the first shot, in step order.
export const placeAt = (scene, el, cam, phase) => {
  const cams = camerasOf(scene);
  if (!cams.length) return { x: el.x, y: el.y };
  const shotOf = (m) => m.shot || cams[0].id;
  const orderOf = (id) => cams.find((c) => c.id === id)?.order ?? cams[0].order;
  const done = (el.moves || []).filter((m) => orderOf(shotOf(m)) < cam.order || (phase === 'end' && shotOf(m) === cam.id));
  const last = done[done.length - 1];
  return last ? { x: last.x, y: last.y } : { x: el.x, y: el.y };
};

// Where any thing stands at the start or end of a camera's shot: a person by their moves, a prop that
// goes with someone (a bike they ride, a bag they carry) where that person is, anything else where it
// was placed.
export const thingAt = (scene, el, cam, phase) => {
  if (el.type === 'character') return placeAt(scene, el, cam, phase);
  const owner = el.with && scene.elements.find((o) => o.type === 'character' && o.id === el.with);
  return owner ? placeAt(scene, owner, cam, phase) : { x: el.x, y: el.y };
};

// One element as one camera sees it at one moment.
export const seen = (scene, el, p) => {
  const ratio = scene.ratio;
  if (el.type === 'character') {
    const feet = project(p, ratio, { x: el.x, y: el.y, z: 0 });
    const head = project(p, ratio, { x: el.x, y: el.y, z: CHARACTER.height });
    const mid = project(p, ratio, { x: el.x, y: el.y, z: CHARACTER.height * 0.6 });
    if (mid.depth <= NEAR) return { inFrame: false, behind: true, distance: Math.hypot(el.x - p.x, el.y - p.y) };
    const frac = (head.v - feet.v) / 2;
    const vertical = feet.v <= 1 && head.v >= -1;
    const horizontal = Math.abs(mid.u) <= 1 + (CHARACTER.radius * p.lens / mid.depth) / (SENSOR_W / 2);
    return { inFrame: vertical && horizontal, u: mid.u, where: third(mid.u), distance: mid.depth, size: shotSize(frac), frac };
  }
  return seenBox(scene, el, p);
};

// A set piece or prop as a camera sees it: its footprint cut to the part inside the view, so a long
// wall is placed and measured by the stretch of it in frame, not by its middle.
const seenBox = (scene, el, p) => {
  const yaw = p.facing * RAD; const turn = (el.facing || 0) * RAD;
  const hw = (el.w || 0) / 2; const hd = (el.d || 0) / 2;
  const cam = (sx, sy) => {
    const x = el.x + sx * Math.cos(turn) + sy * Math.sin(turn); const y = el.y - sx * Math.sin(turn) + sy * Math.cos(turn);
    const dx = x - p.x; const dy = y - p.y;
    return { r: dx * Math.cos(yaw) - dy * Math.sin(yaw), f: dx * Math.sin(yaw) + dy * Math.cos(yaw) };
  };
  const tan = SENSOR_W / 2 / p.lens;
  // the footprint, cut by the near plane and the two sides of the view (on the ground plane)
  const planes = [(q) => q.f - NEAR, (q) => q.f * tan - q.r, (q) => q.f * tan + q.r];
  const part = planes.reduce((poly, side) => {
    const out = [];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length]; const da = side(a); const db = side(b);
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push({ r: a.r + (b.r - a.r) * t, f: a.f + (b.f - a.f) * t }); }
    });
    return out;
  }, [cam(-hw, -hd), cam(hw, -hd), cam(hw, hd), cam(-hw, hd)]);
  const centre = cam(0, 0);
  if (part.length < 3) return { inFrame: false, behind: centre.f <= NEAR, distance: Math.max(0, centre.f) };
  const near = Math.min(...part.map((q) => q.f)); const far = Math.max(...part.map((q) => q.f));
  // up and down: some of its height inside the view at its farthest visible point
  const tanV = tan / ratioOf(scene.ratio); const z0 = el.z || 0; const z1 = z0 + (el.h || 0);
  const vertical = z0 <= p.z + far * tanV && z1 >= p.z - far * tanV;
  const us = part.map((q) => q.r / q.f / tan);
  const u = (Math.min(...us) + Math.max(...us)) / 2;
  return { inFrame: vertical, u, where: third(u), distance: near };
};

// How a move looks from one camera: where it starts and ends in frame, and whether it crosses the
// frame, comes toward the camera, goes away, enters or leaves.
export const moveSeen = (scene, from, to, p, pEnd = p) => {
  const a = seen(scene, { type: 'character', ...from }, p);
  const b = seen(scene, { type: 'character', ...to }, pEnd);
  const kinds = [];
  if (!a.inFrame && b.inFrame) kinds.push('enters frame');
  if (a.inFrame && !b.inFrame) kinds.push('leaves frame');
  if (a.inFrame && b.inFrame && a.where !== b.where) kinds.push('crosses frame');
  if (a.distance && b.distance && b.distance < a.distance * 0.75) kinds.push('approaches the camera');
  if (a.distance && b.distance && b.distance > a.distance * 1.33) kinds.push('moves away from the camera');
  return { from: a, to: b, kinds: kinds.length ? kinds : ['stays in place in frame'] };
};

// THE LENS TABLE: which description a focal length takes. The descriptions are the
// filmjam-previz file's lens steps; a bare number never goes to Seedance (the lens test: the number alone was
// ignored; the visible description held).
export const LENSES = [
  { max: 20, step: 'lens-ultra-wide' },
  { max: 30, step: 'lens-wide' },
  { max: 45, step: 'lens-moderately-wide' },
  { max: 65, step: 'lens-normal' },
  { max: 110, step: 'lens-short-telephoto' },
  { max: 180, step: 'lens-telephoto' },
  { max: Infinity, step: 'lens-long-telephoto' },
];
export const lensStep = (lens) => LENSES.find((l) => lens <= l.max).step;
const acrossWords = (lens) => `about ${Math.round(hfovOf(lens))}° across`;
// A lens as a prompt says it. The prompt files must have been read.
const lensText = (lens) => `${promptStepNow('filmjam-previz', lensStep(lens))} (${acrossWords(lens)})`;
// The same for a screen: until the prompt files are read it shows the angle alone, and asks for them.
let asked = false;
export const lensWords = (lens) => {
  if (promptsReady()) return lensText(lens);
  if (!asked) { asked = true; hydrateSkills().catch(() => { asked = false; }); }
  return acrossWords(lens);
};

// Every fact a shot's prompt needs, per camera in cut order: the camera, what is in frame at the start
// and at the end, and how each move in the shot reads from it.
export const shotFacts = (scene) => camerasOf(scene).map((cam) => {
  const start = pose(cam, 'start');
  const end = pose(cam, 'end');
  const things = scene.elements.filter((e) => e.type !== 'camera' && e.type !== 'note' && e.type !== 'light');
  const view = (p, phase) => things.map((el) => {
    const at = { ...el, ...thingAt(scene, el, cam, phase) };
    return { id: el.id, name: el.name, type: el.type, color: el.color, preset: el.preset, ...seen(scene, at, p) };
  }).filter((x) => x.inFrame).sort((a, b) => a.distance - b.distance);
  const moves = scene.elements.filter((e) => e.type === 'character').flatMap((el) => {
    const steps = (el.moves || []).filter((m) => (m.shot || camerasOf(scene)[0].id) === cam.id);
    let from = placeAt(scene, el, cam, 'start');
    // a moving camera sees each step from where it is by then: its move shares the shot with the steps
    return steps.map((m, i) => {
      const to = { x: m.x, y: m.y };
      const seenAs = moveSeen(scene, from, to, poseAt(cam, i / steps.length), poseAt(cam, (i + 1) / steps.length));
      const out = { id: el.id, name: el.name, color: el.color, step: m.step, action: m.action, ...seenAs };
      from = to;
      return out;
    });
  });
  return {
    camera: { ...cam, lensStep: lensStep(cam.lens) },
    start: view(start, 'start'),
    end: view(end, 'end'),
    moves,
  };
});

// What a thing is called in an animatic, in three fixed forms: a person is "<colour> figure", a thing
// with a preset is "<colour> <preset>", and any other thing goes by its own name, unchanged, with its
// colour after it. blockToken is the fixed form (none for a thing that goes by its name); blockMark
// is the words a prompt must carry for it.
export const blockToken = (x) => (x.type === 'character' ? `${x.color} figure` : x.preset ? `${x.color} ${x.preset}` : '');
export const blockName = (x) => (blockToken(x) ? `the ${blockToken(x)}` : `${String(x.name).trim()} (${x.color})`);
export const blockMark = (x) => blockToken(x) || String(x.name).trim();

const cameraMoveWords = (cam) => {
  if (cam.move === 'push') return `the camera pushes straight in about ${(cam.push ?? 1.5).toFixed(1)} m`;
  if (cam.move === 'pan') { const by = (cam.panTo ?? cam.facing + 30) - cam.facing; return `the camera pans ${by > 0 ? 'right' : 'left'} about ${Math.abs(Math.round(by))}°`; }
  if (cam.move === 'track') {
    const a = pose(cam, 'start'); const b = pose(cam, 'end'); const yaw = a.facing * RAD;
    const right = (b.x - a.x) * Math.cos(yaw) - (b.y - a.y) * Math.sin(yaw);
    const fwd = (b.x - a.x) * Math.sin(yaw) + (b.y - a.y) * Math.cos(yaw);
    const side = Math.abs(right) >= Math.abs(fwd) ? `sideways to the ${right > 0 ? 'right' : 'left'}` : fwd > 0 ? 'forward' : 'backward';
    return `the camera tracks ${side} about ${Math.round(Math.hypot(right, fwd))} m, facing the same way`;
  }
  return 'the camera does not move';
};
const placeWords = (x) => `${blockName(x)}${x.type === 'character' ? ` (${x.name})` : ''}: ${x.where === 'centre' ? 'centre of frame' : `${x.where} of frame`}, ${x.distance.toFixed(1)} m from the camera${x.size ? `, ${x.size}` : ''}`;

// A scene's facts as the lines its prompt is written from, shot by shot in cut order.
export const factsText = (facts) => facts.map((shot, i) => {
  const c = shot.camera;
  return [
    `SHOT ${i + 1}: ${c.seconds} s. Seen through ${lensText(c.lens)}, the camera ${c.height} m above the ground; ${cameraMoveWords(c)}.`,
    `At the start, in frame, nearest first: ${shot.start.map(placeWords).join('; ') || 'nothing'}.`,
    shot.moves.length ? `Moves in this shot, in order: ${shot.moves.map((m, k) => `${k + 1}. ${blockName({ ...m, type: 'character' })} (${m.name}) ${m.action}; from this camera it ${m.kinds.join(' and ')}${m.from.inFrame && m.to.inFrame ? `, from ${m.from.where} of frame to ${m.to.where} of frame` : ''}, ${m.from.distance.toFixed(1)} m → ${m.to.distance.toFixed(1)} m from the camera`).join('; ')}.` : 'Nobody moves in this shot.',
    `At the end, in frame, nearest first: ${shot.end.map(placeWords).join('; ') || 'nothing'}.`,
  ].join('\n');
}).join('\n\n');

// WHAT STANDS IN THE WAY: the first solid set piece the sight line from `from` to `to` crosses on the
// plan, or null. A piece lower than SIGHT_HEIGHT m is seen over. A camera or a person standing inside a
// piece is hidden by it, so that piece counts too.
export const SIGHT_HEIGHT = 1.2;
export const insideBox = (p, e) => {
  const turn = (e.facing || 0) * RAD; const dx = p.x - e.x; const dy = p.y - e.y;
  const u = dx * Math.cos(turn) - dy * Math.sin(turn); const v = dx * Math.sin(turn) + dy * Math.cos(turn);
  return { u, v, inside: Math.abs(u) <= e.w / 2 && Math.abs(v) <= e.d / 2 };
};
export const blockerOf = (scene, from, to) => scene.elements.filter((e) => e.type === 'set' && (e.h || 0) >= SIGHT_HEIGHT && e.w > 0 && e.d > 0).find((e) => {
  const a = insideBox(from, e); const b = insideBox(to, e);
  if (a.inside || b.inside) return true;
  // the sight line in the piece's own axes, clipped against its footprint
  let t0 = 0; let t1 = 1;
  const du = b.u - a.u; const dv = b.v - a.v;
  for (const [p, q] of [[-du, a.u + e.w / 2], [du, e.w / 2 - a.u], [-dv, a.v + e.d / 2], [dv, e.d / 2 - a.v]]) {
    if (p === 0) { if (q < 0) return false; } else {
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
      if (t0 > t1) return false;
    }
  }
  return true;
}) || null;
