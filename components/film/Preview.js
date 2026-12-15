import { useEffect, useMemo, useRef, useState } from 'react';
import { Input, Select } from '@arco-design/web-react';
import { IconClose, IconLoading, IconExclamationCircle, IconPlus, IconSound } from '@arco-design/web-react/icon';
import { C, MONO, thumbOf } from '../studio/ui';
import { usePlayable } from './usePlayable';

// GENERATIONS, the tab: shows what the project holds. It can play, compare, sort, filter, tag and label;
// everything that makes or changes a result goes through the session. `onLabel` is the only thing it
// can do to the project, and it renders nothing.

const SORTS = [{ label: 'Newest first', value: 'new' }, { label: 'Oldest first', value: 'old' }, { label: 'By name', value: 'name' }];
const KINDS = [{ label: 'Everything', value: '' }, { label: 'Videos', value: 'video' }, { label: 'Pictures', value: 'image' }, { label: 'Sounds', value: 'audio' }, { label: 'Yours', value: 'you' }, { label: 'Rendering', value: 'running' }, { label: 'Failed', value: 'failed' }];
const BY = { you: 'yours', generated: 'generated', edit: 'edit', final: 'final' };
// The director's decision on a result, shown wherever the result is.
const DECIDED = { rejected: ['Rejected', C.muted] };
// What a result is called when it has no label of its own: where it belongs.
const nameOf = (r) => r.label || r.place || BY[r.by] || '';

// A failed result shows only under Kind ▸ Failed, with why; Rendering shows what is still running.
const ofKind = (r, kind) => {
  if (kind === 'failed') return r.status === 'failed';
  if (r.status === 'failed') return false;
  if (!kind) return true;
  if (kind === 'running') return r.status === 'running';
  return kind === 'you' ? r.by === 'you' : r.type === kind;
};
export const arrange = (results, { sort = 'new', kind = '', tag = '', shot = '' } = {}) => {
  const kept = results.filter((r) => ofKind(r, kind) && (!tag || (r.tags || []).includes(tag)) && (!shot || (r.shot || '') === shot));
  if (sort === 'name') return [...kept].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return [...kept].sort((a, b) => (sort === 'old' ? a.at - b.at : b.at - a.at));
};

const clock = (ms) => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const useTicking = (on) => {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
};

// The player holds something to watch; a tall empty frame would only push the results out of sight.
const Screen = ({ r, big }) => {
  // a layout from FilmJam has its plan picture; a plan from words is text
  if (r?.type === 'plan' && r.url) return <img src={thumbOf(r.url, 1600)} alt={r.text || r.name} decoding="async" style={{ width: '100%', borderRadius: 12, display: 'block' }} />;
  if (r?.type === 'plan') return <div style={{ width: '100%', borderRadius: 12, background: '#08090b', padding: '18px 20px', boxSizing: 'border-box', whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.6, color: C.text, fontFamily: MONO }}>{r.text || (r.status === 'running' ? 'Planning…' : r.error || 'No plan.')}</div>;
  return <PictureScreen r={r} big={big} />;
};
const PictureScreen = ({ r, big }) => {
  const { url, problem } = usePlayable(r?.status === 'done' || r?.status === 'review' || r?.status === 'picked' || r?.status === 'kept' ? r : null);
  const box = { width: '100%', height: big ? 'min(52vh, 56vw)' : 'min(40vh, 30vw)', minHeight: 220, borderRadius: 12, background: '#08090b', overflow: 'hidden', display: 'grid', placeItems: 'center', color: C.muted, fontSize: 14, position: 'relative', flex: '0 0 auto' };
  const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', display: 'block' };
  if (problem) return <div style={{ ...box, height: 'auto', minHeight: 120, color: C.bad, padding: 24, textAlign: 'center' }}>{problem}</div>;
  if (!url) return <div style={{ ...box, height: 'auto', minHeight: 120 }}><span className="st-pulse">Preparing the preview</span></div>;
  if (r.type === 'audio') return <div style={{ ...box, height: 'auto', minHeight: 120, padding: 24, boxSizing: 'border-box' }}><audio key={url} src={url} controls preload="metadata" style={{ width: 'min(560px, 100%)' }} /></div>;
  if (r.type === 'video') return <div style={box}><video key={url} src={url} controls playsInline style={fill} preload={big ? 'auto' : 'metadata'} /></div>;
  return <div style={box}><img src={thumbOf(url, 1600)} alt={r.name} decoding="async" style={fill} /></div>;
};

