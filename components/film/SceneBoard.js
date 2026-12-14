import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, InputNumber, Message, Select } from '@arco-design/web-react';
import { MONO, thumbOf } from '../studio/ui';
import { FILMJAM_CSS, L } from './filmjamTheme';
import { RefField, resultOf, wordOf } from './RefPicker';
import { CAMERA_DEFAULTS, MAX_SECONDS, MIN_SECONDS, PALETTE, PALETTE_RGB, PLATED, PRESETS, RATIOS, normalizeScene, sceneProblems } from '../../utils/film/scene/format';
import { usePlayable } from './usePlayable';
import { hfovOf, lensWords } from '../../utils/film/scene/geometry';
import { TEMPLATES } from '../../utils/film/scene/templates';

// FILMJAM: a top-down layout of one shot in metres. Place characters, cameras and set
// pieces from the palette beside the board (a click adds one, a drag drops it where it is let go) or
// start from a template, give each a colour, drag to move, drag the handle to turn, click out a
// character's moves and a camera's track. The layout is data: Show blockout draws the whole shot as a grey video and keeps it
// drawn as the layout changes, Render previz keeps the layout as a plan (the same plan while the board
// is unchanged) and renders it, the take playing beside the blockout, and Render with looks turns that
// previz into the looks the shapes are given.

const SET_PRESETS = ['wall', 'door', 'window', 'building', 'tree'];
const RAD = Math.PI / 180;
const CONE = 14; // metres a camera's view is drawn out to
const FIT_EDGE = 110; // pixels kept free around a fitted layout, for its icons, names and the board's controls
const UNIT_PX = 13; // the size on screen of one drawing unit: a label's height
const SPAN_MAX = 200; // metres across the widest view
const SPAN_MIN = 4; // metres across the closest view zoomed to by hand
const FIT_SPAN_MIN = 6; // metres across the closest view Fit goes to
const FIT_PX_MIN = 120; // pixels of the board a fitted layout is given at least
const LABEL_SIZE = 1.05; // a name's height, in drawing units
const CHAR_W = 0.56; // a letter's width, as a share of its height
const LINE_H = 1.15; // a line of text's height, as a share of its letters' height
const BASELINE = 0.35; // how far a line's middle sits above its baseline, as a share of its height
const FIGURE_UNITS = 1.3; // a person's icon radius on screen, in drawing units
const FIGURE_MIN_R = 0.3; // a person's true radius in metres: the icon is never smaller
const SAME_SPOT = 0.3; // metres within which two people share a spot
const SIDE_BY_SIDE = 2.15; // radii between people drawn side by side
const hex = (c) => `rgb(${(PALETTE_RGB[c] || PALETTE_RGB.grey).join(',')})`;
const snap = (v) => Math.round(v * 10) / 10;
const popup = (node) => node.closest('.filmjam') || document.body;
// the passes, in a crew's order; each button says its label and "pass for shot" in the chat
const PASS_STEPS = [{ pass: 'place', label: 'Place' }, { pass: 'moves', label: 'Moves' }, { pass: 'cameras', label: 'Cameras' }];
const draftKey = (project) => `film-scene-draft:${project || 'none'}`;

const firstScene = () => ({ title: '', ratio: '16:9', seconds: 10, elements: [{ id: 'cam1', type: 'camera', name: 'Camera 1', color: 'grey', x: 0, y: -6, facing: 0, lens: 35, height: 1.5, move: 'static', order: 1 }] });
// a layout with no duration of its own: the sum of its cameras, within a take's bounds
const durationOf = (scene) => scene.seconds ?? Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, scene.elements.filter((e) => e.type === 'camera').reduce((n, c) => n + (c.seconds || CAMERA_DEFAULTS.seconds), 0)));

// The board is the plan it came from when nothing on it changed.
export const sameLayout = (scene, plan) => {
  if (!plan?.scene) return false;
  try { return JSON.stringify(normalizeScene(scene)) === JSON.stringify(plan.scene); } catch { return false; }
};

const loadDraft = (project) => {
  try { const s = JSON.parse(localStorage.getItem(draftKey(project)) || 'null'); return s?.scene ? s : null; } catch { return null; }
};

const Field = ({ label, children }) => (
  <label style={{ display: 'grid', gridTemplateColumns: '84px minmax(0, 1fr)', alignItems: 'center', gap: 8, fontSize: 12.5, color: L.text }}>
    <span>{label}</span>{children}
  </label>
);

const link = { cursor: 'pointer', textDecoration: 'underline', fontSize: 12.5, color: L.text };

