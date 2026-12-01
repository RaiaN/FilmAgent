import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Dropdown, Input, InputNumber, Menu, Message, Select, Switch } from '@arco-design/web-react';
import { C, MONO } from '../studio/ui';
import { PALETTE, PALETTE_RGB, PRESETS, sceneProblems, normalizeScene } from '../../utils/film/scene/format';
import { hfovOf, lensWords } from '../../utils/film/scene/geometry';

// THE SCENE WORKBENCH: a top-down layout of one scene in metres. Place characters, cameras and set
// pieces, give each a colour, drag to move, drag the handle to turn, click out a character's moves and
// a camera's track. The layout is data: Preview frames draws what each camera sees, Write prompt shows
// the prompt the layout makes, and Render previz keeps the layout as a plan and asks the session to
// render it.

const SET_PRESETS = ['wall', 'door', 'window', 'building', 'tree'];
const RAD = Math.PI / 180;
const CONE = 14; // metres a camera's view is drawn out to
const hex = (c) => `rgb(${(PALETTE_RGB[c] || PALETTE_RGB.grey).join(',')})`;
const snap = (v) => Math.round(v * 10) / 10;
const popup = (node) => node.closest('.studio') || document.body;
const draftKey = (project) => `film-scene-draft:${project || 'none'}`;

const firstScene = () => ({ title: '', ratio: '16:9', elements: [{ id: 'cam1', type: 'camera', name: 'Camera 1', color: 'grey', x: 0, y: -6, facing: 0, lens: 35, height: 1.5, move: 'static', seconds: 5, order: 1 }] });

const loadDraft = (project) => {
  try { const s = JSON.parse(localStorage.getItem(draftKey(project)) || 'null'); return s?.scene ? s : null; } catch { return null; }
};

const Field = ({ label, children }) => (
  <label style={{ display: 'grid', gridTemplateColumns: '84px minmax(0, 1fr)', alignItems: 'center', gap: 8, fontSize: 12.5, color: C.text }}>
    <span>{label}</span>{children}
  </label>
);

const link = { cursor: 'pointer', textDecoration: 'underline', fontSize: 12.5, color: C.text };