// What a result looks like at a glance: its picture; while it renders, what it comes from, under a timer.
const Thumb = ({ r, on, select, parent }) => {
  const under = r.poster || (r.type === 'image' || r.type === 'plan' ? r.url : '');
  const was = parent?.poster || (parent?.type === 'image' ? parent.url : '');
  return (
    <div role="button" className="st-tile" onClick={() => select(r.name)} title={r.error || r.label || r.name} style={{ cursor: 'pointer', borderRadius: 10, overflow: 'hidden', background: C.raised, boxShadow: on ? `0 0 0 2px ${C.accent}` : `inset 0 0 0 1px ${C.line}` }}>
      <div style={{ aspectRatio: '16 / 9', background: '#08090b', position: 'relative', display: 'grid', placeItems: 'center' }}>
        {r.status === 'running' && (
          <>
            {was && <img src={thumbOf(was, 320)} alt="" loading="lazy" decoding="async" style={{ ...THUMB_FILL, opacity: 0.3 }} />}
            <span className="st-pulse" style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: C.work, fontFamily: MONO }}><IconLoading />{clock(Date.now() - (r.at || Date.now()))}</span>
          </>
        )}
        {r.status === 'failed' && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: C.bad }}><IconExclamationCircle />Failed</span>}
        {r.status !== 'running' && r.status !== 'failed' && r.type === 'plan' && !r.url && <span style={{ position: 'absolute', inset: '30px 10px 8px', fontSize: 10.5, lineHeight: 1.45, color: C.text, fontFamily: MONO, overflow: 'hidden', whiteSpace: 'pre-wrap' }}>{r.text}</span>}
        {r.status !== 'running' && r.status !== 'failed' && (r.type !== 'plan' || r.url) && (under ? <img src={thumbOf(under, 320)} alt="" loading="lazy" decoding="async" style={{ ...THUMB_FILL, opacity: r.status === 'rejected' ? 0.45 : 1 }} /> : r.type === 'audio' ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13, color: C.text, fontFamily: MONO }}><IconSound style={{ fontSize: 22 }} />{r.seconds ? `${r.seconds} s` : ''}</span> : <ThumbVideo r={r} />)}
        {DECIDED[r.status] && <span style={{ position: 'absolute', right: 6, top: 6, fontSize: 11, fontWeight: 700, color: DECIDED[r.status][1], background: 'rgba(0,0,0,0.65)', borderRadius: 5, padding: '1px 6px' }}>{DECIDED[r.status][0]}</span>}
        <span style={{ position: 'absolute', left: 6, top: 6, fontFamily: MONO, fontSize: 13, fontWeight: 700, color: '#fff', background: 'rgba(0,0,0,0.65)', borderRadius: 5, padding: '1px 6px' }}>{r.name}</span>
      </div>
      <div style={{ padding: '6px 8px', fontSize: 12, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minHeight: 18 }}>{nameOf(r)}</div>
    </div>
  );
};

const THUMB_FILL = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' };
const ThumbVideo = ({ r }) => {
  const { url } = usePlayable(r);
  return url ? <video src={`${url}#t=0.5`} preload="none" muted style={THUMB_FILL} /> : null;
};

// Its name, tags and shot, for your own convenience, and the agent can read them. Click the name to
// change it. Shot takes a new one or one in use; emptied, the result has none.
const Organise = ({ r, onLabel, allTags, shots }) => {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(r.label || '');
  const [adding, setAdding] = useState(false);
  const [tag, setTag] = useState('');
  const [shot, setShot] = useState(r.shot || '');
  useEffect(() => { setLabel(r.label || ''); setEditing(false); setAdding(false); setTag(''); }, [r.name, r.label]);
  useEffect(() => { setShot(r.shot || ''); }, [r.name, r.shot]);
  const saveLabel = () => { setEditing(false); if (label !== (r.label || '')) onLabel(r.name, { label }); };
  const saveShot = () => { const s = shot.trim(); setShot(s); if (s !== (r.shot || '')) onLabel(r.name, { shot: s }); };
  const addTag = () => { const t = tag.trim(); setTag(''); setAdding(false); if (t) onLabel(r.name, { add_tags: [t] }); };
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', minHeight: 30 }}>
      {editing
        ? <span style={{ flex: '1 1 240px', minWidth: 160 }}><Input aria-label="Name" autoFocus value={label} onChange={setLabel} onBlur={saveLabel} onPressEnter={saveLabel} /></span>
        : <span role="button" title="Rename" onClick={() => setEditing(true)} style={{ fontSize: 15, fontWeight: 600, color: r.label ? C.ink : C.muted, cursor: 'text', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label || 'Add a name'}</span>}
      {(r.tags || []).map((t) => (
        <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 9px', borderRadius: 8, background: C.raised, border: `1px solid ${C.line}`, fontSize: 12.5, color: C.text }}>
          {t}<IconClose role="button" aria-label={`Remove tag ${t}`} style={{ cursor: 'pointer', fontSize: 11 }} onClick={() => onLabel(r.name, { remove_tags: [t] })} />
        </span>
      ))}
      {adding
        ? (
          <span style={{ width: 150 }}>
            <Input aria-label="Add a tag" size="small" autoFocus value={tag} onChange={setTag} onBlur={addTag} onPressEnter={addTag} placeholder="Tag" list="film-tags" />
            <datalist id="film-tags">{allTags.map((t) => <option key={t} value={t} />)}</datalist>
          </span>
        )
        : <span role="button" className="st-ghost" onClick={() => setAdding(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12.5, color: C.text, cursor: 'pointer' }}><IconPlus style={{ fontSize: 11 }} />Tag</span>}
      <span style={{ width: 90 }}>
        <Input aria-label="Shot" size="small" value={shot} onChange={setShot} onBlur={saveShot} onPressEnter={saveShot} placeholder="Shot" list="film-shots" />
        <datalist id="film-shots">{shots.map((x) => <option key={x.code} value={x.code} label={x.title || undefined} />)}</datalist>
      </span>
    </div>
  );
};

