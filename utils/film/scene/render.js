// SCENE FRAMES: what a camera of a scene sees, drawn as solid grey-clay shapes in the elements'
// colours, in true perspective. No lines, labels or arrows: a frame shows layout and framing only.
//
// A small software renderer, not Blender: it needs nothing installed, draws in milliseconds inside the
// app, and projects through the very functions the prompt's facts come from (geometry.js), so a frame
// and its prompt cannot disagree. It returns SVG; the server rasterises it.
import { CHARACTER, PALETTE_RGB, camerasOf } from './format';
import { placeAt, pose, poseAt, project, ratioOf } from './geometry';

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

// The frame one camera sees at one moment, as SVG: `phase` is 'start', 'end' or a fraction of the shot.
// `places` gives each character's position then.
export const frameSvg = (scene, cam, phase, places) => {
  const ratio = ratioOf(scene.ratio);
  const W = WIDTH; const H = Math.round(WIDTH / ratio);
  const p = typeof phase === 'number' ? poseAt(cam, phase) : pose(cam, phase);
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
      // a prop that goes with someone stands where they are
      const at = el.with && places[el.with] ? { ...el, ...places[el.with] } : el;
      boxFaces(at).forEach((f) => add(f.pts, shade(rgb, f.n)));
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

// Where a character is part-way through a shot, t from 0 to 1: that shot's moves walked at an even
// pace, starting a tenth of the way in and arriving a tenth before the cut.
const WALK = [0.1, 0.9];
const placeDuring = (scene, el, cam, t) => {
  const from = placeAt(scene, el, cam, 'start');
  const first = camerasOf(scene)[0].id;
  const pts = [from, ...(el.moves || []).filter((m) => (m.shot || first) === cam.id)];
  if (pts.length < 2) return from;
  const seg = pts.slice(1).map((q, i) => Math.hypot(q.x - pts[i].x, q.y - pts[i].y));
  let s = Math.min(1, Math.max(0, (t - WALK[0]) / (WALK[1] - WALK[0]))) * seg.reduce((a, b) => a + b, 0);
  for (let i = 0; i < seg.length; i += 1) {
    if (s <= seg[i] && seg[i] > 0) { const k = s / seg[i]; return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * k, y: pts[i].y + (pts[i + 1].y - pts[i].y) * k }; }
    s -= seg[i];
  }
  return { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y };
};

// THE BLOCKOUT: every frame of the scene as SVG, shot after shot in cut order with hard cuts, each
// shot as long as its share of `seconds`. People walk their moves, cameras make theirs.
export function* blockoutSvgs(scene, seconds, fps = 24) {
  const cams = camerasOf(scene);
  const total = cams.reduce((n, c) => n + c.seconds, 0);
  let done = 0;
  for (let i = 0; i < cams.length; i += 1) {
    const cam = cams[i];
    const end = i === cams.length - 1 ? Math.round(seconds * fps) : Math.round(((done + cam.seconds) / total) * seconds * fps);
    const start = Math.round((done / total) * seconds * fps);
    const n = end - start;
    for (let k = 0; k < n; k += 1) {
      const t = n > 1 ? k / (n - 1) : 0;
      const places = Object.fromEntries(scene.elements.filter((el) => el.type === 'character').map((el) => [el.id, placeDuring(scene, el, cam, t)]));
      yield frameSvg(scene, cam, t, places).svg;
    }
    done += cam.seconds;
  }
}

