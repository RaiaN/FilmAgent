import { useEffect, useRef, useState } from 'react';
import { Button, Input } from '@arco-design/web-react';
import { C, MONO } from '../studio/ui';
import { usePlayable } from './usePlayable';
import { RefField } from './RefPicker';

// THE EDIT VIDEO WORKBENCH: scrub to any frame, paint a mark over what changes, say what it becomes.
// Each mark has its own colour; together they make one region map, black where nothing changes. A
// mark says WHICH thing changes, so the change follows it through the whole take. It renders
// nothing: "Use this" hands the map and the notes to the session, which writes and renders the edit.
const COLOURS = [['red', '#ff2a2a'], ['blue', '#1f6bff'], ['green', '#18c35a'], ['yellow', '#ffd400'], ['magenta', '#ff2bd6'], ['cyan', '#00d8ff']];
const BRUSH = 0.045; // of the frame's width

const paint = (g, marks, width, height, alpha) => {
  marks.forEach((m) => {
    g.strokeStyle = m.hex;
    g.globalAlpha = alpha;
    g.lineWidth = BRUSH * width;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    m.strokes.forEach((pts) => {
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p.x * width, p.y * height) : g.moveTo(p.x * width, p.y * height)));
      if (pts.length === 1) g.lineTo(pts[0].x * width + 0.1, pts[0].y * height);
      g.stroke();
    });
  });
  g.globalAlpha = 1;
};

// The region map at the take's own size: each mark solid in its colour on black.
const bakeMap = (marks, width, height) => {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, width, height);
  paint(g, marks, width, height, 1);
  return c.toDataURL('image/png');
};

