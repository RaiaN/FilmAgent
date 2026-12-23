import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Drawer, Dropdown, Menu, Radio, Switch } from '@arco-design/web-react';
import { IconDown } from '@arco-design/web-react/icon';
import { C } from '../../studio/ui';
import { FORMATS, unmade } from '../../../utils/film/teaser/model';
import { AgentRail } from './AgentRail';
import { BeatEditor } from './BeatEditor';
import { BeatStrip } from './BeatStrip';
import { Gallery } from './Gallery';
import { chip, DISPLAY, plain, TEASER_CSS } from './look';
import { ReelStage } from './ReelStage';
import { ScriptPage } from './ScriptPage';
import { useReelPlayer } from './useReelPlayer';

// THE SCRIPT TAB: with no teaser yet, the script and the one button that cuts one. With one, the edit
// bay: the reel on its stage, the strip of its beats beneath, and the script in a drawer.

// The reel over everything, alone.
const FullReel = ({ reel, player, draw, onClose }) => {
  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    let entered = false;
    const left = () => { if (document.fullscreenElement) entered = true; else if (entered) close.current(); };
    document.addEventListener('fullscreenchange', left);
    // a browser may refuse; the reel still fills the window
    box.current.requestFullscreen?.().catch(() => {});
    return () => { document.removeEventListener('fullscreenchange', left); if (document.fullscreenElement) document.exitFullscreen(); };
  }, []);
  return createPortal(
    <div ref={box} className="studio" data-full style={{ position: 'fixed', inset: 0, zIndex: 3000, background: '#000', color: '#fff' }}><ReelStage reel={reel} player={player} full onFull={onClose} draw={draw} /></div>,
    document.body,
  );
};

