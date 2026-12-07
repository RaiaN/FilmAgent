import { useState } from 'react';
import { Button, Input } from '@arco-design/web-react';
import { C, MONO, thumbOf } from '../studio/ui';

// THE SHOTS: the film's shots in order, each with its number, its title, its text and its design: the
// newest FilmJam layout's plan, which a click on the picture opens in FilmJam. A shot with no layout
// yet shows "Design shot" there, which asks the agent to start one. The text is the shot's words, what
// the layout passes read: edited in place, kept as it leaves the box. Clear archives a shot's layouts.

const MADE = (r) => !['running', 'failed', 'rejected'].includes(r.status);
const newest = (rows) => rows.reduce((a, b) => (!a || (b.at || 0) >= (a.at || 0) ? b : a), null);

// A shot's newest finished layout, or null.
export const planFor = (code, results) => newest(results.filter((r) => (r.shot || '') === code && MADE(r) && r.scene));

// a small top-down drawing: a camera's view on two people
const Drawing = () => (
  <svg viewBox="0 0 64 36" width="64" height="36" aria-hidden="true">
    <polygon points="32,32 16,8 48,8" fill="none" stroke={C.muted} strokeWidth="1" strokeDasharray="2 2" />
    <rect x="28" y="30" width="8" height="5" rx="1" fill={C.muted} />
    <circle cx="26" cy="13" r="3" fill="none" stroke={C.muted} strokeWidth="1.2" />
    <circle cx="38" cy="15" r="3" fill="none" stroke={C.muted} strokeWidth="1.2" />
  </svg>
);

// the shot's text: what is typed stays here until it leaves the box, then it is kept
const ShotText = ({ text, onText }) => {
  const [draft, setDraft] = useState(null);
  if (!onText) return <span data-text style={{ fontSize: 13, color: C.text, lineHeight: 1.5 }}>{text}</span>;
  const keep = () => {
    if (draft === null) return;
    const words = draft.trim();
    setDraft(null);
    if (words && words !== text.trim()) onText(words);
  };
  return <Input.TextArea data-text aria-label="Shot text" value={draft !== null ? draft : text} onChange={setDraft} onBlur={keep} autoSize={{ minRows: 1, maxRows: 8 }} placeholder="What happens in this shot" style={{ fontSize: 13, lineHeight: 1.5, color: C.text, background: 'transparent' }} />;
};

// `shots` are the film's shots in order, each { code, title, text, planned, sheet }.
export const ShotsView = ({ shots = [], results = [], say, show, onClear = null, onText = null }) => {
  if (!shots.length) return <div><Button onClick={() => say('Break down the script')}>Break down the script</Button></div>;
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      {shots.map((sh) => {
        const plan = planFor(sh.code, results);
        const open = plan ? () => show(plan.name) : () => say(`Design shot ${sh.code}`);
        return (
          <div key={sh.code} data-shot={sh.code} className="st-row" style={{ display: 'flex', alignItems: 'flex-start', gap: 14, padding: 6, borderRadius: 10 }}>
            <span role="button" data-design-tile onClick={open} title={plan ? `Open ${plan.name} in FilmJam` : `Design shot ${sh.code}`} style={{ width: 144, aspectRatio: '16 / 9', flex: '0 0 auto', borderRadius: 8, overflow: 'hidden', cursor: 'pointer', background: plan ? '#f5f5f4' : 'transparent', boxShadow: `inset 0 0 0 1px ${C.line}`, display: 'grid', placeItems: 'center', alignContent: 'center', gap: 2 }}>
              {plan
                ? <img src={thumbOf(plan.url, 320)} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
                : <><Drawing /><span data-design style={{ fontSize: 12, color: C.muted }}>Design shot</span></>}
            </span>
            <div style={{ display: 'grid', gap: 4, minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, minWidth: 0 }}>
                <span data-code style={{ fontFamily: MONO, fontSize: 14, fontWeight: 700, color: C.accent, flex: '0 0 auto' }}>{sh.code}</span>
                {sh.title && <span data-title style={{ fontSize: 14, color: C.ink, minWidth: 0, flex: 1 }}>{sh.title}</span>}
                {plan && onClear && <span role="button" data-clear className="st-ghost" title="Archive this shot's layouts; it comes back from Archived in Browse" onClick={() => onClear([sh.code])} style={{ marginLeft: 'auto', fontSize: 12.5, color: C.muted, textDecoration: 'underline', cursor: 'pointer', flex: '0 0 auto' }}>Clear</span>}
              </div>
              {sh.planned && <ShotText text={sh.text || ''} onText={onText && ((words) => onText(sh.code, words))} />}
            </div>
          </div>
        );
      })}
    </div>
  );
};
