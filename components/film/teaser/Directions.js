import { useEffect } from 'react';
import { IconBulb, IconCamera, IconCheck, IconMusic, IconPalette, IconRefresh, IconUser } from '@arco-design/web-react/icon';
import { C, thumbOf } from '../../studio/ui';
import { LOOKS, MORE, stripsOf, twinOf } from '../../../utils/film/teaser/directions';
import { WALL_GAP } from '../../../utils/film/teaser/wall';
import { ahead, mono, plain, STILL_WIDTH, wash } from './look';

// THE OTHER DIRECTIONS: what may differ between them, chosen on the script page, and each of them
// beside the stage, at the moment that is on it.

const LOOK = {
  character: ['Character', 'Casting and wardrobe', IconUser],
  light: ['Light', 'Light and colour, and how they change over the story', IconBulb],
  lens: ['Lens', 'Wide and far, or long and close', IconCamera],
  texture: ['Texture', 'How the picture looks close up', IconPalette],
  sound: ['Sound', 'Rhythm, mood, hits, how long a picture holds', IconMusic],
};
export const LOOKS_AT_FIRST = LOOKS.filter((k) => k !== 'character');

export const VaryGrid = ({ on, onChange, disabled = false }) => (
  <div data-vary style={{ display: 'grid', gap: 10 }}>
    <div data-count style={{ fontSize: 16, fontWeight: 600, color: C.ink }}>{on.length ? `${MORE + 1} versions that differ in` : 'One version. Choose what to vary for more'}</div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 8 }}>
      {LOOKS.map((k) => {
        const is = on.includes(k);
        const [label, what, Icon] = LOOK[k];
        return (
          <span key={k} data-look={k} style={{ display: 'grid' }}>
            <button type="button" aria-pressed={is} disabled={disabled} title={what} onClick={() => onChange(LOOKS.filter((x) => (x === k ? !is : on.includes(x))))} style={{ ...plain, position: 'relative', display: 'grid', justifyItems: 'center', gap: 6, padding: '14px 4px 11px', borderRadius: 12, textAlign: 'center', fontSize: 14, fontWeight: 600, color: is ? C.ink : C.text, background: is ? 'rgba(255,150,38,.2)' : C.raised, boxShadow: `inset 0 0 0 ${is ? 2 : 1}px ${is ? C.accent : C.lineHi}`, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.6 : 1, transition: 'background .12s' }}>
              <Icon style={{ fontSize: 24, color: is ? C.accent : C.muted }} />{label}
              {is && <IconCheck style={{ position: 'absolute', right: 8, top: 8, fontSize: 14, color: C.accent }} />}
            </button>
          </span>
        );
      })}
    </div>
  </div>
);

const toldBy = (reel) => { const { name, line, looks } = reel.direction; return [name, line, '', ...LOOKS.filter((k) => looks[k]).map((k) => `${LOOK[k][0]}: ${looks[k]}`)].join('\n').trim(); };

const Again = ({ why, onClick }) => <span data-again style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: C.warn, minWidth: 0 }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={why}>{why}</span><button type="button" onClick={onClick} style={{ ...plain, color: C.ink, display: 'inline-flex', alignItems: 'center', gap: 5, flex: '0 0 auto' }}><IconRefresh /> Retry</button></span>;
export const PlanFailed = ({ varying, onRetry }) => (varying?.problem ? <div style={{ paddingTop: 8 }}><Again why={`No other directions: ${varying.problem}`} onClick={() => onRetry(varying.looks)} /></div> : null);

// The directions that are not on the stage, and how many are still to come.
export const othersOf = (bay, varying) => {
  const others = stripsOf(bay).filter((s) => s.key !== bay.reel.direction?.key);
  const mine = varying && bay.reel.direction?.set === varying.set ? varying : null;
  return { others, mine, coming: mine?.planning ? Math.max(0, MORE - others.length) : 0 };
};

// Each direction keeps its seat: the one that leaves the stage takes the seat of the one that went there,
// and nothing else moves. `seats` are the keys as they sat. → the strips in their seats
export const seated = (others, seats = []) => {
  const byKey = new Map(others.map((s) => [s.key, s]));
  const fresh = others.filter((s) => !seats.includes(s.key));
  return [...seats.map((k) => byKey.get(k) || fresh.shift()).filter(Boolean), ...fresh];
};

