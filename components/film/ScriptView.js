import { useEffect, useRef, useState } from 'react';
import { Input } from '@arco-design/web-react';
import { C, readText } from '../studio/ui';
import { shotListFresh } from '../../utils/film/studio/model';
import { ShotsView } from './ShotsView';

// THE SCRIPT: the director's own script, kept word for word. They paste it, type it or open a file,
// and edit it here. A film can have none: pictures and takes never need one. `onSave` keeps the text.
// With `onShots`, a film that has a script or shots switches between the script and its shots.

const SAVE_AFTER_MS = 600;

export const ScriptView = ({ studio, onSave, loading = false, results = [], say, show, shots = false, onShots }) => {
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
  const both = !!onShots && (!!text.trim() || (studio?.scenes || []).length > 0);
  const list = both && shots;
  const way = (on, label) => <span role="button" data-way={label} className="st-stage" onClick={() => onShots(on)} style={{ padding: '4px 10px', borderRadius: 8, cursor: 'pointer', fontWeight: 600, color: list === on ? C.ink : C.text, background: list === on ? C.hover : 'transparent' }}>{label}</span>;
  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: 20, boxSizing: 'border-box', display: 'grid', gap: 10, alignContent: 'start' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, color: C.muted }}>
        {both && <span style={{ display: 'inline-flex', gap: 4 }}>{way(false, 'Script')}{way(true, 'Shots')}</span>}
        <span data-state style={{ flex: 1, minWidth: 0, color: problem ? C.warn : C.muted }}>{list ? '' : state}</span>
        <input ref={file} type="file" accept=".txt,.md,.fountain,text/plain" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) open(f); }} />
        {!list && <span role="button" className="st-ghost" onClick={() => file.current?.click()} style={{ cursor: 'pointer', textDecoration: 'underline', color: C.text }}>Open a file</span>}
      </div>
      {kept && studio?.shotList && !shotListFresh(studio) && <div data-stale style={{ fontSize: 13, color: C.warn }}>The script changed after its shots were made.</div>}
      {list
        ? <ShotsView studio={studio} results={results} say={say} show={show} />
        : <Input.TextArea aria-label="Script" className="st-script" value={text} onChange={type} onBlur={() => { if (draft !== null) save(draft); }} autoSize={{ minRows: 18 }} placeholder="Paste or type your script. A film can have none." />}
    </div>
  );
};
