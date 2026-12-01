// SCENE FRAMES: what a camera of a scene sees, drawn as solid grey-clay shapes in the elements'
// colours, in true perspective. No lines, labels or arrows: a frame shows layout and framing only.
//
// A small software renderer, not Blender: it needs nothing installed, draws in milliseconds inside the
// app, and projects through the very functions the prompt's facts come from (geometry.js), so a frame
// and its prompt cannot disagree. It returns SVG; the server rasterises it.
import { CHARACTER, PALETTE_RGB, camerasOf } from './format';
import { placeAt, pose, project, ratioOf } from './geometry';

const NEAR = 0.12;
const WIDTH = 1920;
const SKY = [200, 202, 206];
const GROUND = [118, 118, 116];
const LIGHT = (() => { const v = [-0.45, -0.35, 0.82]; const n = Math.hypot(...v); return v.map((x) => x / n); })();
const RAD = Math.PI / 180;

const depthOf = (p, pt) => {
  const yaw = p.facing * RAD; const tilt = p.tilt * RAD;
  const fwd = (pt.x - p.x) * Math.sin(yaw) + (pt.y - p.y) * Math.cos(yaw);
  return fwd * Math.cos(tilt) - ((pt.z || 0) - p.z) * Math.sin(tilt);
};

// A polygon cut to what lies in front of the camera (Sutherland–Hodgman against the near plane).
const clipNear = (p, poly) => {
  const out = [];
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i]; const b = poly[(i + 1) % poly.length];
    const da = depthOf(p, a) - NEAR; const db = depthOf(p, b) - NEAR;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: (a.z || 0) + ((b.z || 0) - (a.z || 0)) * t });
    }
  }
  return out;
};

// A projected polygon cut to a rectangle well beyond the frame: a face reaching toward the camera
// projects to coordinates millions of pixels out, which an SVG rasteriser drops.
const clipRect = (pts, x0, y0, x1, y1) => {
  const edges = [[(q) => q[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]],
    [(q) => q[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
    [(q) => q[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]],
    [(q) => q[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]]];
  return edges.reduce((poly, [inside, cut]) => {
    const out = [];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      if (inside(a)) out.push(a);
      if (inside(a) !== inside(b)) out.push(cut(a, b));
    });
    return out;
  }, pts);
};

const shade = (rgb, normal) => {
  const k = 0.5 + 0.5 * Math.max(0, normal[0] * LIGHT[0] + normal[1] * LIGHT[1] + normal[2] * LIGHT[2]);
  return `rgb(${rgb.map((c) => Math.round(c * k)).join(',')})`;
};

// The faces of a box standing on its footprint, turned by its facing.
const boxFaces = (el) => {
  const yaw = (el.facing || 0) * RAD;
  const corner = (sx, sy) => ({ x: el.x + sx * Math.cos(yaw) + sy * Math.sin(yaw), y: el.y - sx * Math.sin(yaw) + sy * Math.cos(yaw) });
  const hw = el.w / 2; const hd = el.d / 2; const z0 = el.z || 0; const z1 = z0 + el.h;
  const base = [corner(-hw, -hd), corner(hw, -hd), corner(hw, hd), corner(-hw, hd)];
  const faces = [{ pts: base.map((c) => ({ ...c, z: z1 })), n: [0, 0, 1] }];
  for (let i = 0; i < 4; i += 1) {
    const a = base[i]; const b = base[(i + 1) % 4];
    const nx = b.y - a.y; const ny = -(b.x - a.x); const len = Math.hypot(nx, ny) || 1;
    faces.push({ pts: [{ ...a, z: z0 }, { ...b, z: z0 }, { ...b, z: z1 }, { ...a, z: z1 }], n: [nx / len, ny / len, 0] });
  }
  return faces;
};

