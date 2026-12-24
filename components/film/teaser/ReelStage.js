import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { IconFullscreen, IconFullscreenExit, IconMusic, IconMute, IconPause, IconPlayArrowFill, IconRefresh, IconSkipPrevious, IconSound } from '@arco-design/web-react/icon';
import { C, MONO, thumbOf } from '../../studio/ui';
import { clock, ENDING, motionOf, TRANSITION } from '../../../utils/film/teaser/timeline';
import { reasonOf, tintOf, unmade } from '../../../utils/film/teaser/model';
import { ahead, DISPLAY, plain, STILL_WIDTH, wash } from './look';

// THE STAGE: one beat at a time, the whole of the frame. A beat's layer is new each time it is
// entered, so its move always starts clean; the layer before it stays beneath for a dissolve.

const SWIPE_PX = 50;

// Keyframes on an element, kept in step with the clock: at its place, running only while the reel runs.
const useMove = (ref, move, { at, playing }) => {
  const now = useRef(null);
  const key = move && JSON.stringify(move);
  useLayoutEffect(() => {
    if (!move || !ref.current?.animate) return undefined;
    const run = ref.current.animate(move.frames, { duration: move.ms, easing: move.easing, fill: move.hold ? 'both' : 'backwards' });
    run.currentTime = Math.min(move.ms, at.current.offset);
    if (!playing) run.pause();
    now.current = run;
    return () => { now.current = null; run.cancel(); };
    // the move itself is read once; `playing` is followed below
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const run = now.current;
    if (!run || run.playState === 'finished') return;
    if (playing) run.play(); else run.pause();
  }, [playing]);
};

const Layer = ({ segment, palette, at, playing, jumped, top }) => {
  const { beat } = segment;
  const box = useRef(null);
  const picture = useRef(null);
  const veil = useRef(null);
  const video = useRef(null);
  const arrival = beat && !jumped ? TRANSITION[beat.transitionIn] : null;
  const motion = useMemo(() => (beat ? motionOf(beat) : null), [beat]);
  useMove(picture, motion && { ...motion, ms: beat.durationMs, hold: true }, { at, playing });
  useMove(box, arrival?.layer && { frames: arrival.layer, ms: arrival.ms, easing: arrival.easing }, { at, playing });
  useMove(veil, arrival?.veil && { frames: arrival.veil.frames, ms: arrival.ms, easing: 'linear', hold: true }, { at, playing });
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (playing && top) v.play?.()?.catch?.(() => {}); else v.pause?.();
  }, [playing, top, beat?.videoUrl]);
  const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%' };
  if (!beat) return <div style={{ ...fill, background: '#000' }} />;
  return (
    <div ref={box} data-layer={beat.id} style={{ ...fill, background: '#000', overflow: 'hidden', willChange: 'transform, opacity' }}>
      <div ref={picture} style={{ ...fill, willChange: 'transform' }}>
        {beat.videoUrl && <video ref={video} src={beat.videoUrl} muted loop playsInline preload="auto" style={{ ...fill, objectFit: 'cover' }} />}
        {!beat.videoUrl && beat.imageUrl && <img src={thumbOf(beat.imageUrl, STILL_WIDTH)} alt="" draggable={false} style={{ ...fill, objectFit: 'cover' }} />}
        {!beat.videoUrl && !beat.imageUrl && <div style={{ ...fill, background: wash(palette) }} />}
      </div>
      {arrival?.veil && <div ref={veil} style={{ ...fill, background: arrival.veil.color, opacity: 0, pointerEvents: 'none' }} />}
    </div>
  );
};