// THE PLAN PICTURE: the layout from above, as on the FilmJam board, framed to fit everything: set
// pieces, people with the way they face, their moves, cameras with their view and cut order. It is the
// plan's own picture for people to read; it is never sent to a model.
export const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const planSvg = (scene) => {
  const W = 1600; const H = 1000; const CONE = 14;
  const els = scene.elements;
  const pts = [{ x: 0, y: 0 }, ...els.flatMap((e) => [e, ...(e.moves || []), ...(e.path || [])])].slice(els.length ? 1 : 0);
  const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2; const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const span = Math.max(10, (Math.max(...xs) - Math.min(...xs)) * 1.35, ((Math.max(...ys) - Math.min(...ys)) * 1.35 * W) / H);
  const k = W / span;
  const X = (x) => W / 2 + (x - cx) * k; const Y = (y) => H / 2 - (y - cy) * k;
  const u = 26; // px: the size icons and text keep
  const rgb = (c) => `rgb(${(PALETTE_RGB[c] || PALETTE_RGB.grey).join(',')})`;
  const out = [`<rect width="${W}" height="${H}" fill="#f5f5f4"/>`];
  const step = span > 60 ? 10 : span > 24 ? 5 : 1;
  for (let x = Math.floor((cx - span) / step) * step; x <= cx + span; x += step) out.push(`<line x1="${X(x)}" y1="0" x2="${X(x)}" y2="${H}" stroke="#e2e2de"/>`);
  for (let y = Math.floor((cy - span) / step) * step; y <= cy + span; y += step) out.push(`<line x1="0" y1="${Y(y)}" x2="${W}" y2="${Y(y)}" stroke="#e2e2de"/>`);
  // Labels never sit on each other: each takes the first free place near its thing (below, above, then
  // further out), and carries a halo of the paper so lines under it don't cut it.
  const taken = [];
  const label = (x, y, t, fill = '#1e1e1e', weight = 400) => {
    const h = u * 0.8; const w = String(t).length * h * 0.56;
    const tries = [0, 1.15, -1.15, 2.3, -2.3, 3.45, -3.45].flatMap((dy) => [0, 0.6, -0.6].map((dx) => [x + dx * w, y + dy * h]));
    const free = ([px, py]) => taken.every((b) => px + w / 2 < b[0] || px - w / 2 > b[2] || py < b[1] || py - h > b[3]);
    const [px, py] = tries.find(free) || tries[0];
    taken.push([px - w / 2, py - h, px + w / 2, py]);
    out.push(`<text x="${px}" y="${py}" font-family="Helvetica, Arial, sans-serif" font-size="${h}" font-weight="${weight}" fill="${fill}" stroke="#f5f5f4" stroke-width="5" paint-order="stroke" text-anchor="middle">${esc(t)}</text>`);
  };
  // set pieces and props; pieces of one name (the two sides of a gate) carry one name between them,
  // and a thing that goes with someone carries none: it is theirs
  const pieces = els.filter((e) => e.type === 'set' || e.type === 'prop');
  pieces.forEach((e) => out.push(`<g transform="translate(${X(e.x)} ${Y(e.y)}) rotate(${e.facing || 0})"><rect x="${(-e.w / 2) * k}" y="${(-e.d / 2) * k}" width="${e.w * k}" height="${e.d * k}" fill="${rgb(e.color)}" fill-opacity="0.9" stroke="#2b2b2b"/></g>`));
  [...new Set(pieces.filter((e) => !e.with).map((e) => e.name))].forEach((name) => {
    const same = pieces.filter((e) => !e.with && e.name === name);
    label(X(same.reduce((n, e) => n + e.x, 0) / same.length), Y(same.reduce((n, e) => n + e.y, 0) / same.length) + u * 0.3, name, '#1e1e1e');
  });
  // cameras: their view, their move, their place in the cut
  // one setup used for several shots (cut back to the wide) is drawn once, with every place in the cut
  const setups = [];
  camerasOf(scene).forEach((c) => {
    const same = setups.find((x) => x.c.x === c.x && x.c.y === c.y && (x.c.facing || 0) === (c.facing || 0) && x.c.lens === c.lens && x.c.move === c.move && c.move === 'static' && x.c.name === c.name);
    if (same) same.orders.push(c.order); else setups.push({ c, orders: [c.order] });
  });
  setups.forEach(({ c, orders }) => {
    const half = (2 * Math.atan(18 / (c.lens || 35)) / RAD) / 2;
    const cone = (at, f, dashed) => {
      const a = [X(at.x + Math.sin((f - half) * RAD) * CONE), Y(at.y + Math.cos((f - half) * RAD) * CONE)];
      const b = [X(at.x + Math.sin((f + half) * RAD) * CONE), Y(at.y + Math.cos((f + half) * RAD) * CONE)];
      out.push(`<polygon points="${X(at.x)},${Y(at.y)} ${a.join(',')} ${b.join(',')}" fill="${dashed ? 'none' : 'rgba(255,150,38,0.12)'}" stroke="rgba(255,150,38,${dashed ? 0.55 : 0.4})"${dashed ? ' stroke-dasharray="8 6"' : ''}/>`);
    };
    cone(c, c.facing || 0, false);
    if (c.move === 'pan') cone(c, c.panTo ?? (c.facing || 0) + 30, true);
    const end = pose(c, 'end');
    if (c.move === 'track' || c.move === 'push') {
      out.push(`<line x1="${X(c.x)}" y1="${Y(c.y)}" x2="${X(end.x)}" y2="${Y(end.y)}" stroke="#ff9626" stroke-width="3"${c.move === 'track' ? ' stroke-dasharray="10 6"' : ''}/>`);
      if (c.move === 'track') cone(end, c.facing || 0, true);
    }
    out.push(`<g transform="translate(${X(c.x)} ${Y(c.y)}) rotate(${c.facing || 0})"><rect x="${-u * 0.9}" y="${-u * 0.15}" width="${u * 1.8}" height="${u * 1.2}" rx="4" fill="#2b2b2b" stroke="#2b2b2b"/><polygon points="${-u * 0.55},${-u * 0.15} ${u * 0.55},${-u * 0.15} ${u * 0.32},${-u * 0.75} ${-u * 0.32},${-u * 0.75}" fill="#5c5c5c"/></g>`);
    label(X(c.x), Y(c.y) + u * 2, orders.join(', '), '#1e1e1e', 700);
  });
  // people: shoulders, head and an arrow the way they face; each move a faded copy at its point
  const figure = (e, at, facing, ghost) => {
    const s = Math.max(k, u / 0.6); // 0.6 m across, never under u px
    out.push(`<g transform="translate(${X(at.x)} ${Y(at.y)}) rotate(${facing}) scale(${s})" opacity="${ghost ? 0.45 : 1}"><ellipse cx="0" cy="0.04" rx="0.3" ry="0.14" fill="${rgb(e.color)}" stroke="#2b2b2b" stroke-width="${1 / s}"/><circle cx="0" cy="-0.01" r="0.12" fill="${rgb(e.color)}" stroke="#2b2b2b" stroke-width="${1 / s}"/><polygon points="0,-0.62 -0.15,-0.34 0.15,-0.34" fill="${rgb(e.color)}" stroke="#2b2b2b" stroke-width="${1 / s}"/></g>`);
    return s;
  };
  els.filter((e) => e.type === 'character').forEach((e) => {
    const path = [{ x: e.x, y: e.y }, ...(e.moves || [])];
    if (path.length > 1) out.push(`<polyline points="${path.map((p) => `${X(p.x)},${Y(p.y)}`).join(' ')}" fill="none" stroke="${rgb(e.color)}" stroke-width="3" stroke-dasharray="10 7"/>`);
    // steps at one spot (stops to talk, then walks on) share one figure and one number: 4–6
    const moves = e.moves || [];
    moves.forEach((m, i) => {
      if (i > 0 && moves[i - 1].x === m.x && moves[i - 1].y === m.y) return;
      let last = i;
      while (moves[last + 1] && moves[last + 1].x === m.x && moves[last + 1].y === m.y) last += 1;
      const from = path[i];
      const s = figure(e, m, ((Math.atan2(m.x - from.x, m.y - from.y) / RAD) + 360) % 360, true);
      label(X(m.x), Y(m.y) - s * 0.75, last > i ? `${i + 1}–${last + 1}` : String(i + 1), rgb(e.color), 700);
    });
    const s = figure(e, e, e.facing || 0, false);
    label(X(e.x), Y(e.y) + s * 0.5 + u, e.name);
  });
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${out.join('')}</svg>`, width: W, height: H };
};
