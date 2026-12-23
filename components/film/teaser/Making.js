import { useEffect, useState } from 'react';
import { IconCheck } from '@arco-design/web-react/icon';
import { C, thumbOf } from '../../studio/ui';
import { totalMs, unmade } from '../../../utils/film/teaser/model';
import { clock } from '../../../utils/film/teaser/timeline';
import { chip, mono, Swatches } from './look';

// A NEW REEL BEING MADE, on the stage where it will play: what is done, what is being done and what
// it has found so far, each line filled by the work itself.

const useSeconds = (since) => {
  const [now, setNow] = useState(since);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  return Math.max(0, (now || 0) - (since || 0));
};
const Clock = ({ since }) => <span data-elapsed style={{ ...mono, fontSize: 14, color: C.text }}>{clock(useSeconds(since))}</span>;
const Bar = ({ have, all }) => <span style={{ display: 'block', height: 4, borderRadius: 2, background: C.line, overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${all ? (have / all) * 100 : 0}%`, background: C.accent, transition: 'width .4s' }} /></span>;

const Row = ({ state, label, note, children }) => (
  <div data-making={label} data-state={state} style={{ display: 'grid', gridTemplateColumns: '22px minmax(0, 1fr)', gap: 10, color: state === 'next' ? C.muted : C.ink }}>
    <span className={state === 'now' ? 'st-pulse' : undefined} style={{ display: 'grid', placeItems: 'center', height: 24, color: state === 'done' ? C.accent : state === 'now' ? C.work : C.muted }}>{state === 'done' ? <IconCheck /> : '●'}</span>
    <div style={{ display: 'grid', gap: 8, minWidth: 0 }}>
      <span style={{ display: 'flex', gap: 10, fontSize: 16, lineHeight: '24px' }}><span style={{ flex: 1 }}>{label}</span>{note && <span style={{ ...mono, fontSize: 13, color: C.text }}>{note}</span>}</span>
      {children}
    </div>
  </div>
);

export const Making = ({ reel, writing, since, onStop, from }) => {
  const { beats, colorArc, characterAnchors: anchors } = reel;
  const drawn = beats.filter((b) => b.imageUrl).length;
  const state = (done, now) => (done ? 'done' : now ? 'now' : 'next');
  const wrote = !writing && beats.length > 0;
  return (
    <div data-making-reel style={{ height: '100%', overflowY: 'auto', display: 'grid', placeItems: 'center' }}>
      <div style={{ width: 'min(100%, 520px)', display: 'grid', gap: 18, padding: '18px 8px', boxSizing: 'border-box' }}>
        <Row label="Read the script" state={state(colorArc.length, true)} />
        <Row label="Choose the colours" state={state(anchors.length || beats.length, colorArc.length)}>
          {colorArc.length > 0 && <span style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px', fontSize: 13, color: C.text }}>{colorArc.map((p) => <span key={p.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><Swatches colours={p.paletteHex} />{p.label}</span>)}</span>}
        </Row>
        <Row label="Cut the beats" state={state(wrote, beats.length || anchors.length)} note={beats.length ? `${beats.length} beats · ${(totalMs(reel) / 1000).toFixed(0)} s` : ''} />
        {(anchors.length > 0 || writing) && (
          <Row label="Draw who and what comes back" state={state(beats.length > 0 && anchors.every((a) => a.imageUrl), anchors.length)}>
            {anchors.length > 0 && <span style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>{anchors.map((a) => (
              <span key={a.id} style={{ display: 'grid', gap: 5, width: 72, fontSize: 13, color: C.text }}>
                <span className={a.imageUrl ? undefined : 'st-pulse'} style={{ width: 72, height: 72, borderRadius: 8, background: C.raised, overflow: 'hidden' }}>{a.imageUrl && <img src={thumbOf(a.imageUrl, 240)} alt={a.name} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}</span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</span>
              </span>
            ))}</span>}
          </Row>
        )}
        <Row label="Draw the pictures" state={state(false, beats.length)} note={beats.length ? `${drawn} of ${beats.length}` : ''}><Bar have={drawn} all={beats.length} /></Row>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingLeft: 32, fontSize: 14, color: C.text }}>
          {since && <Clock since={since} />}
          <span style={{ flex: 1 }}>It plays here as soon as {from} pictures are in.</span>
          {writing && <button type="button" className="st-chip" onClick={onStop} style={chip}>Stop</button>}
        </div>
      </div>
    </div>
  );
};

// Under a reel that already plays: how many of its pictures are still to come.
export const PicturesLeft = ({ reel, writing }) => {
  const left = reel.beats.filter((b) => ['queued', 'generating'].includes(b.status)).length;
  if (!left && !writing) return null;
  const have = reel.beats.length - left - reel.beats.filter((b) => unmade(b)).length;
  return (
    <div data-left style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', alignItems: 'center', gap: 12, paddingTop: 8, fontSize: 13, color: C.text }}>
      <span>{writing ? 'Still cutting. ' : ''}Pictures: {have} of {reel.beats.length}</span>
      <Bar have={have} all={reel.beats.length} />
    </div>
  );
};
