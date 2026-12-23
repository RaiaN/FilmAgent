import { useEffect, useMemo, useRef } from 'react';
import { IconDelete, IconEdit, IconLeft, IconRefresh, IconRight, IconVideoCamera } from '@arco-design/web-react/icon';
import { C, thumbOf } from '../../studio/ui';
import { timelineOf } from '../../../utils/film/teaser/timeline';
import { pad, reasonOf, tintOf, unmade } from '../../../utils/film/teaser/model';
import { mono, plain, wash } from './look';

// THE STRIP: the cut's rhythm, each beat as wide as it is long, its phase beneath. A click plays from
// that beat and hands it to the Agent.

const HERO = ['hook', 'hero_concept'];
const Act = ({ label, onClick, children, off }) => <button type="button" aria-label={label} title={label} disabled={off} onClick={(e) => { e.stopPropagation(); onClick(); }} style={{ ...plain, display: 'inline-grid', placeItems: 'center', width: 26, height: 26, borderRadius: 6, color: off ? C.muted : C.ink, fontSize: 14, cursor: off ? 'default' : 'pointer' }}>{children}</button>;

export const BeatStrip = ({ reel, player, selected, touched, pick, pickPhase, change, draw, bringToLife, onEdit, narrow = false, writing = false, stacked = false }) => {
  const { jumpTo, onFrame, cut } = player;
  const line = useMemo(() => timelineOf(reel), [reel]);
  // while the reel is written the strip has the room it asked for, and fills up
  const room = Math.max(line.total, writing ? reel.targetDurationMs : 0) || 1;
  const head = useRef(null);
  useEffect(() => onFrame(({ segment, offset }) => { const s = segment && line.segments.find((x) => x.id === segment.id); if (head.current) head.current.style.left = `${s ? ((s.start + offset) / room) * 100 : 0}%`; }), [onFrame, line, room]);
  const move = (beat, by) => {
    const ids = reel.beats.map((b) => b.id);
    const i = ids.indexOf(beat.id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    // a beat that crosses into the next phase joins it, so each phase's beats stay together
    const beside = reel.beats[i + by];
    change([...(beside.phaseId !== beat.phaseId ? [{ type: 'update_beat', beatId: beat.id, patch: { phaseId: beside.phaseId } }] : [{ type: 'reorder_beats', orderedIds: ids }])], { note: `Moved Beat ${pad(beat.order)}` });
  };
  const share = (ms) => `${(ms / room) * 100}%`;
  const last = reel.beats.length;
  const phases = reel.colorArc.map((p) => ({ p, ms: reel.beats.filter((b) => b.phaseId === p.id).reduce((t, b) => t + b.durationMs, 0) })).filter((x) => x.ms);
  return (
    <div data-strip style={{ position: 'relative', padding: stacked ? 0 : narrow ? '14px 0 0' : '40px 0 0' }}>
      <div style={{ position: 'relative', display: 'flex', height: narrow ? 46 : 64 }}>
        {reel.beats.map((b) => {
          const on = selected.beatIds.includes(b.id);
          const busy = ['queued', 'generating'].includes(b.status);
          const edge = b.order <= 2 ? { left: 0 } : b.order >= last - 1 ? { right: 0 } : { left: '50%', transform: 'translateX(-50%)' };
          return (
            <div key={b.id} className="tr-cell" style={{ position: 'relative', width: share(b.durationMs), minWidth: 0, padding: '0 1px', boxSizing: 'border-box' }}>
              <button
                type="button"
                data-beat={b.id}
                aria-pressed={on}
                title={`${b.subtext}\n${b.sceneRef}`}
                key={touched.ids.includes(b.id) ? touched.at : 'still'}
                className={`tr-beat${touched.ids.includes(b.id) ? ' tr-touch' : ''}`}
                onClick={(e) => { if (!e.shiftKey) jumpTo(b.id); pick(b.id, e.shiftKey); }}
                style={{ ...plain, position: 'relative', display: 'block', width: '100%', height: '100%', borderRadius: 6, overflow: 'hidden', background: b.imageUrl ? '#000' : wash(reel.colorArc.find((p) => p.id === b.phaseId)?.paletteHex), outline: on ? `2px solid ${C.accent}` : cut.id === b.id ? `2px solid ${C.ink}` : 'none', outlineOffset: -2 }}
              >
                {b.imageUrl && <img src={thumbOf(b.imageUrl, 240)} alt="" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: busy ? 0.35 : 1 }} />}
                <span className={busy || b.videoTask ? 'st-pulse' : undefined} style={{ ...mono, position: 'absolute', left: 5, top: 4, color: b.status === 'error' ? C.warn : busy || b.videoTask ? C.work : '#fff', textShadow: '0 1px 3px #000, 0 0 2px #000' }}>{pad(b.order)}</span>
                {!narrow && b.durationMs / room > 0.055 && <span style={{ ...mono, position: 'absolute', right: 5, bottom: 4, color: '#fff', textShadow: '0 1px 3px #000, 0 0 2px #000' }}>{(b.durationMs / 1000).toFixed(1)}s</span>}
              </button>
              {unmade(b) && <button type="button" data-retry={b.id} aria-label={`${b.status === 'error' ? 'Retry' : 'Render'} beat ${b.order}`} title={b.status === 'error' ? `Retry. ${reasonOf(b.error)}` : 'Render'} onClick={() => draw([b])} style={{ ...plain, position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', display: 'grid', placeItems: 'center', width: 28, height: 28, maxWidth: '90%', borderRadius: 14, background: C.warn, color: '#000', fontSize: 15, zIndex: 3 }}><IconRefresh /></button>}
              {!writing && <div className="tr-tools" style={{ position: 'absolute', bottom: '100%', ...edge, display: 'flex', padding: '3px 4px 5px', borderRadius: 8, background: C.raised, border: `1px solid ${C.lineHi}`, zIndex: 5 }}>
                <Act label="Move left" off={b.order === 1} onClick={() => move(b, -1)}><IconLeft /></Act>
                <Act label="Edit" onClick={() => { jumpTo(b.id); onEdit(b.id); }}><IconEdit /></Act>
                <Act label={b.imageUrl ? 'Regenerate' : 'Render'} off={busy} onClick={() => (b.imageUrl && !unmade(b) ? change([{ type: 'update_beat', beatId: b.id, patch: {}, regenerate: true }]) : draw([b]))}><IconRefresh /></Act>
                {HERO.includes(b.role) && <Act label={b.videoTask ? 'Animating' : b.clipError ? `Animate again: ${b.clipError}` : 'Animate Beat'} off={busy || !b.imageUrl || !!b.videoTask} onClick={() => bringToLife(b)}><IconVideoCamera style={{ color: b.clipError ? C.warn : b.videoUrl ? C.gold : undefined }} /></Act>}
                <Act label="Remove" off={last === 1} onClick={() => change([{ type: 'remove_beat', beatId: b.id }])}><IconDelete /></Act>
                <Act label="Move right" off={b.order === last} onClick={() => move(b, 1)}><IconRight /></Act>
              </div>}
            </div>
          );
        })}
        {reel.endingCard && <div title={reel.endingCard.text} style={{ width: share(reel.endingCard.durationMs), padding: '0 1px', boxSizing: 'border-box' }}><button type="button" aria-label="Ending card" onClick={() => jumpTo('ending')} style={{ ...plain, width: '100%', height: '100%', borderRadius: 6, background: '#000', border: `1px solid ${C.line}`, ...mono, color: C.muted, textAlign: 'center' }}>END</button></div>}
        <span ref={head} style={{ display: cut.id ? undefined : 'none', position: 'absolute', top: -4, bottom: -4, width: 2, marginLeft: -1, background: C.accent, pointerEvents: 'none', zIndex: 4 }} />
      </div>
      <div style={{ display: 'flex', marginTop: 6 }}>
        {phases.map(({ p, ms }) => (
          <button key={p.id} type="button" data-phase={p.id} aria-pressed={selected.phaseId === p.id} title={`${p.label}: ${p.lightingQuality}`} onClick={() => pickPhase(p.id)} style={{ ...plain, width: share(ms), minWidth: 0, padding: '0 1px', boxSizing: 'border-box', display: 'grid', gap: 4 }}>
            <span style={{ display: 'flex', height: 5, borderRadius: 3, overflow: 'hidden', outline: selected.phaseId === p.id ? `2px solid ${C.accent}` : 'none' }}>{p.paletteHex.map((c, i) => <span key={`${c}${i}`} style={{ flex: 1, background: c }} />)}</span>
            <span style={{ fontSize: 13, color: selected.phaseId === p.id ? C.accent : C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><span style={{ color: tintOf(p.paletteHex) }}>● </span>{p.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

