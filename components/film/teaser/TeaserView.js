import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Drawer, Dropdown, Menu, Radio, Switch } from '@arco-design/web-react';
import { IconDown } from '@arco-design/web-react/icon';
import { C } from '../../studio/ui';
import { FORMATS, mediumOf, scoreKey, unmade } from '../../../utils/film/teaser/model';
import { lookOf, stripsOf } from '../../../utils/film/teaser/directions';
import { WALL_GAP, wallOf } from '../../../utils/film/teaser/wall';
import { AgentRail } from './AgentRail';
import { BeatEditor } from './BeatEditor';
import { BeatStrip } from './BeatStrip';
import { Others, othersOf, PlanFailed, seated } from './Directions';
import { Gallery } from './Gallery';
import { chip, DISPLAY, plain, TEASER_CSS } from './look';
import { IntoFilm } from './IntoFilm';
import { Making, PicturesLeft } from './Making';
import { ReelStage } from './ReelStage';
import { ScriptPage } from './ScriptPage';
import { useReelPlayer } from './useReelPlayer';
import { useRoom } from './useRoom';

// THE CONCEPT TAB: with no teaser yet, the script and the one button that cuts one. With one, the edit
// bay: the reel on the largest stage there is room for, its other directions at the same moment beside
// it, the strip of its beats beneath, and the script in a drawer.

// Enough of a new reel to be worth watching.
const PLAYS_FROM = 3;

// The reel over everything, alone.
const FullReel = ({ reel, player, draw, strips, open, onClose }) => {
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
    <div ref={box} className="studio" data-full style={{ position: 'fixed', inset: 0, zIndex: 3000, background: '#000', color: '#fff' }}><ReelStage reel={reel} player={player} full onFull={onClose} draw={draw} strips={strips} open={open} /></div>,
    document.body,
  );
};