const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export const EditVideo = ({ result, words = '', results = [], library = [], onBrowse, onUseLibrary, onCancel, onUse }) => {
  const { url, problem: copyProblem } = usePlayable(result);
  const [marks, setMarks] = useState([{ color: COLOURS[0][0], hex: COLOURS[0][1], strokes: [], note: words, ref: '' }]);
  const [active, setActive] = useState(0);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(result.seconds || 0);
  const [playing, setPlaying] = useState(false);
  const [problem, setProblem] = useState('');
  const [sending, setSending] = useState(false);
  const video = useRef(null);
  const canvas = useRef(null);
  const drawing = useRef(false);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.width = Math.max(1, Math.round(r.width));
    c.height = Math.max(1, Math.round(r.height));
    const g = c.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, c.width, c.height);
    paint(g, marks, c.width, c.height, 0.45);
  }, [marks, url]);

  const point = (e) => {
    const r = canvas.current.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const change = (i, patch) => setMarks((ms) => ms.map((m, k) => (k === i ? { ...m, ...patch } : m)));
  const addStroke = (p) => setMarks((ms) => ms.map((m, k) => (k === active ? { ...m, strokes: [...m.strokes, [p]] } : m)));
  const extend = (p) => setMarks((ms) => ms.map((m, k) => {
    if (k !== active) return m;
    const strokes = m.strokes.slice();
    strokes[strokes.length - 1] = [...strokes[strokes.length - 1], p];
    return { ...m, strokes };
  }));
  const newMark = () => {
    const free = COLOURS.find(([name]) => !marks.some((m) => m.color === name));
    if (!free) return;
    setMarks((ms) => [...ms, { color: free[0], hex: free[1], strokes: [], note: '', ref: '' }]);
    setActive(marks.length);
  };
  const removeMark = (i) => {
    setMarks((ms) => ms.filter((_, k) => k !== i));
    setActive((a) => Math.max(0, a > i || a === marks.length - 1 ? a - 1 : a));
  };
  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) v.play(); else v.pause();
  };
  const seek = (t) => { if (video.current) video.current.currentTime = t; setTime(t); };

  const use = async () => {
    const painted = marks.filter((m) => m.strokes.length);
    if (!painted.length) { setProblem('Paint a mark over what changes.'); return; }
    const unsaid = painted.find((m) => !m.note.trim());
    if (unsaid) { setProblem(`Say what the ${unsaid.color} mark becomes.`); return; }
    const v = video.current;
    const width = v?.videoWidth || result.width;
    const height = v?.videoHeight || result.height;
    if (!width || !height) { setProblem('The take has not loaded yet, so its size is unknown. Nothing was sent.'); return; }
    setProblem('');
    setSending(true);
    try {
      await onUse({ marks: painted.map((m) => ({ color: m.color, note: m.note.trim(), ref: m.ref || null })), map: bakeMap(painted, width, height) });
    } catch (e) {
      setProblem(e.message);
      setSending(false);
    }
  };

  const mark = marks[active];
  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: 20, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flex: '0 0 auto', fontSize: 15, color: C.ink }}>
        <b>Edit video</b>
        <span style={{ fontFamily: MONO, color: C.accent, fontWeight: 700 }}>{result.name}</span>
        <span style={{ color: C.text, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{result.title}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', flex: '0 0 auto', background: '#08090b', borderRadius: 12, overflow: 'hidden', minHeight: 120, alignItems: 'center' }}>
        {copyProblem && <div style={{ color: C.bad, padding: 20, fontSize: 13 }}>{copyProblem}</div>}
        {!url && !copyProblem && <div style={{ color: C.muted, padding: 20, fontSize: 13 }}>Preparing the take to watch…</div>}
        {url && (
          <div style={{ position: 'relative', display: 'inline-block', lineHeight: 0 }}>
            <video
              ref={video}
              src={url}
              playsInline
              preload="auto"
              onLoadedMetadata={(e) => { setLength(e.currentTarget.duration || length); setMarks((ms) => [...ms]); }}
              onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              style={{ display: 'block', maxWidth: '100%', maxHeight: '58vh', userSelect: 'none' }}
            />
            <canvas
              ref={canvas}
              aria-label={`Paint the ${mark?.color} mark`}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: 'crosshair', touchAction: 'none' }}
              onPointerDown={(e) => { if (!mark) return; video.current?.pause(); drawing.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); addStroke(point(e)); }}
              onPointerMove={(e) => { if (drawing.current) extend(point(e)); }}
              onPointerUp={() => { drawing.current = false; }}
            />
          </div>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: '0 0 auto', fontSize: 13, color: C.text }}>
        <Button size="small" onClick={toggle} disabled={!url}>{playing ? 'Pause' : 'Play'}</Button>
        <input aria-label="Scrub the take" type="range" min={0} max={length || 0} step={1 / 24} value={Math.min(time, length || 0)} onChange={(e) => seek(Number(e.target.value))} disabled={!url} style={{ flex: 1 }} />
        <span style={{ fontFamily: MONO, minWidth: 80, textAlign: 'right' }}>{clock(time)} / {clock(length)}</span>
      </div>
      <div style={{ fontSize: 13, color: C.text, flex: '0 0 auto' }}>
        Scrub to a frame where you can see what changes, and paint over it. A mark says which thing changes: the change follows it through the whole take. Marks won’t be in the result.
      </div>
      <div style={{ display: 'grid', gap: 8, flex: '0 0 auto' }}>
        {marks.map((m, i) => (
          <div key={m.color} role="button" onClick={() => { if (i !== active) setActive(i); }} style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', gap: '8px 10px', alignItems: 'center', padding: '8px 10px', borderRadius: 10, cursor: 'pointer', background: i === active ? C.hover : 'transparent', boxShadow: `inset 0 0 0 1px ${i === active ? m.hex : C.line}` }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13, color: C.ink, minWidth: 92 }}>
              <span style={{ width: 12, height: 12, borderRadius: 6, background: m.hex }} />
              {m.color}{m.strokes.length ? '' : <span style={{ color: C.muted }}> · not painted</span>}
            </span>
            <Input aria-label={`What the ${m.color} mark becomes`} value={m.note} onChange={(v) => change(i, { note: v })} placeholder="What it becomes, e.g. a blue puffer jacket" />
            <span style={{ display: 'inline-flex', gap: 10, fontSize: 12.5 }}>
              {m.strokes.length > 0 && <span role="button" className="st-ghost" onClick={(e) => { e.stopPropagation(); change(i, { strokes: m.strokes.slice(0, -1) }); }} style={{ cursor: 'pointer', textDecoration: 'underline', color: C.text }}>Undo</span>}
              {marks.length > 1 && <span role="button" className="st-ghost" onClick={(e) => { e.stopPropagation(); removeMark(i); }} style={{ cursor: 'pointer', textDecoration: 'underline', color: C.text }}>Remove</span>}
            </span>
            <span style={{ gridColumn: '2 / 3', maxWidth: 260 }}>
              <RefField ariaLabel={`A picture for the ${m.color} mark`} kinds={['image']} results={results} library={library} onBrowse={onBrowse} onUseLibrary={onUseLibrary} placeholder="A picture it should look like (optional)" value={m.ref || ''} onChange={(v) => change(i, { ref: v })} />
            </span>
          </div>
        ))}
        {marks.length < COLOURS.length && <span role="button" className="st-ghost" onClick={newMark} style={{ cursor: 'pointer', textDecoration: 'underline', fontSize: 13, color: C.text, justifySelf: 'start' }}>+ Another mark</span>}
      </div>
      {problem && <div style={{ color: C.bad, fontSize: 13, flex: '0 0 auto' }}>{problem}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flex: '0 0 auto' }}>
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="primary" loading={sending} onClick={use}>Use this</Button>
      </div>
    </div>
  );
};