// A person: a 12-sided body and a head.
const personFaces = (at) => {
  const faces = [];
  const r = CHARACTER.radius; const top = CHARACTER.height - CHARACTER.head * 2;
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * 2 * Math.PI; const b = ((i + 1) / 12) * 2 * Math.PI; const m = (a + b) / 2;
    const pa = { x: at.x + r * Math.sin(a), y: at.y + r * Math.cos(a) };
    const pb = { x: at.x + r * Math.sin(b), y: at.y + r * Math.cos(b) };
    faces.push({ pts: [{ ...pa, z: 0 }, { ...pb, z: 0 }, { ...pb, z: top }, { ...pa, z: top }], n: [Math.sin(m), Math.cos(m), 0] });
  }
  return faces;
};

// The frame one camera sees at one moment, as SVG. `places` gives each character's position then.
export const frameSvg = (scene, cam, phase, places) => {
  const ratio = ratioOf(scene.ratio);
  const W = WIDTH; const H = Math.round(WIDTH / ratio);
  const p = pose(cam, phase);
  const px = (q) => { const s = project(p, scene.ratio, q); return [((s.u + 1) / 2) * W, ((1 - s.v) / 2) * H]; };
  const polys = [];
  const add = (pts, fill, kind = 'face') => {
    const clipped = clipNear(p, pts);
    if (clipped.length < 3) return;
    const depth = Math.max(...clipped.map((q) => depthOf(p, q)));
    const d = clipRect(clipped.map(px), -W, -H, 2 * W, 2 * H);
    if (d.length >= 3) polys.push({ d, fill, depth, kind });
  };
  // the ground, all around the camera
  const g = 400;
  add([{ x: p.x - g, y: p.y - g, z: 0 }, { x: p.x + g, y: p.y - g, z: 0 }, { x: p.x + g, y: p.y + g, z: 0 }, { x: p.x - g, y: p.y + g, z: 0 }], `rgb(${GROUND.join(',')})`, 'ground');
  const heads = [];
  scene.elements.forEach((el) => {
    if (el.type === 'set' || el.type === 'prop') {
      const rgb = PALETTE_RGB[el.color] || PALETTE_RGB.grey;
      boxFaces(el).forEach((f) => add(f.pts, shade(rgb, f.n)));
    } else if (el.type === 'character') {
      const at = places[el.id] || el;
      const rgb = PALETTE_RGB[el.color] || PALETTE_RGB.grey;
      personFaces(at).forEach((f) => add(f.pts, shade(rgb, f.n)));
      const c = { x: at.x, y: at.y, z: CHARACTER.height - CHARACTER.head };
      const d = depthOf(p, c);
      if (d > NEAR) {
        const [cx, cy] = px(c);
        const rr = (CHARACTER.head * p.lens / d) / 18 * (W / 2);
        heads.push({ kind: 'head', cx, cy, r: rr, fill: shade(rgb, [0, -0.3, 0.95]), depth: d });
      }
    }
  });
  // far to near: the ground first, then every face and head by its farthest point
  const items = [...polys.filter((x) => x.kind === 'ground'), ...[...polys.filter((x) => x.kind !== 'ground'), ...heads].sort((a, b) => b.depth - a.depth)];
  const body = items.map((it) => (it.kind === 'head'
    ? `<circle cx="${it.cx.toFixed(1)}" cy="${it.cy.toFixed(1)}" r="${it.r.toFixed(1)}" fill="${it.fill}"/>`
    : `<polygon points="${it.d.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}" fill="${it.fill}"/>`)).join('');
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="rgb(${SKY.join(',')})"/>${body}</svg>`, width: W, height: H };
};

// Every frame a scene needs, in cut order: each camera's start, and its end when anything moves in
// that shot (the camera, or a character whose move belongs to it).
export const sceneFrames = (scene) => camerasOf(scene).flatMap((cam) => {
  const moving = cam.move !== 'static' || scene.elements.some((el) => el.type === 'character' && (el.moves || []).some((m) => (m.shot || camerasOf(scene)[0].id) === cam.id));
  const at = (phase) => Object.fromEntries(scene.elements.filter((el) => el.type === 'character').map((el) => [el.id, placeAt(scene, el, cam, phase)]));
  return (moving ? ['start', 'end'] : ['start']).map((phase) => ({ camera: cam.id, order: cam.order, phase, ...frameSvg(scene, cam, phase, at(phase)) }));
});
