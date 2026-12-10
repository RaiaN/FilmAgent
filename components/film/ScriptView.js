import { useEffect, useRef, useState } from 'react';
import { Input } from '@arco-design/web-react';
import { C, readText } from '../studio/ui';
import { shotListFresh } from '../../utils/film/studio/model';
import { ShotsView } from './ShotsView';

// THE SCRIPT: the director's own script, kept word for word. They paste it, type it or open a file,
// and edit it here. A film can have none: pictures and takes never need one. `onSave` keeps the text.
// With `onList`, a film that has a script or shots switches between the script and its shots:
// `shots` are the film's shots in order, and `list` says the shots are showing.

const SAVE_AFTER_MS = 600;

export const ScriptView = ({ studio, onSave, loading = false, results = [], say, show, onClear = null, onText = null, shots = [], list = false, onList }) => {
  const kept = String(studio?.script || '');
  // what is being typed, until the film holds the same words
  const [draft, setDraft] = useState(null);
  const [problem, setProblem] = useState('');
  const timer = useRef(null);
  const file = useRef(null);
  // the words last sent to be kept; a save takes a moment, and typing goes on meanwhile
  const sent = useRef(null);
  useEffect(() => {
    if (draft === null || draft !== kept || (sent.current !== null && sent.current !== kept)) return;
    sent.current = null;
    setDraft(null);
  }, [draft, kept]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const save = (text) => {
    clearTimeout(timer.current);
    if (text === (sent.current !== null ? sent.current : kept)) return;
    sent.current = text;
    setProblem('');
    Promise.resolve(onSave(text)).catch((e) => { sent.current = null; setProblem(e.message); });
  };
  const type = (text) => {
    setDraft(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save(text), SAVE_AFTER_MS);
  };
  const open = async (f) => {
    try { const text = await readText(f); setDraft(text); save(text); } catch (e) { setProblem(e.message); }
  };
  if (loading) return <div style={{ padding: '40px 24px', textAlign: 'center', color: C.text, fontSize: 15 }}>Opening the film…</div>;
  const text = draft !== null ? draft : kept;
  const state = problem ? `Not saved: ${problem}` : draft !== null ? 'Saving…' : kept ? 'Saved' : '';
  const both = !!onList && (!!text.trim() || shots.length > 0);
  const listed = both && list;
  const way = (on, label) => <span role="button" data-way={label} className="st-stage" onClick={() => onList(on)} style={{ padding: '4px 10px', borderRadius: 8, cursor: 'pointer', fontWeight: 600, color: listed === on ? C.ink : C.text, background: listed === on ? C.hover : 'transparent' }}>{label}</span>;
  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: 20, boxSizing: 'border-box', display: 'grid', gap: 10, alignContent: 'start' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, color: C.muted }}>
        {both && <span style={{ display: 'inline-flex', gap: 4 }}>{way(false, 'Script')}{way(true, 'Shots')}</span>}
        <span data-state style={{ flex: 1, minWidth: 0, color: problem ? C.warn : C.muted }}>{listed ? '' : state}</span>
        <input ref={file} type="file" accept=".txt,.md,.fountain,text/plain" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) open(f); }} />
        {!listed && <span role="button" className="st-ghost" onClick={() => file.current?.click()} style={{ cursor: 'pointer', textDecoration: 'underline', color: C.text }}>Open a file</span>}
        {listed && onClear && results.some((r) => r.type === 'plan' && r.shot) && <span role="button" data-clear-all className="st-ghost" title="Archive every shot's layouts; the shots stay. They come back from Archived in Browse." onClick={() => onClear(shots.map((x) => x.code))} style={{ cursor: 'pointer', textDecoration: 'underline', color: C.text }}>Clear all designs</span>}
        {listed && kept.trim() && shots.length > 0 && <span role="button" data-start-over className="st-ghost" title="Clear the shots and archive every layout and take; the script and Cast & World stay. The agent asks before it does." onClick={() => say('Start over from the script')} style={{ cursor: 'pointer', textDecoration: 'underline', color: C.text }}>Start over from the script</span>}
      </div>
      {kept && studio?.shotList && !shotListFresh(studio) && <div data-stale style={{ fontSize: 13, color: C.warn }}>The script changed after its shots were made.</div>}
      {listed
        ? <ShotsView shots={shots} results={results} say={say} show={show} onClear={onClear} onText={onText} />
        : <Input.TextArea aria-label="Script" className="st-script" value={text} onChange={type} onBlur={() => { if (draft !== null) save(draft); }} autoSize={{ minRows: 18 }} placeholder="Paste or type your script. A film can have none." />}
    </div>
  );
};