export const SceneBoard = ({ project, plans = [], say, tool }) => {
  const saved = useMemo(() => loadDraft(project), [project]);
  const [scene, setScene] = useState(saved?.scene || firstScene());
  const [from, setFrom] = useState(saved?.from || '');
  const [selected, setSelected] = useState(null);
  const [mode, setMode] = useState(null); // 'moves' | 'track' while clicking points on the plan
  const [view, setView] = useState({ cx: 0, cy: 2, span: 24 });
  const [withFrames, setWithFrames] = useState(true);
  const [frames, setFrames] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState('');
  const svg = useRef(null);
  const drag = useRef(null);

  useEffect(() => { localStorage.setItem(draftKey(project), JSON.stringify({ scene, from })); }, [project, scene, from]);
  // what was shown belongs to the layout it was made from
  useEffect(() => { setFrames(null); setPrompt(''); }, [scene, withFrames]);

  const problems = sceneProblems(scene);
  const els = scene.elements;
  const sel = els.find((e) => e.id === selected) || null;
  const change = (id, patch) => setScene((s) => ({ ...s, elements: s.elements.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
  const remove = (id) => { setScene((s) => ({ ...s, elements: s.elements.filter((e) => e.id !== id) })); setSelected(null); setMode(null); };
  // The keys a board answers, as in FigJam: Delete or Backspace removes what is selected, Esc lets go.
  // Typing in a field keeps its keys.
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === 'Escape') { if (mode) setMode(null); else setSelected(null); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected && scene.elements.some((x) => x.id === selected)) { e.preventDefault(); remove(selected); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const idFor = (type) => { let n = 1; while (els.some((e) => e.id === `${type}${n}`)) n += 1; return `${type}${n}`; };

  const add = (type, preset) => {
    const id = idFor(type === 'set' || type === 'prop' ? preset : type);
    const at = { x: snap(view.cx), y: snap(view.cy) };
    const count = els.filter((e) => e.type === type).length + 1;
    let el;
    if (type === 'character') {
      const used = new Set(els.filter((e) => e.type === 'character').map((e) => e.color));
      el = { id, type, name: `Character ${count}`, color: PALETTE.find((c) => !used.has(c) && c !== 'grey') || 'white', ...at, facing: 0, moves: [] };
    } else if (type === 'camera') {
      const order = Math.max(0, ...els.filter((e) => e.type === 'camera').map((e) => e.order || 0)) + 1;
      el = { id, type, name: `Camera ${order}`, color: 'grey', x: at.x, y: snap(view.cy - 6), facing: 0, lens: 35, height: 1.5, move: 'static', seconds: 5, order };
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
      const deg = Math.atan2(p.x - el.x, p.y - el.y) / RAD;
      change(d.id, { facing: ((Math.round(deg / 5) * 5) % 360 + 360) % 360 });
    } else if (d.kind === 'step') {
      const el = els.find((x) => x.id === d.id);
      change(d.id, { moves: el.moves.map((m, k) => (k === d.k ? { ...m, x: snap(p.x), y: snap(p.y) } : m)) });
    } else if (d.kind === 'track') {
      change(d.id, { path: [{ x: snap(p.x), y: snap(p.y) }] });
    }
  };
  const onUp = () => { drag.current = null; };
  const zoomBy = (f) => setView((v) => ({ ...v, span: Math.min(200, Math.max(4, v.span * f)) }));
  // Frame every element, with room around them.
  const fit = () => {
    const pts = els.flatMap((e) => [e, ...(e.moves || []), ...(e.path || [])]);
    if (!pts.length) return;
    const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y);
    const w = Math.max(...xs) - Math.min(...xs); const h = Math.max(...ys) - Math.min(...ys);
    setView({ cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, span: Math.min(200, Math.max(6, w * 1.4, (h / 0.62) * 1.4)) });
  };
  const onWheel = (e) => setView((v) => ({ ...v, span: Math.min(200, Math.max(4, v.span * (e.deltaY > 0 ? 1.12 : 1 / 1.12))) }));

  const run = async (what, fn) => {
    if (problems.length) { Message.error(problems[0]); return; }
    setBusy(what);
    try { await fn(); } catch (e) { Message.error({ content: e.message, duration: 8000 }); }
    setBusy('');
  };
  const previewFrames = () => run('frames', async () => {
    const res = await fetch('/api/film/scene-frames', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scene }) });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || 'The frames could not be drawn.');
    const cams = normalizeScene(scene).elements.filter((x) => x.type === 'camera').sort((a, b) => a.order - b.order);
    setFrames(out.frames.map((f) => ({ ...f, shot: cams.findIndex((c) => c.id === f.camera) + 1, name: cams.find((c) => c.id === f.camera)?.name })));
  });
  const writePrompt = () => run('prompt', async () => {
    const out = await tool('previz_video', { project, scene, frames: withFrames, dry_run: true });
    setPrompt(out.prompt);
  });
  const render = () => run('render', async () => {
    const { name } = await tool('save_scene', { project, scene, ...(from ? { from } : {}) });
    setFrom(name);
    // The button renders: the layout's own tool starts the take, so no model decides how. The
    // session is then told which take it is, to watch it and say how it matches the layout.
    // the prompt shown under Write prompt is for this very layout (any change clears it): it renders as read
    const out = await tool('previz_video', { project, plan: name, frames: withFrames, ...(prompt ? { prompt } : {}) });
    Message.success(`${out.name} is rendering from ${name}.`);
    await say(`@${out.name} is the previz of @${name}${withFrames ? ', with its layout frames' : ', from the prompt only'}, started from the Scene view. Wait for it, look at it, and tell me in a few lines whether people and cameras are where the layout puts them.`);
  });
  const openPlan = (name) => {
    const p = plans.find((x) => x.name === name);
    if (!p) return;
    setScene({ title: p.scene.title || '', ratio: p.scene.ratio || '16:9', elements: p.scene.elements });
    setFrom(name);
    setSelected(null);
    setMode(null);
  };
  const startOver = () => { setScene(firstScene()); setFrom(''); setSelected(null); setMode(null); };

  // the plan's drawing scale: text and handles keep their size on screen as you zoom
  const u = view.span / 60;
  const spanH = view.span * 0.62;
  const Y = (y) => -y;
  const grid = [];
  const step = view.span > 60 ? 10 : view.span > 24 ? 5 : 1;
  for (let x = Math.floor((view.cx - view.span) / step) * step; x <= view.cx + view.span; x += step) grid.push(<line key={`x${x}`} x1={x} x2={x} y1={Y(view.cy - spanH)} y2={Y(view.cy + spanH)} stroke={x === 0 ? '#3a404a' : '#22262d'} strokeWidth={1} vectorEffect="non-scaling-stroke" />);
  for (let y = Math.floor((view.cy - spanH) / step) * step; y <= view.cy + spanH; y += step) grid.push(<line key={`y${y}`} y1={Y(y)} y2={Y(y)} x1={view.cx - view.span} x2={view.cx + view.span} stroke={y === 0 ? '#3a404a' : '#22262d'} strokeWidth={1} vectorEffect="non-scaling-stroke" />);

  const handle = (el, r) => {
    const hx = el.x + Math.sin(el.facing * RAD) * r; const hy = el.y + Math.cos(el.facing * RAD) * r;
    return (
      <g>
        <line x1={el.x} y1={Y(el.y)} x2={hx} y2={Y(hy)} stroke={C.accent} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        <circle cx={hx} cy={Y(hy)} r={u * 0.55} fill={C.accent} style={{ cursor: 'grab' }} onPointerDown={(e) => begin(e, { kind: 'turn', id: el.id })} />
      </g>
    );
  };

  const drawCamera = (el) => {
    const half = hfovOf(el.lens || 35) / 2;
    const ray = (f, at = el) => [at.x + Math.sin(f * RAD) * CONE, Y(at.y + Math.cos(f * RAD) * CONE)];
    const cone = (at, facing, dashed) => {
      const [ax, ay] = ray(facing - half, at); const [bx, by] = ray(facing + half, at);
      return <polygon points={`${at.x},${Y(at.y)} ${ax},${ay} ${bx},${by}`} fill={dashed ? 'none' : 'rgba(255,150,38,0.07)'} stroke={dashed ? 'rgba(255,150,38,0.5)' : 'rgba(255,150,38,0.35)'} strokeDasharray={dashed ? '4 4' : undefined} strokeWidth={1} vectorEffect="non-scaling-stroke" />;
    };
    const end = el.move === 'track' && el.path?.length ? el.path[el.path.length - 1] : null;
    const pushed = el.move === 'push' ? { x: el.x + Math.sin(el.facing * RAD) * (el.push ?? 1.5), y: el.y + Math.cos(el.facing * RAD) * (el.push ?? 1.5) } : null;
    return (
      <g key={el.id}>
        {cone(el, el.facing, false)}
        {el.move === 'pan' && cone(el, el.panTo ?? el.facing + 30, true)}
        {end && <>{cone(end, el.facing, true)}<line x1={el.x} y1={Y(el.y)} x2={end.x} y2={Y(end.y)} stroke={C.accent} strokeDasharray="6 4" strokeWidth={1.5} vectorEffect="non-scaling-stroke" /><rect x={end.x - u * 0.6} y={Y(end.y) - u * 0.6} width={u * 1.2} height={u * 1.2} fill="none" stroke={C.accent} vectorEffect="non-scaling-stroke" style={{ cursor: 'move' }} onPointerDown={(e) => begin(e, { kind: 'track', id: el.id })} /></>}
        {pushed && <line x1={el.x} y1={Y(el.y)} x2={pushed.x} y2={Y(pushed.y)} stroke={C.accent} strokeWidth={2.5} vectorEffect="non-scaling-stroke" />}
        <g transform={`translate(${el.x} ${Y(el.y)}) rotate(${el.facing})`} style={{ cursor: 'move' }} onPointerDown={(e) => { setSelected(el.id); begin(e, { kind: 'el', id: el.id, orig: { x: el.x, y: el.y } }); }}>
          <rect x={-u * 1.1} y={-u * 0.2} width={u * 2.2} height={u * 1.5} rx={u * 0.2} fill="#d9dbe0" stroke={selected === el.id ? C.accent : '#000'} strokeWidth={selected === el.id ? 2 : 1} vectorEffect="non-scaling-stroke" />
          <polygon points={`${-u * 0.7},${-u * 0.2} ${u * 0.7},${-u * 0.2} ${u * 0.4},${-u * 0.9} ${-u * 0.4},${-u * 0.9}`} fill="#9da1a8" />
        </g>
        <text x={el.x} y={Y(el.y) + u * 2.6} fontSize={u * 1.15} fill={C.ink} textAnchor="middle" style={{ pointerEvents: 'none', fontWeight: 700 }}>{el.order}. {el.name}</text>
        {selected === el.id && handle(el, 2.2)}
      </g>
    );
  };

  // A person seen from above: shoulders, a head, and an arrow the way they face. Drawn at true size
  // when zoomed in, never smaller than a readable icon when zoomed out. Drag the body to move them,
  // the arrow to turn them.
  const figureScale = Math.max(1, (u * 3.2) / 0.6);
  const figure = (el, at, facing, { ghost = false, onBody, onArrow } = {}) => {
    const k = figureScale; const col = hex(el.color); const on = selected === el.id && !ghost;
    return (
      <g transform={`translate(${at.x} ${Y(at.y)}) rotate(${facing}) scale(${k})`} opacity={ghost ? 0.45 : 1}>
        {on && <circle r={0.52} fill="none" stroke={C.accent} strokeWidth={2} vectorEffect="non-scaling-stroke" />}
        <g style={{ cursor: 'move' }} onPointerDown={onBody}>
          <circle r={0.5} fill="transparent" />
          <ellipse cx={0} cy={0.04} rx={0.3} ry={0.14} fill={col} stroke="#000" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <circle cx={0} cy={-0.01} r={0.12} fill={col} stroke="#000" strokeWidth={1} vectorEffect="non-scaling-stroke" style={{ filter: 'brightness(1.25)' }} />
        </g>
        <polygon points="0,-0.62 -0.15,-0.34 0.15,-0.34" fill={col} stroke="#000" strokeWidth={1} vectorEffect="non-scaling-stroke" style={{ cursor: onArrow ? 'grab' : 'inherit' }} onPointerDown={onArrow} />
      </g>
    );
  };

  const drawCharacter = (el) => {
    const pts = [{ x: el.x, y: el.y }, ...(el.moves || [])];
    // each step faces the way they walked to it
    const heading = (a, b) => ((Math.atan2(b.x - a.x, b.y - a.y) / RAD) + 360) % 360;
    return (
      <g key={el.id}>
        {pts.length > 1 && <polyline points={pts.map((p) => `${p.x},${Y(p.y)}`).join(' ')} fill="none" stroke={hex(el.color)} strokeDasharray="6 4" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
        {(el.moves || []).map((m, k) => (
          <g key={k}>
            {figure(el, m, heading(pts[k], m), { ghost: true, onBody: (e) => { setSelected(el.id); begin(e, { kind: 'step', id: el.id, k }); } })}
            <text x={m.x} y={Y(m.y) - figureScale * 0.75} fontSize={u * 1.1} fill={hex(el.color)} textAnchor="middle" style={{ pointerEvents: 'none', fontWeight: 700 }}>{k + 1}</text>
          </g>
        ))}
        {figure(el, el, el.facing || 0, {
          onBody: (e) => { setSelected(el.id); begin(e, { kind: 'el', id: el.id, orig: { x: el.x, y: el.y } }); },
          onArrow: (e) => { setSelected(el.id); begin(e, { kind: 'turn', id: el.id }); },
        })}
        <text x={el.x} y={Y(el.y) + figureScale * 0.5 + u * 1.2} fontSize={u * 1.1} fill={C.ink} textAnchor="middle" style={{ pointerEvents: 'none' }}>{el.name}</text>
      </g>
    );
  };

  const drawBox = (el) => (
    <g key={el.id}>
      <g transform={`translate(${el.x} ${Y(el.y)}) rotate(${el.facing || 0})`} style={{ cursor: 'move' }} onPointerDown={(e) => { setSelected(el.id); begin(e, { kind: 'el', id: el.id, orig: { x: el.x, y: el.y } }); }}>
        <rect x={-el.w / 2} y={-el.d / 2} width={el.w} height={el.d} fill={hex(el.color)} fillOpacity={0.85} stroke={selected === el.id ? C.accent : '#000'} strokeWidth={selected === el.id ? 2 : 1} vectorEffect="non-scaling-stroke" />
      </g>
      <text x={el.x} y={Y(el.y) + u * 0.4} fontSize={u * 1.05} fill="#111" textAnchor="middle" style={{ pointerEvents: 'none' }}>{el.name}</text>
      {selected === el.id && handle(el, Math.max(el.w, el.d) / 2 + 0.8)}
    </g>
  );

  const order = { set: 0, prop: 1, camera: 2, character: 3 };
  const drawn = [...els].filter((e) => order[e.type] !== undefined).sort((a, b) => order[a.type] - order[b.type]);

  const num = (value, onChange, props = {}) => <InputNumber size="small" value={value} onChange={(v) => { if (typeof v === 'number') onChange(v); }} {...props} />;

  return (
    <div style={{ height: '100%', display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr) auto', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: `1px solid ${C.line}`, flexWrap: 'wrap' }}>
        <span style={{ width: 220 }}><Input size="small" aria-label="Scene title" placeholder="Scene title" value={scene.title} onChange={(v) => setScene((s) => ({ ...s, title: v }))} /></span>
        <span style={{ width: 90 }}><Select getPopupContainer={popup} size="small" aria-label="Frame shape" value={scene.ratio} onChange={(v) => setScene((s) => ({ ...s, ratio: v }))} options={['16:9', '21:9']} /></span>
        <span style={{ width: 1, height: 20, background: C.line }} />
        <Button size="small" onClick={() => add('character')}>+ Character</Button>
        <Button size="small" onClick={() => add('camera')}>+ Camera</Button>
        <Dropdown trigger="click" getPopupContainer={popup} droplist={(
          <Menu onClickMenuItem={(p) => add(SET_PRESETS.includes(p) ? 'set' : 'prop', p)}>
            {Object.keys(PRESETS).map((p) => <Menu.Item key={p} style={{ textTransform: 'capitalize' }}>{p}</Menu.Item>)}
          </Menu>
        )}>
          <Button size="small">+ Object ▾</Button>
        </Dropdown>
        <span style={{ flex: 1 }} />
        {from && <span style={{ fontSize: 12.5, color: C.muted }}>from <span style={{ fontFamily: MONO, color: C.accent }}>{from}</span></span>}
        {plans.length > 0 && <span style={{ width: 170 }}><Select getPopupContainer={popup} size="small" aria-label="Open a saved layout" placeholder="Open a saved layout" value={undefined} onChange={openPlan} options={plans.map((p) => ({ label: `${p.name} · ${p.label || p.scene.title || 'Scene'}`, value: p.name }))} /></span>}
        <span role="button" className="st-ghost" onClick={startOver} style={link}>Start over</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 300px', minHeight: 0 }}>
        <div style={{ display: 'grid', gridTemplateRows: frames ? 'minmax(0, 1fr) auto' : 'minmax(0, 1fr)', minHeight: 0 }}>
        <div style={{ position: 'relative', minHeight: 0, background: '#0b0c0f' }}>
          <svg
            ref={svg}
            viewBox={`${view.cx - view.span / 2} ${Y(view.cy) - spanH / 2} ${view.span} ${spanH}`}
            preserveAspectRatio="xMidYMid meet"
            style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: mode ? 'crosshair' : 'default', userSelect: 'none' }}
            onPointerDown={onBackground}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onWheel={onWheel}
          >
            <g style={{ pointerEvents: 'none' }}>{grid}</g>
            {drawn.map((el) => (el.type === 'camera' ? drawCamera(el) : el.type === 'character' ? drawCharacter(el) : drawBox(el)))}
          </svg>
          <div style={{ position: 'absolute', right: 10, top: 10, display: 'flex', gap: 4 }}>
            <Button size="mini" aria-label="Zoom out" onClick={() => zoomBy(1.25)}>−</Button>
            <Button size="mini" aria-label="Zoom in" onClick={() => zoomBy(0.8)}>+</Button>
            <Button size="mini" onClick={fit}>Fit</Button>
          </div>
          <div style={{ position: 'absolute', left: 12, bottom: 10, fontSize: 12, color: C.muted, pointerEvents: 'none' }}>
            {mode === 'moves' ? `Click where ${sel?.name} goes next. Done in the panel when finished.` : mode === 'track' ? `Click where ${sel?.name} tracks to.` : `Grid ${step} m · scroll to zoom · drag empty space to pan · north is up`}
          </div>
        </div>
        {frames && (
          <div style={{ display: 'flex', gap: 10, padding: '10px 12px', overflowX: 'auto', borderTop: `1px solid ${C.line}` }}>
            {frames.map((f) => (
              <a key={`${f.camera}-${f.phase}`} href={f.url} target="_blank" rel="noreferrer" style={{ display: 'grid', gap: 4, flex: '0 0 auto', textDecoration: 'none' }}>
                <span style={{ fontSize: 12, color: C.text }}>Shot {f.shot} · {f.name} · {f.phase}</span>
                <img src={f.url} alt={`Shot ${f.shot} ${f.phase}`} style={{ height: 150, borderRadius: 6, display: 'block' }} />
              </a>
            ))}
          </div>
        )}
        </div>

        <div style={{ borderLeft: `1px solid ${C.line}`, padding: 14, overflowY: 'auto', display: 'grid', gap: 10, alignContent: 'start' }}>
          {!sel && <div style={{ fontSize: 13, color: C.text }}>Add characters, cameras and objects above, then click one to set it up. A character’s name is the one in Cast & World.</div>}
          {sel && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: C.ink }}><b style={{ textTransform: 'capitalize' }}>{sel.type === 'set' || sel.type === 'prop' ? sel.preset || sel.type : sel.type}</b><span style={{ flex: 1 }} /><span role="button" className="st-ghost" onClick={() => remove(sel.id)} style={link}>Delete</span></div>
              <Field label="Name"><Input size="small" value={sel.name} onChange={(v) => change(sel.id, { name: v })} /></Field>
              {sel.type !== 'camera' && (
                <Field label="Colour">
                  <span style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {PALETTE.map((c) => <span key={c} role="button" title={c} aria-label={c} onClick={() => change(sel.id, { color: c })} style={{ width: 18, height: 18, borderRadius: 9, background: hex(c), cursor: 'pointer', boxShadow: sel.color === c ? `0 0 0 2px ${C.bg}, 0 0 0 4px ${C.accent}` : 'inset 0 0 0 1px rgba(0,0,0,0.4)' }} />)}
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
                  <div style={{ display: 'flex', alignItems: 'center', fontSize: 13, color: C.ink }}>
                    <b>Moves</b><span style={{ flex: 1 }} />
                    <span role="button" className="st-ghost" onClick={() => setMode(mode === 'moves' ? null : 'moves')} style={{ ...link, color: mode === 'moves' ? C.accent : C.text }}>{mode === 'moves' ? 'Done' : '+ Add moves'}</span>
                  </div>
                  {(sel.moves || []).map((m, k) => (
                    <div key={k} style={{ display: 'grid', gridTemplateColumns: '18px minmax(0, 1fr) auto', gap: 6, alignItems: 'center' }}>
                      <span style={{ fontFamily: MONO, fontSize: 12, color: hex(sel.color) }}>{k + 1}</span>
                      <Input size="small" placeholder="What they do, e.g. walks to the table" value={m.action} onChange={(v) => change(sel.id, { moves: sel.moves.map((x, i) => (i === k ? { ...x, action: v } : x)) })} />
                      <span role="button" className="st-ghost" onClick={() => change(sel.id, { moves: sel.moves.filter((_, i) => i !== k).map((x, i) => ({ ...x, step: i + 1 })) })} style={link}>✕</span>
                    </div>
                  ))}
                  {(sel.moves || []).length > 0 && els.filter((e) => e.type === 'camera').length > 1 && (
                    <Field label="During shot">
                      <Select getPopupContainer={popup} size="small" value={sel.moves[0].shot || ''} onChange={(v) => change(sel.id, { moves: sel.moves.map((x) => ({ ...x, shot: v || undefined })) })} options={[{ label: 'the first shot', value: '' }, ...els.filter((e) => e.type === 'camera').sort((a, b) => a.order - b.order).map((c) => ({ label: `${c.order}. ${c.name}`, value: c.id }))]} />
                    </Field>
                  )}
                </div>
              )}

              {sel.type === 'camera' && (
                <>
                  <Field label="Lens mm">{num(sel.lens, (v) => change(sel.id, { lens: v }), { min: 8, max: 800, step: 5 })}</Field>
                  <div style={{ fontSize: 12, color: C.muted, lineHeight: 1.45 }}>{lensWords(sel.lens || 35)}</div>
                  <Field label="Height m">{num(sel.height, (v) => change(sel.id, { height: v }), { min: 0.1, step: 0.1 })}</Field>
                  <Field label="Seconds">{num(sel.seconds, (v) => change(sel.id, { seconds: v }), { min: 2, max: 30, step: 1 })}</Field>
                  <Field label="Cut order">{num(sel.order, (v) => change(sel.id, { order: v }), { min: 1, step: 1 })}</Field>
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

          {prompt && (
            <div style={{ display: 'grid', gap: 6, borderTop: `1px solid ${C.line}`, paddingTop: 10 }}>
              <b style={{ fontSize: 13, color: C.ink }}>Prompt {withFrames ? 'with frames' : 'alone'}</b>
              <div style={{ fontSize: 12, color: C.text, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{prompt}</div>
            </div>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', borderTop: `1px solid ${C.line}` }}>
        <span style={{ fontSize: 12.5, color: problems.length ? C.warn : C.muted, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={problems.join(' ')}>
          {problems.length ? problems[0] : `${els.filter((e) => e.type === 'camera').length} camera(s) · ${els.filter((e) => e.type === 'camera').reduce((n, c) => n + (c.seconds || 0), 0)} s`}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: C.text }}><Switch size="small" checked={withFrames} onChange={setWithFrames} /> Send layout frames</span>
        <Button size="small" loading={busy === 'frames'} disabled={!!busy && busy !== 'frames'} onClick={previewFrames}>Preview frames</Button>
        <Button size="small" loading={busy === 'prompt'} disabled={!!busy && busy !== 'prompt'} onClick={writePrompt}>Write prompt</Button>
        <Button size="small" type="primary" loading={busy === 'render'} disabled={!!busy && busy !== 'render'} onClick={render}>Render previz</Button>
      </div>
    </div>
  );
};