// A result ready to edit: finished, not failed and not still rendering.
const DONE = { done: 1, review: 1, picked: 1, kept: 1 };

// `shots` are the film's shots in order, each { code, title }: Shot then shows one shot's results.
// A FilmJam layout is not shown: it opens in FilmJam. A take made from one still says so.
export const Preview = ({ results: all, onLabel, onEdit, onFinal, onArchive = null, shots = [], focus = null, kindFocus = null, loading = false }) => {
  const results = useMemo(() => all.filter((r) => r.type !== 'plan'), [all]);
  const [chosen, setChosen] = useState(null);
  useEffect(() => { if (focus) setChosen(focus.name); }, [focus]);
  const [compare, setCompare] = useState(false);
  const [sort, setSort] = useState('new');
  const [kind, setKind] = useState('');
  useEffect(() => { if (kindFocus) setKind(kindFocus.kind); }, [kindFocus]);
  const [tag, setTag] = useState('');
  const [shot, setShot] = useState('');
  const onShot = shots.some((x) => x.code === shot) ? shot : '';
  const madeOn = (code) => results.filter((r) => (r.shot || '') === code && r.status !== 'failed').length;
  const running = results.filter((r) => r.status === 'running');
  useTicking(running.length > 0);
  const allTags = useMemo(() => [...new Set(results.flatMap((r) => r.tags || []))].sort(), [results]);
  // Now follows the work: the newest finished result, until you choose one to look at.
  const newest = useMemo(() => [...results].filter((r) => r.status !== 'running' && r.status !== 'failed' && r.status !== 'rejected').sort((a, b) => b.at - a.at)[0] || null, [results]);
  const selected = chosen ? results.find((r) => r.name === chosen) : null;
  const watchable = (r) => r && r.status !== 'running' && r.status !== 'failed';
  const shown = watchable(selected) ? selected : newest;
  const parent = shown?.parent ? all.find((r) => r.name === shown.parent) : null;
  const list = useMemo(() => arrange(results, { sort, kind, tag, shot: onShot }), [results, sort, kind, tag, onShot]);
  const top = useRef(null);
  const pick = (name) => { setChosen(name); top.current?.scrollTo({ top: 0, behavior: 'smooth' }); };
  const parentOf = (r) => (r.parent ? all.find((x) => x.name === r.parent) : null);
  return (
    <div ref={top} style={{ height: '100%', overflowY: 'auto', padding: 20, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 14 }}>
      {running.length > 0 && (
        <div style={{ display: 'grid', gap: 5, padding: '9px 12px', borderRadius: 11, background: C.workSoft, border: '1px solid rgba(76,195,255,0.25)', fontSize: 14, color: C.text, flex: '0 0 auto' }}>
          {running.map((r) => (
            <div key={r.name} role="button" onClick={() => pick(r.name)} style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, cursor: 'pointer' }}>
              <span style={{ fontFamily: MONO, fontWeight: 700, color: C.accent, flex: '0 0 auto' }}>{r.name}</span>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Rendering{r.label ? `: ${r.label}` : ''}{r.parent ? ` · from ${r.parent}` : ''}</span>
              <span style={{ fontFamily: MONO, color: C.work, flex: '0 0 auto' }}>{clock(Date.now() - (r.at || Date.now()))}</span>
            </div>
          ))}
        </div>
      )}
      {selected?.status === 'failed' && (
        <div style={{ padding: '10px 12px', borderRadius: 11, background: C.warnSoft, color: C.warn, fontSize: 14, lineHeight: 1.5, flex: '0 0 auto' }}><b style={{ fontFamily: MONO }}>{selected.name}</b> failed: {selected.error || 'no reason was given.'}{onArchive && <> <span role="button" data-archive className="st-ghost" onClick={() => { onArchive(selected); setChosen(null); }} style={{ cursor: 'pointer', textDecoration: 'underline' }}>Archive</span></>}</div>
      )}
      {!results.length && (
        <div style={{ flex: '0 0 auto', padding: '40px 24px', textAlign: 'center', color: C.text, fontSize: 15, lineHeight: 1.6 }}>{loading ? 'Opening the film…' : 'Nothing in this film yet. What you attach or make shows here.'}</div>
      )}
      {shown && (compare && parent
        ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, flex: '0 0 auto' }}><Screen r={parent} /><Screen r={shown} /></div>
        : <Screen r={shown} big />)}
      {shown && (
        <div style={{ display: 'grid', gap: 10, flex: '0 0 auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 14, color: C.text }}>
            <span style={{ fontFamily: MONO, fontWeight: 700, fontSize: 20, color: C.accent }}>{shown.name}</span>
            {DECIDED[shown.status] && <span style={{ fontSize: 13, fontWeight: 700, color: DECIDED[shown.status][1] }}>{DECIDED[shown.status][0]}</span>}
            <span>{[BY[shown.by], shown.res, shown.seconds ? `${shown.seconds} s` : '', parent ? `from ${parent.name}` : '', shown.place].filter(Boolean).join(' · ')}</span>
            <span style={{ flex: 1 }} />
            {onEdit && DONE[shown.status] && shown.type !== 'plan' && shown.type !== 'audio' && <span role="button" className="st-ghost" title={shown.type === 'video' ? 'Paint over what changes and say what it becomes' : 'Draw where the change goes and say what changes'} onClick={() => onEdit(shown.name)} style={{ cursor: 'pointer', textDecoration: 'underline', fontSize: 13 }}>Edit</span>}
            {onFinal && shown.type === 'video' && shown.can_finish && DONE[shown.status] && <span role="button" className="st-ghost" title="Make the full-resolution final of this draft" onClick={() => onFinal(shown.name)} style={{ cursor: 'pointer', textDecoration: 'underline', fontSize: 13 }}>Final</span>}
            {parent && <span role="button" className="st-ghost" onClick={() => setCompare((c) => !c)} style={{ cursor: 'pointer', textDecoration: 'underline', fontSize: 13 }}>{compare ? 'Show alone' : `Compare with ${parent.name}`}</span>}
            {chosen && shown.name !== newest?.name && <span role="button" className="st-ghost" onClick={() => setChosen(null)} style={{ cursor: 'pointer', textDecoration: 'underline', fontSize: 13 }}>Back to latest</span>}
            {onArchive && <span role="button" data-archive className="st-ghost" title="Take it out of sight; it can be brought back from Archived in Browse" onClick={() => { onArchive(shown); setChosen(null); }} style={{ cursor: 'pointer', textDecoration: 'underline', fontSize: 13 }}>Archive</span>}
          </div>
          <Organise r={shown} onLabel={onLabel} allTags={allTags} shots={shots} />
          {shown.prompt && <details style={{ fontSize: 13, color: C.text }}><summary style={{ cursor: 'pointer' }}>Prompt</summary><div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55, marginTop: 8 }}>{shown.prompt}</div></details>}
        </div>
      )}
      {results.length > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', flex: '0 0 auto' }}>
          <span style={{ width: 150 }}><Select aria-label="Sort" value={sort} onChange={setSort} options={SORTS} /></span>
          <span style={{ width: 140 }}><Select aria-label="Kind" value={kind} onChange={setKind} options={KINDS} /></span>
          {shots.length > 0 && <span style={{ width: 220 }}><Select aria-label="Shot filter" value={onShot} onChange={setShot} options={[{ label: 'Every shot', value: '' }, ...shots.map((x) => ({ label: `${[x.code, x.title].filter(Boolean).join(' ')} · ${madeOn(x.code)}`, value: x.code }))]} /></span>}
          {allTags.length > 0 && <span style={{ width: 160 }}><Select aria-label="Tag" value={tag} onChange={setTag} options={[{ label: 'Every tag', value: '' }, ...allTags.map((t) => ({ label: t, value: t }))]} /></span>}
          <span style={{ fontSize: 13, color: C.muted }}>{list.length} of {kind === 'failed' ? results.filter((r) => r.status === 'failed').length : results.filter((r) => r.status !== 'failed').length}</span>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 10, flex: '0 0 auto' }}>
        {list.map((r) => <Thumb key={r.name} r={r} on={(selected || shown)?.name === r.name} select={pick} parent={parentOf(r)} />)}
      </div>
      {kind === 'failed' && list.length > 0 && (
        <div style={{ display: 'grid', gap: 6, flex: '0 0 auto' }}>
          {list.map((r) => <div key={r.name} style={{ fontSize: 13, color: C.text, lineHeight: 1.5 }}><b style={{ fontFamily: MONO, color: C.warn }}>{r.name}</b> {r.label ? `${r.label}: ` : ''}{r.error || 'no reason was given.'}</div>)}
        </div>
      )}
    </div>
  );
};