// A picture that did not come: why, and the two ways on.
const Unmade = ({ beat, draw, onEdit }) => (
  <div data-unmade={beat.id} onClick={(e) => e.stopPropagation()} style={{ position: 'absolute', left: '50%', top: '46%', transform: 'translate(-50%, -50%)', width: 'min(86%, 440px)', boxSizing: 'border-box', padding: '16px 18px', borderRadius: 12, background: 'rgba(0,0,0,.78)', color: '#fff', display: 'grid', gap: 12, justifyItems: 'center', textAlign: 'center', fontSize: 14, lineHeight: 1.45, cursor: 'default', zIndex: 3 }}>
    <span title={beat.error}>{beat.status === 'error' ? `Beat ${beat.order}: ${reasonOf(beat.error)}` : `Beat ${beat.order} has no picture yet.`}</span>
    <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
      <button type="button" data-retry onClick={() => draw([beat])} style={{ ...plain, display: 'inline-flex', alignItems: 'center', gap: 7, padding: '7px 16px', borderRadius: 18, background: C.accent, color: '#000', fontWeight: 600 }}><IconRefresh /> {beat.status === 'error' ? 'Retry' : 'Render'}</button>
      {onEdit && <button type="button" onClick={() => onEdit(beat.id)} style={{ ...plain, padding: '6px 16px', borderRadius: 18, border: '1px solid rgba(255,255,255,.45)' }}>Edit the picture</button>}
    </span>
  </div>
);

// The story bars over the top: each as wide as its beat is long, in its phase's colour.
const Bars = ({ line, tintOfPhase, onFrame, jumpTo }) => {
  const fills = useRef(new Map());
  useEffect(() => onFrame(({ index, offset }) => line.segments.forEach((s, i) => {
    const el = fills.current.get(s.id);
    if (el) el.style.transform = `scaleX(${i < index ? 1 : i > index ? 0 : Math.min(1, offset / s.ms)})`;
  })), [line, onFrame]);
  return (
    <div style={{ position: 'absolute', left: 10, right: 10, top: 4, display: 'flex', gap: 3, zIndex: 3 }}>
      {line.segments.map((s) => (
        <button key={s.id} type="button" data-bar={s.id} aria-label={s.beat ? `Beat ${s.beat.order}` : 'Ending card'} onClick={(e) => { e.stopPropagation(); jumpTo(s.id); }} style={{ ...plain, flex: `${s.ms} 1 0`, minWidth: 5, padding: '8px 0' }}>
          <span style={{ display: 'block', height: 3, borderRadius: 2, background: 'rgba(255,255,255,.28)', overflow: 'hidden' }}>
            <span ref={(el) => { if (el) fills.current.set(s.id, el); else fills.current.delete(s.id); }} style={{ display: 'block', height: '100%', background: s.beat ? tintOfPhase(s.beat.phaseId) : '#fff', transform: 'scaleX(0)', transformOrigin: 'left' }} />
          </span>
        </button>
      ))}
    </div>
  );
};

const Counter = ({ onFrame }) => {
  const el = useRef(null);
  useEffect(() => onFrame(({ segment, offset, total }) => { if (el.current && segment) el.current.textContent = `${clock(segment.start + offset)} / ${clock(total)}`; }), [onFrame]);
  return <span ref={el} data-clock style={{ fontFamily: MONO, fontSize: 13, color: '#fff', whiteSpace: 'nowrap' }} />;
};

const Tool = ({ label, on, onClick, children }) => <button type="button" aria-label={label} title={label} aria-pressed={on} onClick={(e) => { e.stopPropagation(); onClick(); }} style={{ ...plain, display: 'inline-grid', placeItems: 'center', flex: '0 0 auto', width: 34, height: 34, borderRadius: 17, fontSize: 18, color: on === false ? 'rgba(255,255,255,.55)' : '#fff' }}>{children}</button>;