const EditBay = ({ teaser, kept, onSave, narrow, film, onLook, title }) => {
  const { bay, working, asked, stopCut, problem, saveProblem, voiceProblem, soundProblem, composing, newScore, touched, selected, view, setView, change, draw, restore, setVoice, generate, bringToLife, pick, pickPhase, varying, vary, writeStrip, open, openCarry, video, toVideo, stopVideo, remake, remaking } = teaser;
  const { reel } = bay;
  const strips = useMemo(() => stripsOf(bay), [bay]);
  const words = lookOf(reel);
  const inFilm = !!words && film.style === words && film.medium === mediumOf(reel);
  const [full, setFull] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [editing, setEditing] = useState(null);
  const writing = working === 'cut';
  // What plays is what can be seen: a beat waiting for its first picture joins when it comes.
  const shown = useMemo(() => reel.beats.filter((b) => b.imageUrl || unmade(b)), [reel]);
  // the ending waits for all of them
  const playable = useMemo(() => ({ ...reel, beats: shown, endingCard: writing || shown.length < reel.beats.length ? null : reel.endingCard }), [reel, shown, writing]);
  const making = shown.length < PLAYS_FROM && (writing || shown.length < reel.beats.length);
  const player = useReelPlayer({ reel: playable, voice: bay.voice, start: view === 'reel' && !making });
  const { pause, jumpTo } = player;
  // a beat of another direction: that direction comes on the stage, and goes to it
  const goTo = useRef('');
  const openAt = (takeId, beatId = '') => { goTo.current = beatId; setEditing(null); open(takeId); };
  useEffect(() => { if (goTo.current && reel.beats.some((b) => b.id === goTo.current)) { jumpTo(goTo.current); goTo.current = ''; } }, [reel, jumpTo]);
  useEffect(() => { if (view === 'gallery') pause(); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  // a new cut from the drawer shows itself being made
  useEffect(() => { if (writing) { setDrawer(false); setEditing(null); } }, [writing]);
  const { others: strangers, mine, coming } = useMemo(() => othersOf(bay, varying), [bay, varying]);
  const seats = useRef([]);
  const others = seated(strangers, seats.current);
  const [wall, room] = useRoom();
  const placed = useRef(null);
  const [w, h] = reel.format.split(':').map(Number);
  const place = wallOf({ ...room, ratio: w / h, others: others.length + coming, kept: placed.current });
  useLayoutEffect(() => { seats.current = others.map((s) => s.key); placed.current = place; });
  const beat = reel.beats.find((b) => b.id === editing);
  const take = bay.takes.find((k) => k.id === bay.takeId);
  const cropped = reel.beats.filter((b) => b.imageUrl && b.drawnFor !== reel.format && b.status === 'ready');
  const missing = reel.beats.filter(unmade);
  const onStage = reel.beats.findIndex((b) => b.id === player.cut.id);
  const failed = missing.filter((b) => b.status === 'error').length;
  const whole = !writing && reel.beats.every((b) => b.imageUrl && b.status === 'ready');
  const saving = video && video.done !== null;
  const within = (n) => n.closest('.studio') || document.body;
  const trouble = [problem && `No new teaser: ${problem}`, saveProblem && `Not saved: ${saveProblem}`, voiceProblem && `Voice: ${voiceProblem}`, soundProblem && `No soundtrack: ${soundProblem}`, video?.problem && `No video: ${video.problem}`, remaking?.problem && `Not redrawn: ${remaking.problem}`].filter(Boolean).join(' · ');
  return (
    <div style={{ height: '100%', minHeight: 0, display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', isolation: 'isolate' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 18px', padding: narrow ? '10px 12px' : '8px 16px' }}>
        <div data-thesis title={`${reel.visualThesis}\n${reel.hookQuestion}`} style={{ flex: '1 1 300px', minWidth: 0, fontFamily: DISPLAY, fontSize: 17, lineHeight: 1.25, color: C.ink, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' }}>{reel.visualThesis || <span className="st-pulse" style={{ color: C.muted }}>Finding the angle…</span>}</div>
        {!writing && <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13, color: C.text }}>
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
          {reel.beats.some((b) => b.voiceLine) && <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}><Switch size="small" checked={bay.voice} onChange={setVoice} /> Voice</label>}
          {cropped.length > 0 && <button type="button" data-redraw className="st-chip" onClick={() => change([{ type: 'redraw_format' }])} style={{ ...chip, color: C.accent }}>Render {cropped.length} for {reel.format}</button>}
          {missing.length > 1 && <button type="button" data-missing className="st-chip" onClick={() => draw(missing)} style={{ ...chip, color: C.accent }}>{failed === missing.length ? `Retry ${failed} failed beats` : `Render ${missing.length} missing pictures`}</button>}
          <button type="button" data-into-film aria-pressed={inFilm} className="st-chip" title={inFilm ? `The film's look is this one:\n${words}` : 'Choose what goes into the film: the look, the cast, the places, the pictures'} onClick={() => { pause(); openCarry(); }} style={{ ...chip, color: inFilm ? C.accent : C.text }}>{reel.direction ? `Use ${reel.direction.key} in the film` : 'Use in the film'}</button>
          <button type="button" data-video disabled={!whole && !saving} className={`st-chip${saving ? ' st-pulse' : ''}`} title={saving ? 'Click to stop' : whole ? 'An MP4 with the motion, captions and sound, downloaded and kept in Generations' : 'Every beat needs its picture first'} onClick={saving ? stopVideo : () => { pause(); toVideo([title, 'teaser', reel.direction?.key].filter(Boolean).join(' ')); }} style={{ ...chip, color: saving ? C.work : C.text, cursor: whole || saving ? 'pointer' : 'default', opacity: whole || saving ? 1 : 0.55 }}>{saving ? `Saving ${video.done}%` : 'Save as video'}</button>
          {remaking && !remaking.problem && <span data-remaking className="st-pulse" style={{ color: C.work }}>Preparing {remaking.medium}…</span>}
          {trouble && <span style={{ color: C.warn }}>{trouble}</span>}
        </div>}
      </div>
      {view === 'gallery' && <Gallery reel={reel} selected={selected} pick={pick} draw={draw} />}
      {view === 'reel' && (
        <div style={{ minHeight: 0, display: 'flex' }}>
          <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'grid', gridTemplateRows: 'minmax(0, 1fr) auto auto auto', padding: narrow ? '0 12px 10px' : '0 16px 10px' }}>
            <div ref={wall} data-wall style={{ minHeight: 0, minWidth: 0, overflow: 'hidden', display: 'flex', flexDirection: place?.side === false ? 'column' : 'row', gap: WALL_GAP, alignItems: 'center', justifyContent: 'center' }}>
              <div style={place ? { flex: '0 0 auto', width: place.stage.w, height: place.stage.h } : { flex: 1, minWidth: 0, height: '100%' }}>
                {making && <Making reel={reel} writing={writing} since={reel.direction && reel.direction.key !== 'A' ? null : asked?.at} onStop={stopCut} from={PLAYS_FROM} />}
                {!making && !full && <ReelStage reel={playable} player={player} small={narrow} score={writing ? null : { busy: composing.includes(scoreKey(reel)), make: newScore }} onFull={() => setFull(true)} draw={draw} onEdit={narrow ? undefined : (beatId) => { pause(); setEditing(beatId); }} />}
              </div>
              {others.length + coming > 0 && <Others others={others} mine={mine} coming={coming} beat={reel.beats[onStage]} next={reel.beats[onStage + 1] || reel.beats[0]} tile={place?.tile} columns={place?.columns} open={openAt} onRetryWords={writeStrip} />}
            </div>
            <BeatStrip writing={writing} reel={reel} player={player} selected={selected} touched={touched} pick={pick} pickPhase={pickPhase} change={change} draw={draw} bringToLife={bringToLife} onEdit={setEditing} narrow={narrow} />
            <PlanFailed varying={mine} onRetry={vary} />
            {!making && <PicturesLeft reel={reel} writing={writing} />}
          </div>
          {beat && <BeatEditor key={beat.id} beat={beat} change={change} onClose={() => setEditing(null)} />}
        </div>
      )}
      {full && <FullReel reel={playable} player={player} draw={draw} strips={strips} open={openAt} onClose={() => setFull(false)} />}
      <IntoFilm teaser={teaser} narrow={narrow} />
      <Drawer width={narrow ? '100%' : 620} title="Script" visible={drawer} onCancel={() => setDrawer(false)} footer={null} unmountOnExit getPopupContainer={() => document.querySelector('.studio') || document.body} bodyStyle={{ padding: 0 }}>
        {kept.trim() !== reel.sourceScript && <div data-stale style={{ padding: '10px 20px 0', fontSize: 13, color: C.warn }}>The script changed after this teaser was cut.</div>}
        <ScriptPage kept={kept} onSave={onSave} onCut={generate} film={film} onLook={onLook} reel={writing ? null : reel} onRemake={(made) => { setDrawer(false); remake(made); }} onVary={(looks) => { setDrawer(false); vary(looks); }} looks={asked?.looks || varying?.looks} working={working === 'cut'} problem={problem} note={reel.directorNote || ''} format={reel.format} again />
      </Drawer>
    </div>
  );
};

export const TeaserView = ({ teaser, kept, onSave, loading = false, narrow = false, head = null, film = {}, onLook, title = '' }) => {
  const [pane, setPane] = useState('watch');
  if (loading) return <div style={{ padding: '40px 24px', textAlign: 'center', color: C.text, fontSize: 15 }}>Opening the film…</div>;
  const { bay, working, problem, generate } = teaser;
  if (!bay.reel) return <ScriptPage key={teaser.asked?.at || 'new'} film={film} onLook={onLook} kept={kept} onSave={onSave} onCut={generate} working={working === 'cut'} problem={problem} note={teaser.asked?.note} format={teaser.asked?.format} looks={teaser.asked?.looks} />;
  const watch = <EditBay teaser={teaser} kept={kept} onSave={onSave} narrow={narrow} film={film} onLook={onLook} title={title} />;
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
