import { useEffect, useRef, useState } from 'react';
import { Button, Switch } from '@arco-design/web-react';
import { IconCheck, IconClose, IconDown, IconRight } from '@arco-design/web-react/icon';
import { C, MONO, thumbOf } from '../studio/ui';
import { usePlayable } from './usePlayable';
import { isChoice, listed, phaseOf, planEffects, standOf, stepAbout, stepNote, stepTitle } from '../../utils/film/plan/plan';

// THE AGENT'S STEPS for a task that takes several, in the chat where it proposed them. Each can be
// switched off, and what that does to the others shows at once. While they run each shows its state,
// its time and what it made. A finished step opens for the director's review, and the next one waits
// for it.

const clock = (ms) => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const useTicking = (on) => {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
};
const link = { fontSize: 13, color: C.muted, textDecoration: 'underline', cursor: 'pointer' };
const frame = { position: 'relative', width: '100%', aspectRatio: '16 / 9', borderRadius: 8, overflow: 'hidden', background: '#08090b', display: 'grid', placeItems: 'center' };
const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', display: 'block' };
const oneLine = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

const Take = ({ r }) => {
  const { url, problem } = usePlayable(r);
  if (problem) return <span style={{ fontSize: 12.5, color: C.bad, padding: 10 }}>{problem}</span>;
  return url ? <video src={url} poster={r.poster || undefined} controls playsInline preload="metadata" style={fill} /> : null;
};
// A picture at its own shape, by its height.
const Still = ({ r, height, onClick }) => {
  const url = r.type === 'video' ? r.poster : r.url;
  return url
    ? <img role="button" onClick={onClick} src={thumbOf(url, 640)} alt={r.label || r.name} loading="lazy" decoding="async" style={{ height, minWidth: 40, maxWidth: '100%', objectFit: 'contain', borderRadius: 8, background: '#08090b', display: 'block', cursor: 'pointer' }} />
    : <div role="button" onClick={onClick} style={{ ...frame, width: height * (16 / 9), cursor: 'pointer' }} />;
};
const Name = ({ r, show }) => <span role="button" onClick={() => show(r.name)} style={{ fontFamily: MONO, fontSize: 12.5, color: C.accent, cursor: 'pointer' }}>{r.name}</span>;

// What a step made, small; a click opens it where it lives.
const Made = ({ rows, show }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
    {rows.map((r) => (
      <div key={r.name} data-made={r.name} style={{ display: 'grid', gap: 3 }}>
        {r.status === 'running' ? <div role="button" onClick={() => show(r.name)} className="st-pulse" style={{ ...frame, width: 128, cursor: 'pointer' }}><span style={{ fontSize: 12, color: C.work }}>Rendering</span></div> : <Still r={r} height={72} onClick={() => show(r.name)} />}
        <Name r={r} show={show} />
      </div>
    ))}
  </div>
);

