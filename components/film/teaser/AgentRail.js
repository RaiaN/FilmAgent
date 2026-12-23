import { useEffect, useRef, useState } from 'react';
import { Input } from '@arco-design/web-react';
import { IconClose } from '@arco-design/web-react/icon';
import { C } from '../../studio/ui';
import { pad } from '../../../utils/film/teaser/model';
import { chip, mono, plain } from './look';

// THE AGENT beside the reel: a note goes in, and what it changed comes back. The box is always
// open; notes sent while one is being answered wait their turn.

const NUDGES = ['Stronger hook', 'Faster middle', 'Add silence drop', 'More contrast', 'Less literal', 'New visual thesis'];

export const AgentRail = ({ teaser, head = null }) => {
  const { bay, working, selected, say, pick, pickPhase, letGo } = teaser;
  const [draft, setDraft] = useState('');
  const end = useRef(null);
  const { reel, chat } = bay;
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [chat.length, working]);
  const beats = reel.beats.filter((b) => selected.beatIds.includes(b.id));
  const phase = reel.colorArc.find((p) => p.id === selected.phaseId);
  const about = [...beats.map((b) => ({ key: b.id, label: `Beat ${pad(b.order)}`, off: () => pick(b.id, true) })), ...(phase ? [{ key: phase.id, label: phase.label, off: () => pickPhase(phase.id) }] : [])];
  const send = (text) => {
    const words = text.trim();
    if (!words) return;
    say(words, { beatIds: beats.map((b) => b.id), phaseId: phase?.id || '', about: about.map((a) => a.label) });
    setDraft('');
    letGo();
  };
  const last = chat[chat.length - 1];
  const next = last?.who === 'editor' && last.chips?.length ? last.chips : NUDGES;
  return (
    <div data-rail style={{ height: '100%', minHeight: 0, display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr) auto', background: C.panel }}>
      <div style={{ padding: '14px 16px', borderBottom: `1px solid ${C.line}` }}>{head}</div>
      <div aria-live="polite" style={{ overflowY: 'auto', padding: 16, display: 'grid', gap: 16, alignContent: 'start', fontSize: 14, lineHeight: 1.55 }}>
        {chat.map((m) => (
          <div key={m.id} data-say={m.who} style={{ display: 'grid', gap: 7, ...(m.who === 'director' ? { justifySelf: 'end', maxWidth: '88%', background: C.raised, borderRadius: 12, padding: '8px 12px' } : {}) }}>
            {m.about?.length > 0 && <span style={{ ...mono, color: C.accent }}>{m.about.join(' · ')}</span>}
            {m.text && <span style={{ color: C.ink, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.text}</span>}
            {m.pills?.length > 0 && <span style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>{m.pills.map((p, i) => <span key={`${p}${i}`} data-pill style={{ ...mono, padding: '2px 8px', borderRadius: 5, background: C.raised, color: C.text }}>{p}</span>)}</span>}
            {m.off?.length > 0 && <details style={{ color: C.muted, fontSize: 13 }}><summary style={{ cursor: 'pointer' }}>{m.off.length === 1 ? '1 editing rule is not met' : `${m.off.length} editing rules are not met`}</summary>{m.off.map((x) => <div key={x} style={{ marginTop: 4 }}>{x}</div>)}</details>}
            {m.error && <span style={{ color: C.warn }}>{m.error} {m.again && <button type="button" onClick={() => say(m.again.text, m.again)} style={{ ...plain, textDecoration: 'underline', color: C.text }}>Try again</button>}</span>}
          </div>
        ))}
        {working === 'turn' && <span className="st-pulse" style={{ color: C.work }}>Recutting…</span>}
        {working === 'cut' && <span className="st-pulse" style={{ color: C.work }}>Cutting the teaser. Notes you send now wait for it.</span>}
        <span ref={end} />
      </div>
      <div style={{ padding: 12, display: 'grid', gap: 10, borderTop: `1px solid ${C.line}` }}>
        <div data-nudges style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{next.map((n) => <button key={n} type="button" className="st-chip" onClick={() => send(n)} style={chip}>{n}</button>)}</div>
        {about.length > 0 && <div data-about style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{about.map((a) => <span key={a.key} style={{ ...chip, cursor: 'default', borderColor: C.accent, color: C.accent, background: C.accentSoft }}>{a.label}<button type="button" aria-label={`Leave out ${a.label}`} onClick={a.off} style={{ ...plain, fontSize: 12, display: 'inline-flex' }}><IconClose /></button></span>)}</div>}
        <Input.TextArea aria-label="Note to the Agent" value={draft} onChange={setDraft} autoSize={{ minRows: 2, maxRows: 8 }} placeholder={about.length ? 'What should change here?' : 'What should change?'} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) { e.preventDefault(); send(draft); } }} />
      </div>
    </div>
  );
};
