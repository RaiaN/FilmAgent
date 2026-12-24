import { useEffect, useState } from 'react';
import { Button, Input, Select, Slider } from '@arco-design/web-react';
import { IconClose } from '@arco-design/web-react/icon';
import { C } from '../../studio/ui';
import { CUES, FORCES, MOTIONS, pad, REACH_MS, ROLES, TRANSITIONS } from '../../../utils/film/teaser/model';
import { mono, plain } from './look';

// ONE BEAT BY HAND, beside the stage. Time, move, cut, sound and words show at once; only the
// picture's own words wait for Render, because they draw it again.

const words = (x) => x.replace(/_/g, ' ');
const Row = ({ label, children }) => <label style={{ display: 'grid', gap: 5, fontSize: 13, color: C.text }}>{label}{children}</label>;
const Pick = ({ label, value, all, onChange }) => (
  <Row label={label}>
    <Select aria-label={label} value={value} onChange={onChange} getPopupContainer={(n) => n.closest('.studio') || document.body}>{all.map((x) => <Select.Option key={x} value={x}>{words(x)}</Select.Option>)}</Select>
  </Row>
);
// Text that is kept when it leaves the box.
const Line = ({ label, value, onKeep, area = false }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const keep = () => { if (draft.trim() !== value) onKeep(draft.trim()); };
  return <Row label={label}>{area ? <Input.TextArea aria-label={label} value={draft} onChange={setDraft} onBlur={keep} autoSize={{ minRows: 2, maxRows: 5 }} /> : <Input aria-label={label} value={draft} onChange={setDraft} onBlur={keep} onPressEnter={keep} />}</Row>;
};

export const BeatEditor = ({ beat, change, onClose }) => {
  const [ms, setMs] = useState(beat.durationMs);
  const [prompt, setPrompt] = useState(beat.imagePrompt);
  const [avoid, setAvoid] = useState(beat.negativeAvoidance);
  useEffect(() => setMs(beat.durationMs), [beat.durationMs]);
  useEffect(() => { setPrompt(beat.imagePrompt); setAvoid(beat.negativeAvoidance); }, [beat.imagePrompt, beat.negativeAvoidance]);
  const set = (patch) => change([{ type: 'update_beat', beatId: beat.id, patch }], { merge: beat.id });
  const reworded = prompt.trim() !== beat.imagePrompt || avoid.trim() !== beat.negativeAvoidance;
  return (
    <div data-editor={beat.id} style={{ width: 320, flex: '0 0 320px', overflowY: 'auto', borderLeft: `1px solid ${C.line}`, background: C.panel, padding: 16, boxSizing: 'border-box', display: 'grid', gap: 14, alignContent: 'start' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ ...mono, color: C.accent }}>BEAT {pad(beat.order)}</span>
        <span style={{ ...mono, color: C.muted, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{beat.sceneRef}</span>
        <button type="button" aria-label="Close the beat" onClick={onClose} style={{ ...plain, color: C.text, fontSize: 15 }}><IconClose /></button>
      </div>
      <Row label={`Length: ${(ms / 1000).toFixed(2)} s`}><Slider aria-label="Length" min={REACH_MS[0]} max={REACH_MS[1]} step={50} value={ms} onChange={setMs} onAfterChange={(v) => set({ durationMs: v })} formatTooltip={(v) => `${v} ms`} /></Row>
      <Pick label="Move" value={beat.motion} all={MOTIONS} onChange={(motion) => set({ motion })} />
      {beat.motion !== 'static_hold' && <Row label="How hard it moves"><Slider key={beat.force} aria-label="How hard it moves" min={FORCES[0]} max={FORCES[1]} step={1} defaultValue={beat.force || 3} onAfterChange={(n) => set({ motion: `${beat.motion} ${n}` })} /></Row>}
      <Pick label="Cut in" value={beat.transitionIn} all={TRANSITIONS} onChange={(transitionIn) => set({ transitionIn })} />
      <Pick label="Sound" value={beat.soundCue} all={CUES} onChange={(soundCue) => set({ soundCue })} />
      <Pick label="Role" value={beat.role} all={ROLES} onChange={(role) => set({ role })} />
      <Line label="Caption" value={beat.captionText} onKeep={(captionText) => set({ captionText })} />
      <Line label="Spoken line" value={beat.voiceLine || ''} onKeep={(voiceLine) => set({ voiceLine })} />
      <Line label="Why this beat" area value={beat.subtext} onKeep={(subtext) => set({ subtext })} />
      <Row label="Picture"><Input.TextArea aria-label="Picture" value={prompt} onChange={setPrompt} autoSize={{ minRows: 5, maxRows: 12 }} /></Row>
      <Row label="Not in the picture"><Input.TextArea aria-label="Not in the picture" value={avoid} onChange={setAvoid} autoSize={{ minRows: 1, maxRows: 4 }} /></Row>
      <Button type="primary" disabled={!reworded || !prompt.trim()} onClick={() => change([{ type: 'update_beat', beatId: beat.id, patch: { imagePrompt: prompt.trim(), negativeAvoidance: avoid.trim() }, regenerate: true }])}>Render the new picture</Button>
    </div>
  );
};
