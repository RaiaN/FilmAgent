import { useState } from 'react';
import { Button, Input } from '@arco-design/web-react';
import { C, MONO, thumbOf } from '../studio/ui';

// THE SHOTS: the film's shots in order, each with its number, its title, its text and its newest
// blockout's picture, which a click opens in FilmBlock. A shot with no blockout yet shows "Block out"
// there, which asks the agent to build one. The text is the shot's words, what a blockout is built
// from: Edit opens it in a box, kept as it leaves the box. Clear archives a shot's blockouts.

const MADE = (r) => !['running', 'failed', 'rejected'].includes(r.status);
const newest = (rows) => rows.reduce((a, b) => (!a || (b.at || 0) >= (a.at || 0) ? b : a), null);

// A shot's newest blockout, or null.
export const blockoutFor = (code, results) => newest(results.filter((r) => (r.shot || '') === code && MADE(r) && r.form));

// a small top-down drawing: a camera's view on two people
const Drawing = () => (
  <svg viewBox="0 0 64 36" width="64" height="36" aria-hidden="true">
    <polygon points="32,32 16,8 48,8" fill="none" stroke={C.muted} strokeWidth="1" strokeDasharray="2 2" />
    <rect x="28" y="30" width="8" height="5" rx="1" fill={C.muted} />
    <circle cx="26" cy="13" r="3" fill="none" stroke={C.muted} strokeWidth="1.2" />
    <circle cx="38" cy="15" r="3" fill="none" stroke={C.muted} strokeWidth="1.2" />
  </svg>
);

// the shot's text, two lines of it (all of it on hover); Edit opens it in a box, kept as it leaves the box, Esc leaves it as it was
const ShotText = ({ text, editing, onDone, onText }) => {
  const [draft, setDraft] = useState(text);
  if (!editing) return <span data-text title={text} style={{ fontSize: 13, color: C.text, lineHeight: 1.5, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{text}</span>;
  const keep = () => {
    const words = draft.trim();
    onDone();
    if (words && words !== text.trim()) onText(words);
  };
  return <Input.TextArea data-text aria-label="Shot text" autoFocus value={draft} onChange={setDraft} onBlur={keep} onKeyDown={(e) => { if (e.key === 'Escape') onDone(); }} autoSize={{ minRows: 2, maxRows: 10 }} style={{ fontSize: 13, lineHeight: 1.5, color: C.text, background: 'transparent' }} />;
};

// `shots` are the film's shots in order, each { code, title, text, planned, sheet }.
export const ShotsView = ({ shots = [], results = [], say, show, onClear = null, onText = null, script = false }) => {
  const [editing, setEditing] = useState('');
  // The one way to make or remake the shot list. A film is broken down when its shot list has shots;
  // numbers that only results carry are not one. `script` says the film has a script to break down.
  const again = shots.some((sh) => sh.planned);
  const breakdown = shots.length && !script ? null : <div><Button data-break-down onClick={() => say(again ? 'Break down the script again' : 'Break down the script')}>Break down the script</Button></div>;
  if (!shots.length) return breakdown;
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      {breakdown}
      {shots.map((sh) => {
        const plan = blockoutFor(sh.code, results);
        const open = plan ? () => show(plan.name) : () => say(`Block out shot ${sh.code}`);
        return (
          <div key={sh.code} data-shot={sh.code} className="st-row" style={{ display: 'flex', alignItems: 'flex-start', gap: 14, padding: 6, borderRadius: 10 }}>
            <span role="button" data-blockout-tile onClick={open} title={plan ? `Open ${plan.name} in FilmBlock` : `Block out shot ${sh.code}`} style={{ width: 144, aspectRatio: '16 / 9', flex: '0 0 auto', borderRadius: 8, overflow: 'hidden', cursor: 'pointer', background: 'transparent', boxShadow: `inset 0 0 0 1px ${C.line}`, display: 'grid', placeItems: 'center', alignContent: 'center', gap: 2 }}>
              {plan && !plan.url && <span style={{ fontFamily: MONO, fontSize: 12.5, color: C.accent }}>{plan.name}</span>}
              {plan
                ? plan.url && <img src={thumbOf(plan.url, 320)} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
                : <><Drawing /><span data-blockout style={{ fontSize: 12, color: C.muted }}>Block out</span></>}
            </span>
            <div style={{ display: 'grid', gap: 4, minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, minWidth: 0 }}>
                <span data-code style={{ fontFamily: MONO, fontSize: 14, fontWeight: 700, color: C.accent, flex: '0 0 auto' }}>{sh.code}</span>
                {sh.title && <span data-title style={{ fontSize: 14, color: C.ink, minWidth: 0, flex: 1 }}>{sh.title}</span>}
                {sh.planned && onText && editing !== sh.code && <span role="button" data-edit className="st-ghost" onClick={() => setEditing(sh.code)} style={{ marginLeft: 'auto', fontSize: 12.5, color: C.muted, textDecoration: 'underline', cursor: 'pointer', flex: '0 0 auto' }}>Edit</span>}
                {plan && onClear && <span role="button" data-clear className="st-ghost" title="Archive this shot's blockouts; they come back from Archived in Browse" onClick={() => onClear([sh.code])} style={{ fontSize: 12.5, color: C.muted, textDecoration: 'underline', cursor: 'pointer', flex: '0 0 auto' }}>Clear</span>}
              </div>
              {sh.planned && <ShotText key={editing === sh.code ? 'edit' : 'read'} text={sh.text || ''} editing={editing === sh.code} onDone={() => setEditing('')} onText={(words) => onText(sh.code, words)} />}
            </div>
          </div>
        );
      })}
    </div>
  );
};
