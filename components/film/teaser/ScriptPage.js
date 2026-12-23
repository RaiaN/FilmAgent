import { useEffect, useRef, useState } from 'react';
import { Button, Input, Radio } from '@arco-design/web-react';
import { C, DropArea, readText } from '../../studio/ui';
import { FORMATS } from '../../../utils/film/teaser/model';
import { LOOKS_AT_FIRST, VaryGrid } from './Directions';

// THE SCRIPT, the director's own words, kept as they type: they paste it, type it or open a file.
// From here a teaser is cut, the first one or a new one. A film can have no script at all.

const SAVE_AFTER_MS = 600;

export const ScriptPage = ({ kept, onSave, onCut, onVary = null, looks: firstLooks = LOOKS_AT_FIRST, working = false, problem: failed = '', note: firstNote = '', format: firstFormat = '9:16', again = false }) => {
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
  latest.current = { save, draft };
  // leaving the page keeps what was typed last
  useEffect(() => () => { if (timer.current) latest.current.save(latest.current.draft); }, []);
  const type = (text) => {
    setDraft(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current.save(text), SAVE_AFTER_MS);
  };
  const open = async (f) => { try { const text = await readText(f); setDraft(text); save(text); } catch (e) { setProblem(e.message); } };
  const text = draft !== null ? draft : kept;
  const state = problem ? `Not saved: ${problem}` : draft !== null ? 'Saving…' : kept ? 'Saved' : '';
  const cut = () => { clearTimeout(timer.current); timer.current = null; sent.current = text; onCut({ script: text, note, format, looks }); };
  return (
    <div style={{ height: '100%', minHeight: 0, display: 'grid', gridTemplateRows: 'minmax(0, 1fr) auto' }}>
      <DropArea onFiles={(fs) => open(fs[0])} hint="Drop the script" style={{ minHeight: 0, overflowY: 'auto', padding: 20, boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, color: C.muted, marginBottom: 10 }}>
          <span data-state style={{ flex: 1, minWidth: 0, color: problem ? C.warn : C.muted }}>{state}</span>
          <input ref={file} type="file" accept=".txt,.md,.fountain,text/plain" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) open(f); }} />
          <span role="button" className="st-ghost" onClick={() => file.current?.click()} style={{ cursor: 'pointer', textDecoration: 'underline', color: C.text }}>Open a file</span>
        </div>
        <Input.TextArea aria-label="Script" className="st-script" value={text} onChange={type} onBlur={() => { if (draft !== null) save(draft); }} autoSize={{ minRows: 14 }} placeholder="Paste or type your script. A film can have none." />
      </DropArea>
      <div style={{ display: 'grid', gap: 10, padding: '14px 20px', borderTop: `1px solid ${C.line}`, background: C.panel }}>
        {failed && <div data-problem style={{ fontSize: 14, color: C.warn }}>{failed}</div>}
        <VaryGrid on={looks} onChange={setLooks} disabled={working} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ flex: '1 1 220px' }}><Input aria-label="Director's note" value={note} onChange={setNote} placeholder="Director's note, one line (optional)" /></span>
          <Radio.Group type="button" value={format} onChange={setFormat} options={FORMATS} />
          {onVary && <Button disabled={working || !looks.length} onClick={() => onVary(looks)}>Vary this teaser</Button>}
          <Button type="primary" loading={working} disabled={!text.trim()} onClick={cut}>{working ? 'Cutting the teaser…' : again ? 'Cut a new teaser' : 'Generate Teaser'}</Button>
        </div>
      </div>
    </div>
  );
};
