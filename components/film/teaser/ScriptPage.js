import { useEffect, useRef, useState } from 'react';
import { Button, Input, Popconfirm, Radio } from '@arco-design/web-react';
import { C, DropArea, readText } from '../../studio/ui';
import { FORMATS, mediumOf } from '../../../utils/film/teaser/model';
import { lookOf, MORE } from '../../../utils/film/teaser/directions';
import { LookFields } from '../../studio/LookFields';
import { LOOKS_AT_FIRST, VaryGrid } from './Directions';

// THE SCRIPT, the director's own words, kept as they type: they paste it, type it or open a file.
// From here a teaser is cut, the first one or a new one. What the film is made in, and its look, are the
// film's own: kept as they are set. `reel` is the teaser on the stage, which can be made anew in them. A film can have no script at all.

const SAVE_AFTER_MS = 600;
const quiet = { background: 'none', border: 0, padding: 0, font: 'inherit', color: C.text, cursor: 'pointer', textDecoration: 'underline' };

export const ScriptPage = ({ kept, onSave, onCut, onVary = null, film = {}, onLook = async () => {}, reel = null, onRemake = null, read, looks: firstLooks = LOOKS_AT_FIRST, working = false, problem: failed = '', note: firstNote = '', format: firstFormat = '9:16', again = false }) => {
  // what is being typed, until the film holds the same words
  const [draft, setDraft] = useState(null);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState(firstNote);
  const [format, setFormat] = useState(firstFormat);
  const [looks, setLooks] = useState(firstLooks);
  const timer = useRef(null);
  const file = useRef(null);
  // the words last sent to be kept; a save takes a moment, and typing goes on meanwhile
  const sent = useRef(null);
  const latest = useRef({});
  useEffect(() => {
    if (draft === null || draft !== kept || (sent.current !== null && sent.current !== kept)) return;
    sent.current = null;
    setDraft(null);
  }, [draft, kept]);
  const save = (text) => {
    clearTimeout(timer.current);
    timer.current = null;
    if (text === (sent.current !== null ? sent.current : kept)) return;
    sent.current = text;
    setProblem('');
    Promise.resolve(onSave(text)).catch((e) => { sent.current = null; setProblem(e.message); });
  };
  // the medium and the look as the director has them here; the film gets them once they stop typing
  const [own, setOwn] = useState(null);
  const { medium, style } = own || { medium: film.medium || '', style: film.style || '' };
  const due = useRef(null);
  const saveLook = () => { if (!due.current) return; clearTimeout(due.current.timer); const next = due.current.look; due.current = null; setProblem(''); Promise.resolve(onLook(next)).catch((e) => setProblem(e.message)); };
  const setLook = (look) => { setOwn(look); clearTimeout(due.current?.timer); due.current = { look, timer: setTimeout(() => latest.current.saveLook(), SAVE_AFTER_MS) }; };
  const look = style.trim();
  const other = !!reel && ((!!medium && medium !== mediumOf(reel)) || (!!look && look !== (reel.look || '') && look !== lookOf(reel)));
  latest.current = { save, draft, saveLook };
  // leaving the page keeps what was typed last
  useEffect(() => () => { if (timer.current) latest.current.save(latest.current.draft); latest.current.saveLook(); }, []);
  const type = (text) => {
    setDraft(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current.save(text), SAVE_AFTER_MS);
  };
  const open = async (f) => { try { const text = await readText(f); setDraft(text); save(text); } catch (e) { setProblem(e.message); } };
  const text = draft !== null ? draft : kept;
  // a film script drawn at random: { title, url } once it is here
  const [drawing, setDrawing] = useState(false);
  const [drawn, setDrawn] = useState(null);
  const [noScript, setNoScript] = useState('');
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const draw = async () => {
    setDrawing(true);
    setNoScript('');
    try {
      const r = await fetch('/api/film/random-script', { method: 'POST' });
      const got = await r.json();
      if (!r.ok) throw new Error(got.error || `The script answered ${r.status}`);
      if (!here.current) return;
      setDraft(got.text);
      latest.current.save(got.text);
      setDrawn(got);
    } catch (e) { setNoScript(e.message); } finally { setDrawing(false); }
  };
  const state = noScript ? `No script: ${noScript}` : problem ? `Not saved: ${problem}` : draft !== null ? 'Saving…' : kept ? 'Saved' : '';
  const cut = () => { clearTimeout(timer.current); timer.current = null; sent.current = text; saveLook(); onCut({ script: text, note, medium, look, format, looks }); };
  return (
    <div style={{ height: '100%', minHeight: 0, display: 'grid', gridTemplateRows: 'minmax(0, 1fr) auto' }}>
      <DropArea onFiles={(fs) => open(fs[0])} hint="Drop the script" style={{ minHeight: 0, overflowY: 'auto', padding: '14px 20px', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, color: C.muted, marginBottom: 10 }}>
          <span data-state style={{ flex: 1, minWidth: 0, color: problem || noScript ? C.warn : C.muted }}>{state}{drawn && drawn.text === text && !noScript && <> · <a data-drawn href={drawn.url} target="_blank" rel="noreferrer" style={{ color: C.text }}>{drawn.title}</a> from IMSDb</>}</span>
          <input ref={file} type="file" accept=".txt,.md,.fountain,text/plain" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) open(f); }} />
          <Popconfirm disabled={!text.trim() || drawing || working} title="Replace the script here with a random one?" onOk={draw}>
            <button type="button" data-random disabled={drawing || working} className={drawing ? 'st-pulse' : 'st-ghost'} title="A film script drawn at random from IMSDb" onClick={() => { if (!text.trim()) draw(); }} style={{ ...quiet, color: drawing ? C.work : C.text }}>{drawing ? 'Finding a script…' : 'Random film script'}</button>
          </Popconfirm>
          <span role="button" className="st-ghost" onClick={() => file.current?.click()} style={{ cursor: 'pointer', textDecoration: 'underline', color: C.text }}>Open a file</span>
        </div>
        <Input.TextArea aria-label="Script" className="st-script" value={text} onChange={type} onBlur={() => { if (draft !== null) save(draft); }} autoSize={{ minRows: 14 }} placeholder="Paste or type your script. A film can have none." />
      </DropArea>
      <div style={{ display: 'grid', gap: 8, padding: '14px 20px 16px', borderTop: `1px solid ${C.line}`, background: C.panel }}>
        {failed && <div data-problem style={{ fontSize: 14, color: C.warn }}>{failed}</div>}
        <LookFields medium={medium} style={style} onChange={setLook} chosen={reel ? mediumOf(reel) : ''} read={read} disabled={working} />
        <div style={{ display: 'flex', gap: 8 }}>
          <Input aria-label="Director's note" value={note} onChange={setNote} placeholder="Director's note (optional)" style={{ flex: 1, minWidth: 0 }} />
          <Radio.Group type="button" value={format} onChange={setFormat} options={FORMATS} style={{ flex: '0 0 auto' }} />
        </div>
        <div style={{ padding: '10px 0 6px' }}><VaryGrid on={looks} onChange={setLooks} disabled={working} /></div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {onRemake && other && <Button size="large" data-remake disabled={working} onClick={() => { saveLook(); onRemake({ medium, look }); }} style={{ flex: '1 1 auto' }}>{medium && medium !== mediumOf(reel) ? `Redraw as ${medium}` : 'Redraw in this look'}</Button>}
          {onVary && looks.length > 0 && <Button size="large" data-more disabled={working} title="The teaser on the stage, made in other ways" onClick={() => onVary(looks)} style={{ flex: '1 1 auto' }}>{`${MORE} more of this teaser`}</Button>}
          <Button size="large" type="primary" data-cut loading={working} disabled={!text.trim()} onClick={cut} style={{ flex: '2 1 auto', fontWeight: 600 }}>{working ? 'Cutting the teaser…' : `${again ? 'Cut' : 'Generate'} ${looks.length ? `${MORE + 1}${again ? ' new' : ''} teasers` : again ? 'a new teaser' : 'a teaser'}`}</Button>
        </div>
      </div>
    </div>
  );
};