// THE PALETTE: what the board can hold, each tile drawn as the board draws it. An object's tile is its
// footprint, sizes eased so a chair and a building both read.
const ADD = [{ label: 'Character', type: 'character' }, { label: 'Camera', type: 'camera' }, ...Object.keys(PRESETS).map((p) => ({ label: p[0].toUpperCase() + p.slice(1), type: SET_PRESETS.includes(p) ? 'set' : 'prop', preset: p }))];
const icon = (shapes) => <svg width="26" height="26" viewBox="-1 -1 2 2" aria-hidden="true">{shapes}</svg>;
const ICONS = {
  character: icon(<><ellipse cx={0} cy={0.12} rx={0.62} ry={0.3} fill={hex('blue')} stroke={L.outline} strokeWidth={0.07} /><circle cx={0} cy={0.02} r={0.26} fill={hex('blue')} stroke={L.outline} strokeWidth={0.07} style={{ filter: 'brightness(1.25)' }} /><polygon points="0,-0.95 -0.28,-0.5 0.28,-0.5" fill={hex('blue')} stroke={L.outline} strokeWidth={0.07} /></>),
  camera: icon(<><polygon points="0,-0.1 -0.85,-0.95 0.85,-0.95" fill="rgba(255,150,38,0.25)" stroke={L.cone} strokeWidth={0.06} /><rect x={-0.5} y={-0.1} width={1} height={0.75} rx={0.12} fill="#2b2b2b" /></>),
};
const footprint = (preset) => {
  const { w, d } = PRESETS[preset];
  const k = (0.6 + 0.3 * (Math.log2(Math.max(w, d)) + 1)) / Math.max(w, d);
  const a = Math.max(0.16, w * k); const b = Math.max(0.16, d * k);
  return icon(<rect x={-a / 2} y={-b / 2} width={a} height={b} rx={Math.min(a, b) * 0.08} fill={hex('grey')} fillOpacity={0.9} stroke={L.outline} strokeWidth={0.07} />);
};
const head = { fontSize: 13, color: L.ink };
const tiles = (columns) => ({ display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: 4 });
const tileStyle = { padding: '6px 2px', minWidth: 0 };
const tileName = { maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' };

// A template's tile: its layout from above, a coloured dot per person, a dark dot and a wedge per
// camera, a box per object.
const Plan = ({ scene }) => {
  const els = scene.elements;
  const pts = els.flatMap((e) => { const r = Math.max(e.w || 0, e.d || 0) / 2; return [{ x: e.x - r, y: e.y - r }, { x: e.x + r, y: e.y + r }, ...(e.moves || []), ...(e.path || [])]; });
  const lo = (k) => Math.min(...pts.map((p) => p[k])); const hi = (k) => Math.max(...pts.map((p) => p[k]));
  const span = Math.max(hi('x') - lo('x'), (hi('y') - lo('y')) * 1.6) + 3; const cx = (lo('x') + hi('x')) / 2; const cy = (lo('y') + hi('y')) / 2; const u = span / 30;
  const line = { fill: 'none', strokeWidth: 1, strokeDasharray: '3 2', vectorEffect: 'non-scaling-stroke' };
  return (
    <svg viewBox={`${cx - span / 2} ${-cy - span / 3.2} ${span} ${span / 1.6}`} aria-hidden="true" style={{ width: '100%', aspectRatio: '1.6', background: L.canvas, borderRadius: 6 }}>
      {els.map((e) => {
        if (e.type === 'camera') {
          const ray = (f) => `${e.x + Math.sin(f * RAD) * u * 6},${-e.y - Math.cos(f * RAD) * u * 6}`; const half = hfovOf(e.lens) / 2;
          return <g key={e.id}>{e.path && <polyline points={[e, ...e.path].map((p) => `${p.x},${-p.y}`).join(' ')} stroke={L.cone} {...line} />}<polygon points={`${e.x},${-e.y} ${ray(e.facing - half)} ${ray(e.facing + half)}`} fill={L.cone} fillOpacity={0.45} /><circle cx={e.x} cy={-e.y} r={u * 0.5} fill={L.outline} /></g>;
        }
        if (e.type === 'character') return <g key={e.id}>{e.moves.length > 0 && <polyline points={[e, ...e.moves].map((p) => `${p.x},${-p.y}`).join(' ')} stroke={hex(e.color)} {...line} />}<circle cx={e.x} cy={-e.y} r={u * 0.75} fill={hex(e.color)} /></g>;
        return <rect key={e.id} transform={`translate(${e.x} ${-e.y}) rotate(${e.facing})`} x={-e.w / 2} y={-e.d / 2} width={e.w} height={e.d} fill={hex(e.color)} stroke={hex(e.color)} strokeWidth={1} vectorEffect="non-scaling-stroke" />;
      })}
    </svg>
  );
};

export const SceneBoard = ({ project, plans = [], results = [], library = [], onBrowse, onUseLibrary, say, tool, open = null, active = true }) => {
  const saved = useMemo(() => loadDraft(project), [project]);
  const [scene, setScene] = useState(saved?.scene || firstScene());
  const [from, setFrom] = useState(saved?.from || '');
  const [selected, setSelected] = useState(null);
  const [mode, setMode] = useState(null); // 'moves' | 'track' while clicking points on the plan
  const [view, setView] = useState({ cx: 0, cy: 2, span: 24 });
  const [blockout, setBlockout] = useState(null);
  const [busy, setBusy] = useState('');
  const [panel, setPanel] = useState(true);
  // picking something on the board shows its settings
  useEffect(() => { if (selected) setPanel(true); }, [selected]);
  const svg = useRef(null);
  // the board's size on screen: icons and labels are drawn in pixels of it, whatever the zoom.
  // Nothing is drawn or fitted until it is measured.
  const [box, setBox] = useState(null);
  const toFit = useRef(null);
  useEffect(() => {
    if (!svg.current) return undefined;
    const { width, height } = svg.current.getBoundingClientRect();
    if (width > 0 && height > 0) setBox({ w: width, h: height });
    if (typeof ResizeObserver === 'undefined') return undefined;
    const seen = new ResizeObserver(([e]) => { const { width: w, height: h } = e.contentRect; if (w > 0 && h > 0) setBox({ w, h }); });
    seen.observe(svg.current);
    return () => seen.disconnect();
  }, []);
  const drag = useRef(null);

  useEffect(() => { localStorage.setItem(draftKey(project), JSON.stringify({ scene, from })); }, [project, scene, from]);
  // what was shown belongs to the layout it was made from
  const [showBlockout, setShowBlockout] = useState(false);

  const problems = sceneProblems(scene);
  const els = scene.elements;
  const sel = els.find((e) => e.id === selected) || null;
  const change = (id, patch) => setScene((s) => ({ ...s, elements: s.elements.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
  const remove = (id) => { setScene((s) => ({ ...s, elements: s.elements.filter((e) => e.id !== id) })); setSelected(null); setMode(null); };
  // The keys a board answers, as in FigJam: Delete or Backspace removes what is selected, Esc lets go.
  // Typing in a field keeps its keys, and a board that is not on screen answers none.
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === 'Escape') { if (mode) setMode(null); else setSelected(null); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected && scene.elements.some((x) => x.id === selected)) { e.preventDefault(); remove(selected); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const idFor = (type) => { let n = 1; while (els.some((e) => e.id === `${type}${n}`)) n += 1; return `${type}${n}`; };

  // A new element lands where it was dropped, else at the middle of the view, a camera 6 m back from it.
  const add = (type, preset, drop, more) => {
    const id = idFor(type === 'set' || type === 'prop' ? preset : type);
    const at = drop ? { x: snap(drop.x), y: snap(drop.y) } : { x: snap(view.cx), y: snap(view.cy - (type === 'camera' ? 6 : 0)) };
    const count = els.filter((e) => e.type === type).length + 1;
    let el;
    if (type === 'character') {
      const used = new Set(els.filter((e) => e.type === 'character').map((e) => e.color));
      el = { id, type, name: `Character ${count}`, color: PALETTE.find((c) => !used.has(c) && c !== 'grey') || 'white', ...at, facing: 0, moves: [], ...more };
    } else if (type === 'camera') {
      const order = Math.max(0, ...els.filter((e) => e.type === 'camera').map((e) => e.order || 0)) + 1;
      el = { id, type, name: `Camera ${order}`, color: 'grey', ...at, facing: 0, lens: 35, height: 1.5, move: 'static', order };
    } else {
      el = { id, type, name: preset[0].toUpperCase() + preset.slice(1), preset, color: 'grey', ...at, facing: 0, ...PRESETS[preset] };
    }
    setScene((s) => ({ ...s, elements: [...s.elements, el] }));
    setSelected(id);
    setMode(null);
  };

  // A pointer on the plan, in metres (the plan's y runs up the screen).
  const world = (e) => {
    const pt = svg.current.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.current.getScreenCTM().inverse());
    return { x: p.x, y: -p.y };
  };
  const begin = (e, what) => {
    e.stopPropagation();
    svg.current.setPointerCapture?.(e.pointerId);
    drag.current = { ...what, start: world(e), client: { x: e.clientX, y: e.clientY }, view, perPx: 1 / svg.current.getScreenCTM().a };
  };
  const onBackground = (e) => {
    const p = world(e);
    if (mode === 'moves' && sel?.type === 'character') {
      const step = (sel.moves || []).length + 1;
      change(sel.id, { moves: [...(sel.moves || []), { step, x: snap(p.x), y: snap(p.y), action: '' }] });
      return;
    }
    if (mode === 'track' && sel?.type === 'camera') {
      change(sel.id, { path: [{ x: snap(p.x), y: snap(p.y) }] });
      setMode(null);
      return;
    }
    setSelected(null);
    begin(e, { kind: 'pan' });
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const p = world(e);
    if (d.kind === 'pan') {
      const dx = (e.clientX - d.client.x) * d.perPx; const dy = (e.clientY - d.client.y) * d.perPx;
      setView({ ...d.view, cx: d.view.cx - dx, cy: d.view.cy + dy });
    } else if (d.kind === 'el') {
      change(d.id, { x: snap(d.orig.x + p.x - d.start.x), y: snap(d.orig.y + p.y - d.start.y) });
    } else if (d.kind === 'turn') {
      const el = els.find((x) => x.id === d.id);
      const deg = Math.atan2(p.x - el.x - (d.aside || 0), p.y - el.y) / RAD;
      change(d.id, { facing: ((Math.round(deg / 5) * 5) % 360 + 360) % 360 });
    } else if (d.kind === 'step') {
      const el = els.find((x) => x.id === d.id);
      change(d.id, { moves: el.moves.map((m, k) => (k === d.k ? { ...m, x: snap(p.x - (d.aside || 0)), y: snap(p.y) } : m)) });
    } else if (d.kind === 'track') {
      change(d.id, { path: [{ x: snap(p.x), y: snap(p.y) }] });
    }
  };
  const onUp = () => { drag.current = null; };
  const zoomBy = (f) => setView((v) => ({ ...v, span: Math.min(SPAN_MAX, Math.max(SPAN_MIN, v.span * f)) }));
  // Frame the action: the people, where they go, and the cameras on them. A far tree line or a sky is
  // background, and would shrink everyone to dots. A layout with no people frames all it holds.
  const fit = (list = els) => {
    if (!box) { toFit.current = list; return; }
    const action = list.filter((e) => e.type === 'character' || e.type === 'camera');
    const pts = (action.some((e) => e.type === 'character') ? action : list).flatMap((e) => [e, ...(e.moves || []), ...(e.path || [])]);
    if (!pts.length) return;
    const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y);
    const w = Math.max(...xs) - Math.min(...xs); const h = Math.max(...ys) - Math.min(...ys);
    setView({ cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, span: Math.min(SPAN_MAX, Math.max(FIT_SPAN_MIN, (w * box.w) / Math.max(FIT_PX_MIN, box.w - 2 * FIT_EDGE), (h * box.w) / Math.max(FIT_PX_MIN, box.h - 2 * FIT_EDGE))) });
  };
  // a fit asked for before the board was measured happens once it is
  useEffect(() => { if (box && toFit.current) { const list = toFit.current; toFit.current = null; fit(list); } }, [box]); // eslint-disable-line react-hooks/exhaustive-deps
  const onWheel = (e) => setView((v) => ({ ...v, span: Math.min(SPAN_MAX, Math.max(SPAN_MIN, v.span * (e.deltaY > 0 ? 1.12 : 1 / 1.12))) }));

  const run = async (what, fn) => {
    if (problems.length) { Message.error(problems[0]); return; }
    setBusy(what);
    try { await fn(); } catch (e) { Message.error({ content: e.message, duration: 8000 }); }
    setBusy('');
  };
  // While the blockout is shown it follows the layout: every change draws it again, half a second
  // after the last edit; the one on screen stays until the new one is ready.
  const [drawing, setDrawing] = useState(false);
  useEffect(() => {
    if (!showBlockout || problems.length) return undefined;
    let live = true;
    const t = setTimeout(async () => {
      setDrawing(true);
      try {
        const res = await fetch('/api/film/scene-frames', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scene, blockout: true }) });
        const out = await res.json();
        if (!res.ok) throw new Error(out.error || 'The blockout could not be drawn.');
        if (live) setBlockout(out.url);
      } catch (e) { if (live) Message.error({ content: e.message, duration: 8000 }); }
      if (live) setDrawing(false);
    }, blockout ? 500 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [showBlockout, scene]); // eslint-disable-line react-hooks/exhaustive-deps
  const render = () => run('render', async () => {
    // An unchanged board renders the plan it came from again; a changed one is kept as a new plan.
    const kept = from && sameLayout(scene, plans.find((p) => p.name === from));
    const name = kept ? from : (await tool('save_scene', { project, scene, ...(from ? { from } : {}) })).name;
    setFrom(name);
    setShowBlockout(true);
    // The board keeps the layout; the render is asked for in the chat, where every step of it shows.
    await say(`Render the previz of @${name}`);
  });
  // THE PASSES: a shot's layout is staged in the order a crew works, place, moves, cameras, each pass
  // building on the board as it stands. A changed board is kept as a plan first, so the pass reads
  // the director's changes; the pass itself is asked for in the chat.
  const shot = from ? plans.find((p) => p.name === from)?.shot || '' : '';
  const runPass = (pass) => run(pass, async () => {
    const kept = sameLayout(scene, plans.find((p) => p.name === from));
    if (!kept) setFrom((await tool('save_scene', { project, scene, from })).name);
    await say(`${PASS_STEPS.find((p) => p.pass === pass).label} pass for shot ${shot}`);
  });
  // The look pass works on the newest finished previz of the layout last rendered, with the plates
  // the board gives now: a plate changes how a shape looks, never where it goes.
  const plateOf = (word) => { const r = resultOf(results, word); return r?.type === 'image' ? r : null; };
  const plated = els.filter((e) => PLATED.includes(e.type) && e.plate);
  const previz = from ? results.find((r) => r.type === 'video' && r.parent === from && r.status !== 'running' && r.status !== 'failed') : null;
  const rendering = from ? results.find((r) => r.type === 'video' && r.parent === from && r.status === 'running') : null;
  const { url: previzUrl } = usePlayable(previz);
  const lookWaits = !previz ? 'Render a previz of this layout first' : !plated.length ? 'Give a shape a look first (Looks like)' : '';
  // The looks are the board's as it stands now: each is named in the sentence, and one taken off a
  // shape since the layout was kept is said too.
  const lookPass = () => run('look', async () => {
    const kept = plans.find((p) => p.name === from)?.scene.elements || [];
    const looks = els.filter((e) => PLATED.includes(e.type)).map((e) => (e.plate ? `${e.name} as @${e.plate}` : kept.find((k) => k.id === e.id)?.plate ? `${e.name} with no look` : '')).filter(Boolean);
    await say(`Render @${previz.name} with looks: ${looks.join(', ')}`);
  });
  const openPlan = (name) => {
    const p = plans.find((x) => x.name === name);
    if (!p) return;
    setScene({ title: p.scene.title || '', ratio: p.scene.ratio || '16:9', seconds: durationOf(p.scene), ...(p.scene.beats ? { beats: p.scene.beats } : {}), elements: p.scene.elements });
    setFrom(name);
    setSelected(null);
    setMode(null);
    fit(p.scene.elements);
  };
  // The session opened FilmJam on a plan it made (a layout): the board shows it, and a board in
  // progress is kept to go back to.
  const opened = useRef(null);
  const [earlier, setEarlier] = useState(null);
  const same = (other) => JSON.stringify(other.elements) === JSON.stringify(scene.elements);
  const keep = () => {
    const kept = from ? plans.find((p) => p.name === from) : null;
    setEarlier(scene.elements.length > 1 && (!kept || !same(kept.scene)) ? { scene, from } : null);
  };
  useEffect(() => {
    if (!open || opened.current === open.at || !plans.some((p) => p.name === open.name)) return;
    opened.current = open.at;
    keep();
    openPlan(open.name);
  }, [open, plans]); // eslint-disable-line react-hooks/exhaustive-deps
  const backToEarlier = () => { setScene(earlier.scene); setFrom(earlier.from); setEarlier(null); setSelected(null); setMode(null); };
  // A template is staging: its elements and duration take the board, the title and frame shape stay.
  // The board in progress is kept as for an opened plan, and stays kept while templates are tried.
  const loadTemplate = (t) => {
    if (!TEMPLATES.some((x) => same(x.scene))) keep();
    setScene((s) => ({ title: s.title, ratio: s.ratio, seconds: t.scene.seconds, elements: t.scene.elements }));
    setFrom('');
    setSelected(null);
    setMode(null);
    fit(t.scene.elements);
  };
  // THE PALETTE: a tile adds its element on a click, or where it is dropped on the board.
  const held = useRef(null);
  const place = (it, drop) => add(it.type, it.preset, drop, it.more);
  const tile = (it, picture, key = it.label) => (
    <span key={key} role="button" className="fj-tool" draggable onDragStart={(e) => { held.current = it; e.dataTransfer.setData('text/plain', it.label); }} onDragEnd={() => { held.current = null; }} onClick={() => place(it)} style={tileStyle}>
      {picture}<span style={tileName}>{it.label}</span>
    </span>
  );
  const cast = results.filter((r) => r.group === 'cast' && r.lead && r.type === 'image' && r.url);
  const startOver = () => { setScene(firstScene()); setFrom(''); setSelected(null); setMode(null); };
  // the plan on the board was archived (or the film started over): the board empties with it
  const known = useRef(false);
  useEffect(() => {
    const has = Boolean(from) && plans.some((p) => p.name === from);
    if (known.current && from && !has) startOver();
    known.current = has;
  }, [plans, from]); // eslint-disable-line react-hooks/exhaustive-deps

  // the view takes the board's shape; text, icons and handles keep their size on screen as you zoom
  const spanH = box ? view.span * (box.h / box.w) : 0;
  const u = box ? (UNIT_PX * view.span) / box.w : 0;
  const Y = (y) => -y;
  // FigJam's dotted sheet: a dot every grid step, the two axes through the origin a shade darker
  const step = view.span > 60 ? 10 : view.span > 24 ? 5 : 1;
  const dotR = u * 0.12;
  const grid = (
    <>
      <defs>
        <pattern id="fj-dots" patternUnits="userSpaceOnUse" x={-step / 2} y={-step / 2} width={step} height={step}>
          <circle cx={step / 2} cy={step / 2} r={dotR} fill={L.dot} />
        </pattern>
      </defs>
      <rect x={view.cx - view.span} y={Y(view.cy + spanH)} width={view.span * 2} height={spanH * 2} fill="url(#fj-dots)" />
      <line x1={view.cx - view.span} x2={view.cx + view.span} y1={0} y2={0} stroke={L.axis} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <line x1={0} x2={0} y1={Y(view.cy - spanH)} y2={Y(view.cy + spanH)} stroke={L.axis} strokeWidth={1} vectorEffect="non-scaling-stroke" />
    </>
  );

  // Every name on the board, drawn last and over a halo of the sheet's colour. A name that would sit
  // on an icon or on another name is left off; the selected thing's name always shows.
  const labels = [];
  const icons = [];
  const label = (x, y, text, { size = LABEL_SIZE, weight = 600, fill = L.ink, id = '' } = {}) => { labels.push({ x, y, text: String(text), size: u * size, weight, fill, first: id && id === selected }); return null; };
  const keepOff = (x, y, w, h = w) => { icons.push({ x, y, w, h }); return null; };
  const laidOut = () => {
    const taken = [...icons];
    const boxOf = (l, y) => ({ x: l.x, y: y - l.size * BASELINE, w: l.text.length * l.size * CHAR_W, h: l.size * LINE_H });
    const hits = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;
    return [...labels].sort((a, b) => (b.first - a.first) || a.y - b.y).map((l, i) => {
      const { y } = l;
      if (!l.first && taken.some((o) => hits(o, boxOf(l, y)))) return null;
      taken.push(boxOf(l, y));
      return <text key={i} x={l.x} y={y} fontSize={l.size} fill={l.fill} textAnchor="middle" stroke={L.canvas} strokeWidth={4} vectorEffect="non-scaling-stroke" paintOrder="stroke" strokeLinejoin="round" style={{ pointerEvents: 'none', fontWeight: l.weight }}>{l.text}</text>;
    });
  };

  const handle = (el, r) => {
    const hx = el.x + Math.sin(el.facing * RAD) * r; const hy = el.y + Math.cos(el.facing * RAD) * r;
    return (
      <g>
        <line x1={el.x} y1={Y(el.y)} x2={hx} y2={Y(hy)} stroke={L.select} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        <circle cx={hx} cy={Y(hy)} r={u * 0.7} fill={L.paper} stroke={L.select} strokeWidth={2} vectorEffect="non-scaling-stroke" style={{ cursor: 'grab' }} onPointerDown={(e) => begin(e, { kind: 'turn', id: el.id })} />
      </g>
    );
  };

  const drawCamera = (el) => {
    const half = hfovOf(el.lens || 35) / 2;
    const ray = (f, at = el) => [at.x + Math.sin(f * RAD) * CONE, Y(at.y + Math.cos(f * RAD) * CONE)];
    const cone = (at, facing, dashed) => {
      const [ax, ay] = ray(facing - half, at); const [bx, by] = ray(facing + half, at);
      return <polygon points={`${at.x},${Y(at.y)} ${ax},${ay} ${bx},${by}`} fill={dashed ? 'none' : 'rgba(255,150,38,0.10)'} stroke={dashed ? 'rgba(230,120,20,0.7)' : 'rgba(230,120,20,0.55)'} strokeDasharray={dashed ? '4 4' : undefined} strokeWidth={1} vectorEffect="non-scaling-stroke" />;
    };
    const end = el.move === 'track' && el.path?.length ? el.path[el.path.length - 1] : null;
    const pushed = el.move === 'push' ? { x: el.x + Math.sin(el.facing * RAD) * (el.push ?? 1.5), y: el.y + Math.cos(el.facing * RAD) * (el.push ?? 1.5) } : null;
    return (
      <g key={el.id}>
        {cone(el, el.facing, false)}
        {el.move === 'pan' && cone(el, el.panTo ?? el.facing + 30, true)}
        {end && <>{cone(end, el.facing, true)}<line x1={el.x} y1={Y(el.y)} x2={end.x} y2={Y(end.y)} stroke={L.cone} strokeDasharray="6 4" strokeWidth={1.5} vectorEffect="non-scaling-stroke" /><rect x={end.x - u * 0.6} y={Y(end.y) - u * 0.6} width={u * 1.2} height={u * 1.2} fill={L.paper} stroke={L.cone} vectorEffect="non-scaling-stroke" style={{ cursor: 'move' }} onPointerDown={(e) => begin(e, { kind: 'track', id: el.id })} /></>}
        {pushed && <line x1={el.x} y1={Y(el.y)} x2={pushed.x} y2={Y(pushed.y)} stroke={L.cone} strokeWidth={2.5} vectorEffect="non-scaling-stroke" />}
        <g transform={`translate(${el.x} ${Y(el.y)}) rotate(${el.facing})`} style={{ cursor: 'move' }} onPointerDown={(e) => { setSelected(el.id); begin(e, { kind: 'el', id: el.id, orig: { x: el.x, y: el.y } }); }}>
          <rect x={-u * 1.1} y={-u * 0.2} width={u * 2.2} height={u * 1.5} rx={u * 0.3} fill="#2b2b2b" stroke={selected === el.id ? L.select : L.outline} strokeWidth={selected === el.id ? 2 : 1} vectorEffect="non-scaling-stroke" />
          <polygon points={`${-u * 0.7},${-u * 0.2} ${u * 0.7},${-u * 0.2} ${u * 0.4},${-u * 0.9} ${-u * 0.4},${-u * 0.9}`} fill="#5c5c5c" />
        </g>
        {keepOff(el.x, Y(el.y), u * 2.6)}
        {label(el.x, Y(el.y) + u * 2.9, selected === el.id ? `${el.order}. ${el.name}` : String(el.order), { weight: 700, id: el.id })}
        {selected === el.id && handle(el, 2.2)}
      </g>
    );
  };

  // A mover from above: one round icon in its colour, wearing its plate when it has one, with a
  // pointer the way it faces. True size when zoomed in, never smaller than a readable icon. Drag the
  // icon to move it, the pointer to turn it. A step of its path is a small numbered dot.
  const R = Math.max(FIGURE_MIN_R, u * FIGURE_UNITS);
  const figure = (el, at, facing, { step = 0, onBody, onArrow } = {}) => {
    const col = hex(el.color); const on = selected === el.id && !step;
    const r = step ? R * 0.62 : R;
    const pic = !step && el.plate && plateOf(el.plate);
    const id = `fj-face-${el.id}`;
    return (
      <g transform={`translate(${at.x} ${Y(at.y)})`}>
        {keepOff(at.x, Y(at.y), r * 2.2)}
        {on && <circle r={r * 1.3} fill={L.selectSoft} stroke={L.select} strokeWidth={2} vectorEffect="non-scaling-stroke" />}
        <polygon transform={`rotate(${facing})`} points={`0,${-r * 1.75} ${-r * 0.5},${-r * 1.02} ${r * 0.5},${-r * 1.02}`} fill={col} fillOpacity={step ? 0.55 : 1} stroke={L.outline} strokeWidth={1} vectorEffect="non-scaling-stroke" style={{ cursor: onArrow ? 'grab' : 'inherit' }} onPointerDown={onArrow} />
        <g style={{ cursor: 'move' }} onPointerDown={onBody}>
          <circle r={r} fill={col} fillOpacity={step ? 0.55 : 1} stroke={L.outline} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          {pic && <><clipPath id={id}><circle r={r * 0.84} /></clipPath><image href={pic.url} x={-r * 0.84} y={-r * 0.84} width={r * 1.68} height={r * 1.68} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} /></>}
          {step > 0 && <text y={r * 0.36} fontSize={r * 1.05} fill="#fff" textAnchor="middle" style={{ fontWeight: 700, pointerEvents: 'none' }}>{step}</text>}
        </g>
      </g>
    );
  };

  // A plated object wears its picture as a round badge at its corner.
  const thumb = (el, cx, cy) => {
    const pic = el.plate && plateOf(el.plate);
    if (!pic) return null;
    const r = u * 1.1; const id = `fj-plate-${el.id}`;
    return (
      <g style={{ pointerEvents: 'none' }}>
        {keepOff(cx, cy, r * 2)}
        <clipPath id={id}><circle cx={cx} cy={cy} r={r} /></clipPath>
        <image href={pic.url} x={cx - r} y={cy - r} width={r * 2} height={r * 2} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} />
        <circle cx={cx} cy={cy} r={r} fill="none" stroke={hex(el.color)} strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </g>
    );
  };

  // People who share a spot (one carried by another) are drawn side by side, each with their own
  // path, so every one of them can be seen and picked. Their places in the layout stay as they are.
  const folk = els.filter((e) => e.type === 'character');
  const asideOf = (el) => {
    const group = folk.filter((o) => Math.hypot(o.x - el.x, o.y - el.y) < SAME_SPOT);
    return (group.indexOf(el) - (group.length - 1) / 2) * R * SIDE_BY_SIDE;
  };
  const drawCharacter = (given) => {
    const aside = asideOf(given);
    const el = { ...given, x: given.x + aside, moves: (given.moves || []).map((m) => ({ ...m, x: m.x + aside })) };
    const pts = [{ x: el.x, y: el.y }, ...(el.moves || [])];
    // each step faces the way they walked to it
    const heading = (a, b) => ((Math.atan2(b.x - a.x, b.y - a.y) / RAD) + 360) % 360;
    return (
      <g key={el.id}>
        {pts.length > 1 && <polyline points={pts.map((p) => `${p.x},${Y(p.y)}`).join(' ')} fill="none" stroke={hex(el.color)} strokeDasharray="6 4" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
        {(el.moves || []).map((m, k) => <g key={k}>{figure(el, m, heading(pts[k], m), { step: k + 1, onBody: (e) => { setSelected(el.id); begin(e, { kind: 'step', id: el.id, k, aside }); } })}</g>)}
        {figure(el, el, el.facing || 0, {
          onBody: (e) => { setSelected(el.id); begin(e, { kind: 'el', id: el.id, orig: { x: given.x, y: given.y } }); },
          onArrow: (e) => { setSelected(el.id); begin(e, { kind: 'turn', id: el.id, aside }); },
        })}
        {label(el.x, Y(el.y) + R + u * 1.25, el.name, { id: el.id })}
      </g>
    );
  };

  const drawBox = (el) => (
    <g key={el.id}>
      <g transform={`translate(${el.x} ${Y(el.y)}) rotate(${el.facing || 0})`} style={{ cursor: 'move' }} onPointerDown={(e) => { setSelected(el.id); begin(e, { kind: 'el', id: el.id, orig: { x: el.x, y: el.y } }); }}>
        <rect x={-el.w / 2} y={-el.d / 2} width={el.w} height={el.d} fill={hex(el.color)} fillOpacity={0.9} rx={Math.min(el.w, el.d) * 0.08} stroke={selected === el.id ? L.select : L.outline} strokeWidth={selected === el.id ? 2 : 1} vectorEffect="non-scaling-stroke" />
      </g>
      {label(el.x, Y(el.y) + (el.w > el.name.length * u * LABEL_SIZE * CHAR_W ? u * 0.4 : el.d / 2 + u * 1.3), el.name, { weight: 400, id: el.id })}
      {thumb(el, el.x + el.w / 2, Y(el.y) - el.d / 2)}
      {selected === el.id && handle(el, Math.max(el.w, el.d) / 2 + 0.8)}
    </g>
  );

  const order = { set: 0, prop: 1, camera: 2, character: 3 };
  const drawn = [...els].filter((e) => order[e.type] !== undefined).sort((a, b) => order[a.type] - order[b.type]);

  const num = (value, onChange, props = {}) => <InputNumber size="small" value={value} onChange={(v) => { if (typeof v === 'number') onChange(v); }} {...props} />;

  return (
    <div className="filmjam" style={{ height: '100%', display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr) auto', gridTemplateColumns: 'minmax(0, 1fr)', minHeight: 0, minWidth: 0, overflow: 'hidden', background: L.paper }}>
      <style dangerouslySetInnerHTML={{ __html: FILMJAM_CSS }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: `1px solid ${L.line}`, flexWrap: 'wrap' }}>
        <span style={{ width: 220 }}><Input size="small" aria-label="Shot title" placeholder="Shot title" value={scene.title} onChange={(v) => setScene((s) => ({ ...s, title: v }))} /></span>
        <span style={{ width: 90 }}><Select getPopupContainer={popup} size="small" aria-label="Frame shape" value={scene.ratio} onChange={(v) => setScene((s) => ({ ...s, ratio: v }))} options={RATIOS} /></span>
        <span style={{ width: 110 }}><InputNumber size="small" aria-label="Duration in seconds" min={MIN_SECONDS} max={MAX_SECONDS} step={1} suffix="s" value={durationOf(scene)} onChange={(v) => { if (typeof v === 'number') setScene((s) => ({ ...s, seconds: v })); }} /></span>
        <span style={{ flex: 1 }} />
        {from && <span style={{ fontSize: 12.5, color: L.muted }}>from <span style={{ fontFamily: MONO, color: L.select }}>{from}</span></span>}
        {plans.length > 0 && <span style={{ width: 170 }}><Select getPopupContainer={popup} size="small" aria-label="Open a saved layout" placeholder="Open a saved layout" value={undefined} onChange={openPlan} options={plans.map((p) => ({ label: `${p.name} · ${p.label || p.scene.title || 'Layout'}`, value: p.name }))} /></span>}
        <span role="button" className="st-ghost" onClick={startOver} style={link}>Start over</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: panel ? 'minmax(0, 1fr) 280px' : 'minmax(0, 1fr)', minHeight: 0, minWidth: 0 }}>
        <div style={{ display: 'grid', gridTemplateRows: showBlockout ? 'minmax(0, 1fr) auto' : 'minmax(0, 1fr)', minHeight: 0 }}>
        <div style={{ position: 'relative', minHeight: 0, background: L.canvas }} onDragOver={(e) => { if (held.current) e.preventDefault(); }} onDrop={(e) => { if (!held.current) return; e.preventDefault(); place(held.current, world(e)); held.current = null; }}>
          <svg
            ref={svg}
            viewBox={box ? `${view.cx - view.span / 2} ${Y(view.cy) - spanH / 2} ${view.span} ${spanH}` : undefined}
            preserveAspectRatio="xMidYMid meet"
            style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: mode ? 'crosshair' : 'default', userSelect: 'none' }}
            onPointerDown={onBackground}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onWheel={onWheel}
          >
            {box && <g style={{ pointerEvents: 'none' }}>{grid}</g>}
            {box && drawn.map((el) => (el.type === 'camera' ? drawCamera(el) : el.type === 'character' ? drawCharacter(el) : drawBox(el)))}
            {box && laidOut()}
          </svg>
          <div style={{ position: 'absolute', left: 12, top: 14, right: 150, fontSize: 12, color: mode ? L.select : L.muted, pointerEvents: 'none', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {mode === 'moves' ? `Click where ${sel?.name} goes next. Done in the panel when finished.` : mode === 'track' ? `Click where ${sel?.name} tracks to.` : `Dots every ${step} m`}
          </div>
          <div style={{ position: 'absolute', right: 12, top: 10, display: 'flex', alignItems: 'center', gap: 2, padding: 3, background: L.paper, borderRadius: 8, boxShadow: L.shadow }}>
            <span role="button" aria-label="Zoom out" className="fj-tool" style={{ padding: '3px 9px', fontSize: 14 }} onClick={() => zoomBy(1.25)}>−</span>
            <span role="button" aria-label="Zoom in" className="fj-tool" style={{ padding: '3px 9px', fontSize: 14 }} onClick={() => zoomBy(0.8)}>+</span>
            <span role="button" className="fj-tool" style={{ padding: '3px 9px', fontSize: 12 }} onClick={() => fit()}>Fit</span>
            <span role="button" aria-label={panel ? 'Hide the panel' : 'Show the panel'} data-panel-toggle className="fj-tool" style={{ padding: '3px 9px', fontSize: 12 }} onClick={() => setPanel((v) => !v)}>{panel ? 'Hide panel' : 'Panel'}</span>
          </div>
        </div>
        {showBlockout && (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderTop: `1px solid ${L.line}`, background: L.paper, overflowX: 'auto' }}>
            <figure style={{ margin: 0, display: 'grid', gap: 4 }}>
              {blockout
                // eslint-disable-next-line jsx-a11y/media-has-caption
                ? <video key={blockout} src={blockout} controls autoPlay loop muted playsInline style={{ height: 200, borderRadius: 8, display: 'block', boxShadow: L.shadow, background: '#000', opacity: drawing ? 0.5 : 1 }} />
                : <div style={{ height: 200, aspectRatio: scene.ratio === '21:9' ? '21 / 9' : '16 / 9', borderRadius: 8, background: '#e9e9e6' }} />}
              <figcaption style={{ fontSize: 12, color: L.text }}>Blockout</figcaption>
            </figure>
            {(previz || rendering) && (
              <figure style={{ margin: 0, display: 'grid', gap: 4 }}>
                {previzUrl && !rendering
                  // eslint-disable-next-line jsx-a11y/media-has-caption
                  ? <video key={previzUrl} src={previzUrl} controls loop playsInline style={{ height: 200, borderRadius: 8, display: 'block', boxShadow: L.shadow, background: '#000' }} />
                  : <div style={{ height: 200, aspectRatio: scene.ratio === '21:9' ? '21 / 9' : '16 / 9', borderRadius: 8, background: '#e9e9e6', display: 'grid', placeItems: 'center', fontSize: 12, color: L.text }}>{rendering ? `Rendering ${rendering.name}…` : ''}</div>}
                <figcaption style={{ fontSize: 12, color: L.text }}><span style={{ fontFamily: MONO }}>{(rendering || previz).name}</span> previz</figcaption>
              </figure>
            )}
            <span style={{ fontSize: 12, color: L.text, lineHeight: 1.5, minWidth: 160 }}>{drawing ? 'Drawing the blockout…' : problems.length ? problems[0] : 'The blockout: what Render previz sends with the prompt. It follows every change to the layout.'}</span>
          </div>
        )}
        </div>

        {panel && <div data-panel style={{ borderLeft: `1px solid ${L.line}`, background: L.paper, padding: 14, overflowY: 'auto', minWidth: 0, display: 'grid', gap: 10, alignContent: 'start' }}>
          {earlier && <div style={{ fontSize: 12.5, color: L.text, background: '#fff7e6', borderRadius: 6, padding: '6px 8px' }}>{from && `${from} is open. `}<span role="button" className="st-ghost" onClick={backToEarlier} style={link}>Back to the board you had</span></div>}
          {!sel && (
            <>
              {cast.length > 0 && <><b style={head}>Cast</b><div style={tiles(4)}>{cast.map((r) => tile({ label: r.title, type: 'character', more: { name: r.title, plate: wordOf(r) } }, <img src={thumbOf(r.url, 160)} alt="" loading="lazy" decoding="async" draggable={false} style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 8, display: 'block' }} />, r.name))}</div></>}
              <b style={head}>Add</b>
              <div style={tiles(4)}>{ADD.map((it) => tile(it, it.preset ? footprint(it.preset) : ICONS[it.type]))}</div>
              <b style={head}>Templates</b>
              <div style={tiles(2)}>{TEMPLATES.map((t) => <span key={t.key} role="button" className="fj-tool" onClick={() => loadTemplate(t)} style={tileStyle}><Plan scene={t.scene} /><span style={tileName}>{t.name}</span></span>)}</div>
            </>
          )}
          {sel && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: L.ink }}><b style={{ textTransform: 'capitalize' }}>{sel.type === 'set' || sel.type === 'prop' ? sel.preset || sel.type : sel.type}</b><span style={{ flex: 1 }} /><span role="button" className="st-ghost" onClick={() => remove(sel.id)} style={link}>Delete</span></div>
              <Field label="Name"><Input size="small" value={sel.name} onChange={(v) => change(sel.id, { name: v })} /></Field>
              {sel.type !== 'camera' && (
                <Field label="Colour">
                  <span style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {PALETTE.map((c) => <span key={c} role="button" title={c} aria-label={c} onClick={() => change(sel.id, { color: c })} style={{ width: 18, height: 18, borderRadius: 9, background: hex(c), cursor: 'pointer', boxShadow: sel.color === c ? `0 0 0 2px #fff, 0 0 0 4px ${L.select}` : 'inset 0 0 0 1px rgba(0,0,0,0.25)' }} />)}
                  </span>
                </Field>
              )}
              {PLATED.includes(sel.type) && (
                <Field label="Looks like">
                  <span style={{ display: 'grid', gap: 6 }}>
                    <RefField tone="light" ariaLabel="Looks like" kinds={['image']} results={results} library={library} onBrowse={onBrowse} onUseLibrary={onUseLibrary} placeholder="The picture this shape becomes" value={sel.plate || ''} onChange={(v) => change(sel.id, { plate: v || undefined })} />
                    {plateOf(sel.plate) && <img src={thumbOf(plateOf(sel.plate).url, 480)} alt={sel.plate} decoding="async" style={{ width: '100%', maxHeight: 140, objectFit: 'contain', borderRadius: 6, background: '#efefec' }} />}
                  </span>
                </Field>
              )}
              <Field label="Facing °">{num(sel.facing || 0, (v) => change(sel.id, { facing: ((v % 360) + 360) % 360 }), { step: 5 })}</Field>
              <Field label="Position m"><span style={{ display: 'flex', gap: 6 }}>{num(sel.x, (v) => change(sel.id, { x: v }), { step: 0.1, prefix: 'x' })}{num(sel.y, (v) => change(sel.id, { y: v }), { step: 0.1, prefix: 'y' })}</span></Field>

              {(sel.type === 'set' || sel.type === 'prop') && (
                <>
                  <Field label="Width m">{num(sel.w, (v) => change(sel.id, { w: v }), { step: 0.1, min: 0.05 })}</Field>
                  <Field label="Depth m">{num(sel.d, (v) => change(sel.id, { d: v }), { step: 0.1, min: 0.05 })}</Field>
                  <Field label="Height m">{num(sel.h, (v) => change(sel.id, { h: v }), { step: 0.1, min: 0.05 })}</Field>
                </>
              )}

              {sel.type === 'character' && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', fontSize: 13, color: L.ink }}>
                    <b>Moves</b><span style={{ flex: 1 }} />
                    <span role="button" className="st-ghost" onClick={() => setMode(mode === 'moves' ? null : 'moves')} style={{ ...link, color: mode === 'moves' ? L.select : L.text }}>{mode === 'moves' ? 'Done' : '+ Add moves'}</span>
                  </div>
                  {(sel.moves || []).map((m, k) => (
                    <div key={k} style={{ display: 'grid', gridTemplateColumns: '18px minmax(0, 1fr) auto', gap: 6, alignItems: 'center' }}>
                      <span style={{ fontFamily: MONO, fontSize: 12, color: hex(sel.color) }}>{k + 1}</span>
                      <Input size="small" placeholder="What they do" value={m.action} onChange={(v) => change(sel.id, { moves: sel.moves.map((x, i) => (i === k ? { ...x, action: v } : x)) })} />
                      <span role="button" className="st-ghost" onClick={() => change(sel.id, { moves: sel.moves.filter((_, i) => i !== k).map((x, i) => ({ ...x, step: i + 1 })) })} style={link}>✕</span>
                    </div>
                  ))}
                  {(sel.moves || []).length > 0 && els.filter((e) => e.type === 'camera').length > 1 && (
                    <Field label="During camera">
                      <Select getPopupContainer={popup} size="small" value={sel.moves[0].shot || ''} onChange={(v) => change(sel.id, { moves: sel.moves.map((x) => ({ ...x, shot: v || undefined })) })} options={[{ label: 'the first camera', value: '' }, ...els.filter((e) => e.type === 'camera').sort((a, b) => a.order - b.order).map((c) => ({ label: `${c.order}. ${c.name}`, value: c.id }))]} />
                    </Field>
                  )}
                </div>
              )}

              {sel.type === 'camera' && (
                <>
                  <Field label="Lens mm">{num(sel.lens, (v) => change(sel.id, { lens: v }), { min: 8, max: 800, step: 5 })}</Field>
                  <div style={{ fontSize: 12, color: L.muted, lineHeight: 1.45 }}>{lensWords(sel.lens || 35)}</div>
                  <Field label="Height m">{num(sel.height, (v) => change(sel.id, { height: v }), { min: 0.1, step: 0.1 })}</Field>
                  <Field label="Order">{num(sel.order, (v) => change(sel.id, { order: v }), { min: 1, step: 1 })}</Field>
                  <Field label="Move">
                    <Select getPopupContainer={popup} size="small" value={sel.move || 'static'} onChange={(v) => { change(sel.id, { move: v }); if (v === 'track' && !sel.path?.length) setMode('track'); }} options={['static', 'push', 'pan', 'track']} />
                  </Field>
                  {sel.move === 'push' && <Field label="Push in m">{num(sel.push ?? 1.5, (v) => change(sel.id, { push: v }), { min: 0.1, step: 0.1 })}</Field>}
                  {sel.move === 'pan' && <Field label="Pans to °">{num(sel.panTo ?? ((sel.facing || 0) + 30), (v) => change(sel.id, { panTo: v }), { step: 5 })}</Field>}
                  {sel.move === 'track' && <span role="button" className="st-ghost" onClick={() => setMode('track')} style={link}>{sel.path?.length ? 'Click a new end point' : 'Click the end point on the plan'}</span>}
                </>
              )}
            </>
          )}

        </div>}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderTop: `1px solid ${L.line}`, background: L.paper, flexWrap: 'wrap', minWidth: 0 }}>
        <span style={{ fontSize: 12.5, color: problems.length ? L.warn : L.muted, flex: '1 1 160px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={problems.join(' ')}>
          {problems.length ? problems[0] : [(() => { const n = els.filter((e) => e.type === 'camera').length; return n > 1 ? `${n} cameras, about ${Math.round((durationOf(scene) / n) * 10) / 10} s each` : n === 1 ? '1 camera' : ''; })(), lookWaits].filter(Boolean).join(' · ')}
        </span>
        <Button size="small" onClick={() => setShowBlockout((v) => !v)}>{showBlockout ? 'Hide blockout' : 'Show blockout'}</Button>
        {shot && PASS_STEPS.map((p) => <Button key={p.pass} size="small" data-pass={p.pass} loading={busy === p.pass} disabled={!!busy && busy !== p.pass} onClick={() => runPass(p.pass)}>{p.label}</Button>)}
        <Button size="small" type="primary" loading={busy === 'render'} disabled={!!busy && busy !== 'render'} onClick={render}>Render previz</Button>
        <Button size="small" loading={busy === 'look'} disabled={(!!busy && busy !== 'look') || !!lookWaits} onClick={lookPass}>Render with looks</Button>
      </div>
    </div>
  );
};