export const ReelStage = ({ reel, player, full = false, small = false, onFull, draw, onEdit, strips = [], open, score = null }) => {
  const { line, playing, ended, loop, setLoop, muted, setSound, cut, at, onFrame, jumpTo, step, replay, toggle } = player;
  const phases = new Map(reel.colorArc.map((p) => [p.id, p]));
  const tint = useCallback((id) => tintOf(reel.colorArc.find((p) => p.id === id)?.paletteHex), [reel.colorArc]);
  const [w, h] = reel.format.split(':').map(Number);
  const shown = line.segments.find((s) => s.id === cut.id) || line.segments[at.current.index];
  const before = cut.jumped ? null : line.segments.find((s) => s.id === cut.before);

  // Every still is in the browser before its cut comes.
  const stills = reel.beats.map((b) => b.imageUrl || '').join('\n');
  useEffect(() => {
    const held = stills.split('\n').filter(Boolean).map((u) => ahead(u, STILL_WIDTH));
    return () => { held.length = 0; };
  }, [stills]);

  const keys = useRef(null);
  keys.current = (e) => {
    if (e.target?.closest?.('input, textarea, select, [role="slider"], [role="listbox"]') || e.metaKey || e.ctrlKey || e.altKey) return;
    const onButton = e.target?.closest?.('button');
    const act = { ArrowDown: () => step(1), ArrowRight: () => step(1), ArrowUp: () => step(-1), ArrowLeft: () => step(-1), m: () => setSound(muted), M: () => setSound(muted), ...(onButton ? {} : { ' ': toggle }), ...(full ? { Escape: onFull } : {}) }[e.key];
    if (act) { e.preventDefault(); act(); }
  };
  useEffect(() => {
    if (!full) return undefined;
    const press = (e) => keys.current(e);
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [full]);

  const touch = useRef(null);
  const swiped = useRef(false);
  const end = (e) => {
    const from = touch.current;
    touch.current = null;
    const by = from === null ? 0 : e.changedTouches[0].clientY - from;
    swiped.current = Math.abs(by) > SWIPE_PX;
    if (swiped.current) step(by < 0 ? 1 : -1);
  };
  const caption = shown?.beat?.captionText;
  return (
    <div style={{ containerType: 'size', width: '100%', height: '100%', display: 'grid', placeItems: 'center' }}>
      <div
        className="tr-stage"
        data-stage={shown?.id}
        data-paused={playing ? undefined : ''}
        tabIndex={0}
        onKeyDown={full ? undefined : (e) => keys.current(e)}
        onClick={() => { if (swiped.current) { swiped.current = false; return; } toggle(); }}
        onTouchStart={(e) => { swiped.current = false; touch.current = e.touches[0].clientY; }}
        onTouchEnd={end}
        style={{ position: 'relative', isolation: 'isolate', width: `min(100cqw, calc(100cqh * ${w / h}))`, aspectRatio: `${w} / ${h}`, containerType: 'size', background: '#000', borderRadius: full ? 0 : 12, overflow: 'hidden', cursor: 'pointer', userSelect: 'none', touchAction: 'none' }}
      >
        {[before && { s: before, visit: cut.visit - 1 }, shown && { s: shown, visit: cut.visit }].filter(Boolean).map(({ s, visit }) => (
          <Layer key={visit} segment={s} palette={phases.get(s.beat?.phaseId)?.paletteHex} at={at} playing={playing} jumped={visit === cut.visit ? cut.jumped : true} top={visit === cut.visit} />
        ))}
        {caption && (
          <div key={`${cut.visit}-${caption}`} data-caption className="tr-line" style={{ position: 'absolute', left: '7%', right: '7%', bottom: '13%', textAlign: 'center', fontFamily: DISPLAY, fontWeight: 700, fontSize: w < h ? 'clamp(17px, 8.2cqw, 72px)' : 'clamp(17px, 4.4cqw, 76px)', lineHeight: 1.12, letterSpacing: '-0.01em', color: '#fff', textShadow: '0 2px 18px rgba(0,0,0,.85), 0 0 3px rgba(0,0,0,.7)', textWrap: 'balance', pointerEvents: 'none' }}>{caption}</div>
        )}
        {shown?.id === ENDING && (
          <div data-ending key={`end-${cut.visit}`} className="tr-line" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', alignContent: 'center', gap: 22, padding: '0 9%', textAlign: 'center', pointerEvents: 'none' }}>
            <span style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: w < h ? 'clamp(20px, 10cqw, 88px)' : 'clamp(20px, 6cqw, 100px)', lineHeight: 1.1, color: '#fff', textWrap: 'balance' }}>{reel.endingCard.text}</span>
          </div>
        )}
        {shown?.beat && unmade(shown.beat) && (!shown.beat.imageUrl || !playing) && <Unmade beat={shown.beat} draw={draw} onEdit={onEdit} />}
        <Bars line={line} tintOfPhase={tint} onFrame={onFrame} jumpTo={jumpTo} />
        {ended && <button type="button" onClick={(e) => { e.stopPropagation(); replay(); }} style={{ ...plain, position: 'absolute', left: '50%', top: '66%', transform: 'translateX(-50%)', color: '#fff', fontSize: 15, padding: '8px 16px', borderRadius: 20, border: '1px solid rgba(255,255,255,.4)' }}>Replay</button>}
        {muted && playing && <button type="button" data-unmute onClick={(e) => { e.stopPropagation(); setSound(true); }} style={{ ...plain, position: 'absolute', right: 12, top: 24, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 18, background: 'rgba(0,0,0,.6)', color: '#fff', fontSize: 13, zIndex: 3 }}><IconMute /> Tap for sound</button>}
        <div className="tr-over" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, display: 'flex', alignItems: 'center', gap: 2, padding: '26px 10px 8px', background: 'linear-gradient(transparent, rgba(0,0,0,.75))', cursor: 'default' }} onClick={(e) => e.stopPropagation()}>
          <Tool label={playing ? 'Pause' : 'Play'} onClick={toggle}>{playing ? <IconPause /> : <IconPlayArrowFill />}</Tool>
          <Tool label={muted ? 'Sound on' : 'Mute'} onClick={() => setSound(muted)}>{muted ? <IconMute /> : <IconSound />}</Tool>
          {!small && <span className="tr-roomy"><Tool label="Back to the start" onClick={replay}><IconSkipPrevious /></Tool></span>}
          <Counter onFrame={onFrame} />
          <span style={{ flex: 1 }} />
          {strips.length > 1 && strips.map((s) => { const on = s.key === reel.direction.key; return <button key={s.key} type="button" data-to={s.key} aria-pressed={on} title={s.reel.direction.name} onClick={(e) => { e.stopPropagation(); open(s.takeId); }} style={{ ...plain, flex: '0 0 auto', width: 28, height: 28, borderRadius: 7, textAlign: 'center', fontFamily: MONO, fontSize: 13, fontWeight: 700, background: on ? C.accent : 'rgba(255,255,255,.16)', color: on ? '#000' : '#fff' }}>{s.key}</button>; })}
          {!small && <button type="button" className="tr-roomy" aria-pressed={loop} title={loop ? 'The reel starts again when it ends' : 'The reel stops when it ends'} onClick={(e) => { e.stopPropagation(); setLoop(!loop); }} style={{ ...plain, padding: '5px 10px', fontSize: 13, whiteSpace: 'nowrap', color: loop ? '#fff' : 'rgba(255,255,255,.6)' }}>{loop ? 'Loop on' : 'Loop off'}</button>}
          {score && <span className={score.busy ? 'st-pulse' : 'tr-roomy'}><Tool label={score.busy ? 'Composing the soundtrack…' : 'New soundtrack'} onClick={() => { if (!score.busy) score.make(); }}><IconMusic /></Tool></span>}
          {onFull && <Tool label={full ? 'Leave full screen' : 'Full screen'} onClick={onFull}>{full ? <IconFullscreenExit /> : <IconFullscreen />}</Tool>}
        </div>
      </div>
    </div>
  );
};
