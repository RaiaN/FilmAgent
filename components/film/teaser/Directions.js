import { Switch } from '@arco-design/web-react';
import { IconRefresh } from '@arco-design/web-react/icon';
import { C, thumbOf } from '../../studio/ui';
import { LOOKS, MORE, stripsOf, twinOf } from '../../../utils/film/teaser/directions';
import { mono, plain, wash } from './look';

// THE OTHER DIRECTIONS: what may differ between them, chosen on the script page, and the strips one
// above the other, the same beat in the same column.

const LOOK = {
  character: ['Character', 'Casting and wardrobe'],
  light: ['Light and colour', 'And how they change over the story'],
  lens: ['Lens and distance', 'Wide and far, or long and close'],
  texture: ['Texture', 'Film stock, grain, contrast'],
  sound: ['Sound and rhythm', 'Mood, hits, how long a picture holds'],
};
export const LOOKS_AT_FIRST = LOOKS.filter((k) => k !== 'character');

export const VaryGrid = ({ on, onChange, disabled = false }) => (
  <div data-vary style={{ display: 'grid', gap: 8 }}>
    <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', fontSize: 14 }}>
      <span style={{ color: C.ink, fontWeight: 600 }}>Vary</span>
      <span data-count style={{ color: C.text }}>{on.length ? `${MORE + 1} strips. What is on differs between them, what is off stays the same.` : '1 strip.'}</span>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
      {LOOKS.map((k) => {
        const is = on.includes(k);
        return (
          <label key={k} data-look={k} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '2px 10px', alignContent: 'start', alignItems: 'center', padding: '9px 12px', borderRadius: 10, border: `1px solid ${is ? C.accent : C.line}`, background: is ? C.accentSoft : 'transparent', cursor: disabled ? 'default' : 'pointer' }}>
            <span style={{ fontSize: 14, color: is ? C.ink : C.text }}>{LOOK[k][0]}</span>
            <Switch size="small" aria-label={LOOK[k][0]} disabled={disabled} checked={is} onChange={(yes) => onChange(LOOKS.filter((x) => (x === k ? yes : on.includes(x))))} />
            <span style={{ gridColumn: '1 / -1', fontSize: 12.5, color: C.muted }}>{LOOK[k][1]}</span>
          </label>
        );
      })}
    </div>
  </div>
);

const toldBy = (reel) => { const { name, line, looks } = reel.direction; return [name, line, '', ...LOOKS.filter((k) => looks[k]).map((k) => `${LOOK[k][0]}: ${looks[k]}`)].join('\n').trim(); };

const Name = ({ strip, on, narrow, onClick }) => (
  <button type="button" data-direction={strip.key} aria-pressed={on} title={toldBy(strip.reel)} onClick={onClick} style={{ ...plain, minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, color: on ? C.ink : C.text, fontSize: 13, lineHeight: 1.25 }}>
    <span style={{ ...mono, flex: '0 0 auto', width: 22, height: 22, borderRadius: 6, display: 'grid', placeItems: 'center', background: on ? C.accent : C.raised, color: on ? '#000' : C.ink, fontWeight: 700 }}>{strip.key}</span>
    {!narrow && <span style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' }}>{strip.reel.direction.name}</span>}
  </button>
);

// A direction that is not on the stage: its beats under those of the one that is.
const Beside = ({ strip, main, open }) => {
  const mine = new Map(strip.reel.beats.map((b) => [twinOf(b), b]));
  const room = main.beats.reduce((t, b) => t + b.durationMs, 0) + (main.endingCard?.durationMs || 0) || 1;
  return (
    <div style={{ display: 'flex', height: 40 }}>
      {main.beats.map((m) => {
        const b = mine.get(twinOf(m));
        const width = `${(m.durationMs / room) * 100}%`;
        if (!b) return <span key={m.id} style={{ width }} />;
        const busy = ['queued', 'generating'].includes(b.status);
        return (
          <span key={m.id} style={{ width, minWidth: 0, padding: '0 1px', boxSizing: 'border-box' }}>
            <button type="button" data-twin={b.id} title={b.error} aria-label={`${strip.reel.direction.name}, beat ${b.order}`} onClick={() => open(strip.takeId, b.id)} className={busy ? 'st-pulse' : undefined} style={{ ...plain, display: 'block', width: '100%', height: '100%', borderRadius: 5, overflow: 'hidden', background: b.imageUrl ? '#000' : wash(strip.reel.colorArc.find((p) => p.id === b.phaseId)?.paletteHex), opacity: b.imageUrl || busy ? 1 : 0.55, boxShadow: b.status === 'error' ? `inset 0 0 0 2px ${C.warn}` : 'none' }}>
              {b.imageUrl && <img src={thumbOf(b.imageUrl, 240)} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
            </button>
          </span>
        );
      })}
    </div>
  );
};

const Again = ({ why, onClick }) => <span data-again style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: C.warn, minWidth: 0 }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={why}>{why}</span><button type="button" onClick={onClick} style={{ ...plain, color: C.ink, display: 'inline-flex', alignItems: 'center', gap: 5, flex: '0 0 auto' }}><IconRefresh /> Retry</button></span>;

// `children` is the strip of the reel on the stage, in its own place among the others.
export const Stack = ({ bay, varying, open, onRetryPlan, onRetryWords, narrow = false, children }) => {
  const strips = stripsOf(bay);
  const mine = varying && bay.reel.direction?.set === varying.set ? varying : null;
  if (strips.length < 2 && !mine) return children;
  const label = narrow ? '26px' : '140px';
  const row = { display: 'grid', gridTemplateColumns: `${label} minmax(0, 1fr)`, gap: 10, alignItems: 'center' };
  return (
    <div data-stack style={{ display: 'grid', gap: 6, paddingTop: 10 }}>
      {strips.map((s) => {
        const on = s.key === bay.reel.direction.key;
        const failed = mine?.failed[s.key];
        return (
          <div key={s.key} style={{ ...row, ...(on ? { alignItems: 'start' } : {}) }}>
            <span style={{ minWidth: 0, ...(on ? { paddingTop: narrow ? 12 : 20 } : {}) }} className={mine?.writing[s.key] ? 'st-pulse' : undefined}><Name strip={s} on={on} narrow={narrow} onClick={() => open(s.takeId)} /></span>
            <span style={{ minWidth: 0, display: 'grid', gap: 4 }}>
              {on ? children : <Beside strip={s} main={bay.reel} open={open} />}
              {failed && <Again why={failed.why} onClick={() => onRetryWords(mine.set, s.key, failed.looks)} />}
            </span>
          </div>
        );
      })}
      {mine?.planning && <div data-planning style={{ ...row, color: C.work, fontSize: 13 }}><span /><span className="st-pulse">Finding {MORE + 1 - Math.max(1, strips.length)} other directions…</span></div>}
      {mine?.problem && <div style={row}><span /><Again why={`No other directions: ${mine.problem}`} onClick={() => onRetryPlan(mine.looks)} /></div>}
    </div>
  );
};