// The review: what the step made, big, and the director's word on it.
const Review = ({ step, rows, show, shots, onApprove }) => {
  const choice = isChoice(step) && rows.length > 1;
  return (
    <div data-review={step.n} style={{ display: 'grid', gap: 12, marginTop: 10 }}>
      {rows.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          {rows.map((r) => (
            <div key={r.name} style={{ display: 'grid', gap: 8, alignContent: 'start', minWidth: 0, ...(r.type === 'video' ? { flex: '1 1 230px', maxWidth: 560 } : {}) }}>
              {r.type === 'video' ? <div style={frame}><Take r={r} /></div> : <Still r={r} height={220} onClick={() => show(r.name)} />}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <Name r={r} show={show} />
                <span style={{ ...oneLine, fontSize: 13, color: C.text, minWidth: 0, flex: 1 }}>{choice ? '' : r.label}</span>
                {choice && <Button size="small" type="primary" data-pick={r.name} onClick={() => onApprove(r.name)}>Use this one</Button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {step.tool === 'shot_list' && (
        <div data-shot-list style={{ display: 'grid', gap: 10, maxHeight: 360, overflowY: 'auto' }}>
          {shots.filter((x) => x.planned).map((x) => (
            <div key={x.code} style={{ display: 'grid', gap: 2, fontSize: 13, lineHeight: 1.5 }}>
              <span style={{ color: C.ink }}><span style={{ fontFamily: MONO, color: C.accent, marginRight: 8 }}>{x.code}</span>{x.title}</span>
              <span style={{ color: C.text, whiteSpace: 'pre-wrap' }}>{x.text}</span>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {!choice && <Button type="primary" size="small" data-approve onClick={() => onApprove()}>Approve</Button>}
        <span style={{ fontSize: 13, color: C.text }}>Want a change? Just say it.</span>
      </div>
    </div>
  );
};

// What the step sends, for who wants to read it.
const Details = ({ step }) => {
  const { brief, instruction, direction, ...rest } = step.args;
  const words = brief || instruction || direction;
  const rows = [
    ['Tool', step.tool],
    ...Object.entries(rest).map(([k, v]) => [k.replace(/_/g, ' '), listed(v).map(String).join(', ')]),
    ...(step.needs.length ? [['after', `step ${step.needs.join(', ')}`]] : []),
  ];
  return (
    <div data-details style={{ marginTop: 10, padding: '10px 12px', borderRadius: 8, background: C.bg, border: `1px solid ${C.line}`, display: 'grid', gap: 8, fontSize: 13, color: C.text }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'max-content minmax(0, 1fr)', gap: '3px 14px' }}>
        {rows.map(([k, v]) => [<span key={`${k}-k`} style={{ color: C.muted }}>{k}</span>, <span key={`${k}-v`} style={{ fontFamily: MONO, fontSize: 12.5, overflowWrap: 'anywhere' }}>{v}</span>])}
      </div>
      {words && <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>{words}</div>}
      {step.prompt && <details><summary style={{ cursor: 'pointer', color: C.muted }}>The prompt it was rendered from</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: '6px 0 0', fontFamily: MONO, fontSize: 12, lineHeight: 1.55 }}>{step.prompt}</pre></details>}
    </div>
  );
};

// The step's number, coloured by where it stands.
const MARKS = { running: [C.work, C.work], review: [C.accent, C.accentInk, C.accent], done: [C.good, C.good], failed: [C.bad, C.bad], off: [C.lineHi, C.muted] };
const Mark = ({ n, stand }) => {
  const [line, ink, inside = 'transparent'] = MARKS[stand] || [C.lineHi, C.text];
  return (
    <span className={stand === 'running' ? 'st-pulse' : undefined} style={{ width: 22, height: 22, borderRadius: 11, border: `1.5px solid ${line}`, background: inside, color: ink, display: 'grid', placeItems: 'center', fontFamily: MONO, fontSize: 12, fontWeight: 600 }}>
      {stand === 'done' ? <IconCheck /> : stand === 'failed' ? <IconClose /> : n}
    </span>
  );
};
const WORDS = { off: ['Off', C.muted], review: ['Your review', C.accent], failed: ['Failed', C.bad] };

const Step = ({ step, plan, effect, stand, results, onPlan, show, shots }) => {
  const [open, setOpen] = useState(false);
  const made = results.filter((r) => r.step === step.key && !['failed', 'rejected'].includes(r.status)).sort((a, b) => a.at - b.at);
  const kept = stand === 'done' && isChoice(step) && step.picked?.length ? made.filter((r) => step.picked.includes(r.name)) : made;
  const note = stepNote(step, effect);
  const about = stepAbout(step);
  const review = stand === 'review';
  const [word, colour] = stand === 'running' ? [clock(Date.now() - step.started), C.work] : stand === 'done' ? [clock(step.ended - step.started), C.muted] : WORDS[stand] || [];
  return (
    <div data-step={step.n} data-state={stand} style={{ padding: '10px 14px', borderTop: `1px solid ${C.line}`, boxShadow: review ? `inset 2px 0 0 ${C.accent}` : 'none', opacity: stand === 'off' ? 0.55 : 1 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '22px minmax(0, 1fr) auto', gap: '0 10px', alignItems: 'start' }}>
        <Mark n={step.n} stand={stand} />
        <div role="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={{ cursor: 'pointer', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, fontSize: 14.5, lineHeight: 1.5, color: C.ink }}><span data-title style={{ minWidth: 0 }}>{stepTitle(step, plan)}</span><span style={{ fontSize: 11, color: C.muted }}>{open ? <IconDown /> : <IconRight />}</span></div>
          {about && !open && <div style={{ ...oneLine, fontSize: 13, color: C.muted, lineHeight: 1.5 }}>{about}</div>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 22 }}>
          {word && <span className={stand === 'running' ? 'st-pulse' : undefined} style={{ fontFamily: ['running', 'done'].includes(stand) ? MONO : undefined, fontSize: 12.5, whiteSpace: 'nowrap', color: colour }}>{word}</span>}
          {['waiting', 'failed'].includes(step.state) && <Switch size="small" aria-label={`Step ${step.n}`} checked={step.on} onChange={(on) => onPlan('switch', { step: step.n, on })} style={{ background: step.on ? '#5b6472' : C.line }} />}
        </div>
      </div>
      <div style={{ paddingLeft: 32 }}>
        {note && <div data-note style={{ fontSize: 13, color: C.gold, lineHeight: 1.5 }}>{note}</div>}
        {step.error && stand !== 'off' && <div data-error style={{ fontSize: 13, color: stand === 'failed' ? C.bad : C.warn, lineHeight: 1.5 }}>{step.error}</div>}
        {open && <Details step={step} />}
        {!review && kept.length > 0 && <Made rows={kept} show={show} />}
      </div>
      {review && <Review step={step} rows={made.filter((r) => step.results.includes(r.name))} show={show} shots={shots} onApprove={(name) => onPlan('run', { step: step.n, ...(name ? { picked: [name] } : {}) })} />}
    </div>
  );
};

// `onPlan(action, fields)`: run, stop, switch or close.
export const Steps = ({ plan, plates, results, onPlan, show, shots = [] }) => {
  const effects = planEffects(plan, plates);
  const phase = phaseOf(plan, effects);
  const stands = new Map(plan.steps.map((x) => [x.n, standOf(plan, effects, x)]));
  const [sent, setSent] = useState(false);
  useTicking(plan.steps.some((x) => x.state === 'running'));
  const live = plan.steps.filter((x) => stands.get(x.n) !== 'off');
  const at = (stand) => live.filter((x) => stands.get(x.n) === stand).map((x) => x.n);
  const reviews = at('review').join();
  // What comes to review comes into sight.
  const card = useRef(null);
  useEffect(() => { if (reviews) card.current?.querySelector('[data-review]')?.scrollIntoView({ block: 'nearest' }); }, [reviews]);
  const act = (action) => { setSent(true); onPlan(action).finally(() => setSent(false)); };
  const words = {
    stopping: 'Stopping. What has begun finishes and is kept.',
    stopped: plan.lost ? 'Stopped because the app restarted.' : 'Stopped.',
  }[phase];
  const button = { new: 'Run', stopped: 'Continue', failed: 'Try again' }[phase];
  const canDiscard = !!button || phase === 'review';
  return (
    <div ref={card} data-steps data-phase={phase} style={{ border: `1px solid ${C.lineHi}`, borderRadius: 12, background: C.bg, overflow: 'hidden' }}>
      <div style={{ padding: '11px 14px' }}>
        <div data-plan-title style={{ fontSize: 15, fontWeight: 700, color: C.ink, lineHeight: 1.4 }}>{plan.title}</div>
        {phase === 'new' && <div style={{ fontSize: 13, color: C.text, lineHeight: 1.5 }}>Switch off what you don&apos;t want. You review each result before the next step uses it.</div>}
      </div>
      {plan.steps.map((step) => <Step key={step.key} step={step} plan={plan} effect={effects.get(step.n)} stand={stands.get(step.n)} results={results} onPlan={onPlan} show={show} shots={shots} />)}
      {(canDiscard || words) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 14px', padding: '11px 14px', borderTop: `1px solid ${C.line}` }}>
          {words && <span data-words style={{ fontSize: 13, color: C.text, lineHeight: 1.5 }}>{words}</span>}
          {button && <Button type="primary" data-go disabled={!live.length} loading={sent} onClick={() => act('run')}>{button}</Button>}
          {canDiscard && <span role="button" data-close title="The steps go away. What they made stays in the film." className="st-ghost" onClick={() => act('close')} style={link}>Discard</span>}
        </div>
      )}
    </div>
  );
};