const EditBay = ({ teaser, kept, onSave, narrow }) => {
  const { bay, working, problem, saveProblem, voiceProblem, touched, selected, view, setView, change, draw, restore, setVoice, generate, bringToLife, pick, pickPhase } = teaser;
  const { reel } = bay;
  const [full, setFull] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [editing, setEditing] = useState(null);
  const player = useReelPlayer({ reel, voice: bay.voice, start: view === 'reel' });
  const { pause } = player;
  useEffect(() => { if (view === 'gallery') pause(); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  // a new cut from the drawer shows itself
  const cutting = useRef(false);
  useEffect(() => { if (working === 'cut') cutting.current = true; else if (cutting.current) { cutting.current = false; if (!problem) setDrawer(false); } }, [working, problem]);
  const beat = reel.beats.find((b) => b.id === editing);
  const take = bay.takes.find((k) => k.id === bay.takeId);
  const cropped = reel.beats.filter((b) => b.imageUrl && b.drawnFor !== reel.format && b.status === 'ready');
  const missing = reel.beats.filter(unmade);
  const failed = missing.filter((b) => b.status === 'error').length;
  const within = (n) => n.closest('.studio') || document.body;
  const trouble = [saveProblem && `Not saved: ${saveProblem}`, voiceProblem && `Voice: ${voiceProblem}`].filter(Boolean).join(' · ');
  return (
    <div style={{ height: '100%', minHeight: 0, display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)' }}>
      <div style={{ display: 'grid', gap: 10, padding: narrow ? '10px 12px' : '14px 20px 12px' }}>
        <div data-thesis title={reel.hookQuestion} style={{ fontFamily: DISPLAY, fontSize: narrow ? 18 : 22, lineHeight: 1.3, color: C.ink, textWrap: 'balance', ...(narrow ? { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' } : {}) }}>{reel.visualThesis}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 13, color: C.text }}>
          <Dropdown trigger="click" position="bl" getPopupContainer={within} droplist={(
            <Menu selectedKeys={[bay.takeId || '']} onClickMenuItem={restore} style={{ maxHeight: 340, overflowY: 'auto', width: 300 }}>
              {[...bay.takes].reverse().map((k) => <Menu.Item key={k.id}><span style={{ color: C.ink }}>{k.label}</span> <span style={{ color: C.muted }}>{k.note}</span></Menu.Item>)}
            </Menu>
          )}>
            <button type="button" data-take className="st-chip" title={take?.note} style={chip}>{take?.label || 'Takes'} <IconDown /></button>
          </Dropdown>
          <Radio.Group type="button" size="small" value={reel.format} onChange={(format) => change([{ type: 'set_format', format }])} options={FORMATS} />
          <Radio.Group type="button" size="small" value={view} onChange={setView} options={[{ label: 'Reel', value: 'reel' }, { label: 'Gallery', value: 'gallery' }]} />
          <button type="button" className="st-chip" onClick={() => { pause(); setDrawer(true); }} style={chip}>Script</button>
          {!narrow && <button type="button" className="st-chip" onClick={() => setFull(true)} style={chip}>Full screen</button>}
          {reel.beats.some((b) => b.voiceLine) && <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}><Switch size="small" checked={bay.voice} onChange={setVoice} /> Voice</label>}
          {cropped.length > 0 && <button type="button" data-redraw className="st-chip" onClick={() => change([{ type: 'redraw_format' }])} style={{ ...chip, color: C.accent }}>Render {cropped.length} for {reel.format}</button>}
          {missing.length > 1 && <button type="button" data-missing className="st-chip" onClick={() => draw(missing)} style={{ ...chip, color: C.accent }}>{failed === missing.length ? `Retry ${failed} failed beats` : `Render ${missing.length} missing pictures`}</button>}
          {trouble && <span style={{ color: C.warn }}>{trouble}</span>}
        </div>
      </div>
      {view === 'gallery' && <Gallery reel={reel} selected={selected} pick={pick} draw={draw} />}
      {view === 'reel' && (
        <div style={{ minHeight: 0, display: 'flex' }}>
          <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'grid', gridTemplateRows: 'minmax(0, 1fr) auto', gap: 0, padding: narrow ? '0 12px 10px' : '0 20px 16px' }}>
            <div style={{ minHeight: 0 }}>{!full && <ReelStage reel={reel} player={player} small={narrow} onFull={() => setFull(true)} draw={draw} onEdit={narrow ? undefined : (beatId) => { pause(); setEditing(beatId); }} />}</div>
            <BeatStrip reel={reel} player={player} selected={selected} touched={touched} pick={pick} pickPhase={pickPhase} change={change} draw={draw} bringToLife={bringToLife} onEdit={setEditing} narrow={narrow} />
          </div>
          {beat && <BeatEditor key={beat.id} beat={beat} change={change} onClose={() => setEditing(null)} />}
        </div>
      )}
      {full && <FullReel reel={reel} player={player} draw={draw} onClose={() => setFull(false)} />}
      <Drawer width={narrow ? '100%' : 620} title="Script" visible={drawer} onCancel={() => setDrawer(false)} footer={null} unmountOnExit getPopupContainer={() => document.querySelector('.studio') || document.body} bodyStyle={{ padding: 0 }}>
        {kept.trim() !== reel.sourceScript && <div data-stale style={{ padding: '10px 20px 0', fontSize: 13, color: C.warn }}>The script changed after this teaser was cut.</div>}
        <ScriptPage kept={kept} onSave={onSave} onCut={generate} working={working === 'cut'} problem={problem} note={reel.directorNote || ''} format={reel.format} again />
      </Drawer>
    </div>
  );
};

export const TeaserView = ({ teaser, kept, onSave, loading = false, narrow = false, head = null }) => {
  const [pane, setPane] = useState('watch');
  if (loading) return <div style={{ padding: '40px 24px', textAlign: 'center', color: C.text, fontSize: 15 }}>Opening the film…</div>;
  const { bay, working, problem, generate } = teaser;
  if (!bay.reel) return <ScriptPage kept={kept} onSave={onSave} onCut={generate} working={working === 'cut'} problem={problem} />;
  const watch = <EditBay teaser={teaser} kept={kept} onSave={onSave} narrow={narrow} />;
  return (
    <div style={{ height: '100%', minHeight: 0, display: 'grid', gridTemplateRows: narrow ? 'auto minmax(0, 1fr)' : 'minmax(0, 1fr)' }}>
      <style dangerouslySetInnerHTML={{ __html: TEASER_CSS }} />
      {narrow && (
        <div role="tablist" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: `1px solid ${C.line}` }}>
          {[['watch', 'Watch'], ['agent', 'Agent']].map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={pane === k} onClick={() => setPane(k)} style={{ ...plain, textAlign: 'center', padding: '11px 0', fontSize: 15, fontWeight: 600, color: pane === k ? C.ink : C.text, boxShadow: pane === k ? `inset 0 -2px ${C.accent}` : 'none' }}>{label}</button>)}
        </div>
      )}
      {(!narrow || pane === 'watch') && watch}
      {narrow && pane === 'agent' && <AgentRail teaser={teaser} head={head} />}
    </div>
  );
};