// The moment on the stage as another direction has it; while that picture is not drawn, the last one
// before it that is.
export const momentIn = (reel, beat) => {
  const i = Math.max(0, beat ? reel.beats.findIndex((b) => twinOf(b) === twinOf(beat)) : 0);
  const drawn = (b) => b.imageUrl;
  return { beat: reel.beats[i], shown: [...reel.beats.slice(0, i + 1)].reverse().find(drawn) || reel.beats.slice(i).find(drawn) || null };
};

const label = { position: 'absolute', left: 0, right: 0, bottom: 4, padding: '20px 6px 5px', background: 'linear-gradient(transparent, rgba(0,0,0,.78))', display: 'flex', alignItems: 'center', gap: 7, color: '#fff', fontSize: 13, lineHeight: 1.25, textShadow: '0 1px 3px #000, 0 0 2px #000', pointerEvents: 'none' };
const TILE_WIDTH = 640;
const Other = ({ strip, beat, next, writing, failed, open, onRetry }) => {
  const { reel, key, takeId } = strip;
  const { shown } = momentIn(reel, beat);
  // the picture of the beat that comes next is in the browser before its cut
  const coming = next && momentIn(reel, next).shown?.imageUrl;
  useEffect(() => { ahead(coming, TILE_WIDTH); }, [coming]);
  // and both pictures of a swap before the click
  const soon = () => { ahead(shown?.imageUrl, STILL_WIDTH); ahead(beat?.imageUrl, TILE_WIDTH); };
  const busy = writing || (!shown && reel.beats.some((b) => ['queued', 'generating'].includes(b.status)));
  const total = reel.beats.reduce((t, b) => t + b.durationMs, 0) || 1;
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', borderRadius: 10, overflow: 'hidden', background: '#000' }}>
      <button type="button" data-direction={key} data-twin={shown?.id || ''} className={`tr-other${busy ? ' st-pulse' : ''}`} aria-label={`Watch ${key}, ${reel.direction.name}`} title={toldBy(reel)} onPointerEnter={soon} onFocus={soon} onClick={() => open(takeId)} style={{ ...plain, display: 'block', width: '100%', height: '100%', background: wash(reel.colorArc.find((p) => p.id === (beat && momentIn(reel, beat).beat?.phaseId))?.paletteHex || reel.colorArc[0]?.paletteHex) }}>
        {shown && <img src={thumbOf(shown.imageUrl, TILE_WIDTH)} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
      </button>
      <span style={label}><span style={{ ...mono, flex: '0 0 auto', width: 22, height: 22, borderRadius: 6, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,.6)', fontWeight: 700, textShadow: 'none' }}>{key}</span><span style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' }}>{reel.direction.name}</span></span>
      {/* its whole run of colour */}
      <span aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, display: 'flex', pointerEvents: 'none' }}>{reel.colorArc.map((p) => <span key={p.id} style={{ flex: `${reel.beats.filter((b) => b.phaseId === p.id).reduce((t, b) => t + b.durationMs, 0) / total} 1 0`, display: 'flex' }}>{p.paletteHex.map((c, i) => <span key={`${c}${i}`} style={{ flex: 1, background: c }} />)}</span>)}</span>
      {failed && <div style={{ position: 'absolute', left: 0, right: 0, top: 0, padding: '6px 8px', background: 'rgba(0,0,0,.78)' }}><Again why={failed.why} onClick={onRetry} /></div>}
    </div>
  );
};

// The other directions at the moment that is on the stage. A click puts one there.
export const Others = ({ others, mine, coming, beat, next, tile, columns, open, onRetryWords }) => (
  <div data-others style={{ display: 'grid', gridTemplateColumns: `repeat(${columns || 1}, ${tile ? `${tile.w}px` : 'minmax(0, 1fr)'})`, gridAutoRows: tile ? `${tile.h}px` : 'minmax(76px, auto)', gap: WALL_GAP, alignContent: 'center', justifyContent: 'center' }}>
    {others.map((s) => <Other key={s.key} strip={s} beat={beat} next={next} writing={!!mine?.writing[s.key]} failed={mine?.failed[s.key]} open={open} onRetry={() => onRetryWords(mine.set, s.key, mine.failed[s.key].looks)} />)}
    {Array.from({ length: coming }, (_, i) => <div key={`coming-${i}`} data-planning className="st-pulse" style={{ borderRadius: 10, background: C.raised, display: 'grid', placeItems: 'center', padding: 8, textAlign: 'center', color: C.work, fontSize: 13 }}>{i ? '' : coming === 1 ? 'Finding another direction…' : `Finding ${coming} other directions…`}</div>)}
  </div>
);
