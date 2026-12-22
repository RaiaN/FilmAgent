// RUNNING A PLAN. Code runs the steps, not the agent: every step that waits for nothing starts, those
// that depend on nothing of each other at the same time, and each one's state is saved with the film
// as it changes. What a step makes carries the step's key from the save that made it, so a plan that
// goes on after a stop or a restart finds what it already has and makes only the rest.
import { codesOf, nextCode } from '../studio/codes';
import { allVersions } from '../studio/model';
import { PLAN_TOOLS, VARIATIONS, argsOf, finished, listed, planEffects, platesOf, readySteps, stepNamed } from './plan';

const POLL_MS = 4000;
const CLIP_POLL_MS = 1500;
// The film's store can be out of reach for a moment. Reading or saving the plan's own state then waits
// for it; a tool's failure is never tried again here.
const STORE_WAIT_MS = 5000;
const STORE_WAITS = 24;

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const madeBy = (s, key) => allVersions(s).map((x) => x.v).filter((v) => v.step === key).sort((a, b) => (a.at || 0) - (b.at || 0));
const versionNamed = (s, name) => allVersions(s).find((x) => x.v.name === name)?.v;

// `read(project)` answers with the film; `change(project, fn)` saves a change to it; `call(tool, args,
// { step, again })` runs a tool, stamping what it makes; `settle(project, names)` checks renders and
// answers with the film; `cancelQueued(project, names)` cancels the renders ModelArk has not begun.
// `runs` holds the plans going on this server, by film.
export const createPlanRunner = ({ read, change, call, settle, cancelQueued, isNetworkError, sleep, now, runs }) => {
  const steady = async (work) => {
    for (let i = 0; ; i += 1) {
      try { return await work(); } catch (e) { // eslint-disable-line no-await-in-loop
        if (i >= STORE_WAITS || /There is no film/.test(e.message)) throw e;
        await sleep(STORE_WAIT_MS); // eslint-disable-line no-await-in-loop
      }
    }
  };
  const look = (project) => steady(() => read(project));
  const patchStep = (project, planId, n, patch) => steady(() => change(project, (s) => [s.plan?.id !== planId ? s : { ...s, plan: { ...s.plan, at: now(), steps: s.plan.steps.map((x) => (x.n === n ? { ...x, ...patch } : x)) } }, null]));
  const goes = (s, planId) => s.plan?.id === planId && !!s.plan.going;

  // Until every render of a step has ended. When the plan is stopped, the ones still in the queue are
  // cancelled; one that has begun ends, and is kept.
  const untilEnded = async (project, planId, key) => {
    let s = await look(project);
    let asked = false;
    for (;;) {
      const open = madeBy(s, key).filter((v) => v.status === 'running').map((v) => v.name);
      if (!open.length) return s;
      if (!asked && !goes(s, planId)) { asked = true; await cancelQueued(project, open); } // eslint-disable-line no-await-in-loop
      else await sleep(POLL_MS); // eslint-disable-line no-await-in-loop
      try {
        s = await settle(project, open); // eslint-disable-line no-await-in-loop
      } catch (e) { if (!isNetworkError(e.message)) throw e; }
    }
  };

  // What is still to make, given what the step has: nothing, or the arguments for the rest.
  const restOf = (step, args, good) => {
    const { writes } = PLAN_TOOLS[step.tool];
    if (step.tool === 'cast' && args.names?.length) {
      const names = args.names.filter((name) => !good.some((v) => same(v.label, name)));
      return names.length ? { ...args, names } : null;
    }
    if (writes || step.tool === 'variations') {
      const count = (args.count || (writes ? 1 : VARIATIONS)) - good.length;
      return count > 0 ? { ...args, count } : null;
    }
    return good.length ? null : args;
  };

  // The shot of what a step is made from: a take made from a blockout's clip belongs to its shot.
  const shotOf = (s, names) => names.map((n) => versionNamed(s, n)?.shot).find(Boolean);

  // A step whose prompt is written when it runs: one prompt, then every render of it at once.
  const render = async (project, planId, step, rest, s, opts) => {
    const { count, brief, ...args } = rest;
    // a take follows its blockout's clip in length and shape
    const clip = listed(args.video_refs).map((n) => versionNamed(s, n)).find((v) => v?.takeSeconds);
    if (clip) Object.assign(args, { seconds: clip.takeSeconds, ratio: '16:9' });
    const ask = { for: PLAN_TOOLS[step.tool].writes, brief, ...Object.fromEntries(['refs', 'video_refs', 'audio_refs', 'source', 'model'].filter((k) => args[k] !== undefined).map((k) => [k, args[k]])) };
    const promptFor = JSON.stringify(ask);
    let prompt = step.promptFor === promptFor ? step.prompt : '';
    if (!prompt) {
      ({ prompt } = await call('write_prompt', { project, ...ask }, opts));
      await patchStep(project, planId, step.n, { prompt, promptFor });
      if (!goes(await look(project), planId)) return;
    }
    if (step.tool === 'generate_video' && !args.shot && !args.parent) args.shot = madeBy(s, step.key).map((v) => v.shot).find(Boolean) || shotOf(s, [...listed(args.video_refs), ...listed(args.refs)]);
    // Takes of one step are takes of one shot: a new one is numbered here, so they all start at once.
    if (step.tool === 'generate_video' && !args.shot && !args.parent) {
      const run = runs.get(project);
      args.shot = nextCode([...codesOf(await look(project)), ...run.codes]);
      run.codes.push(args.shot);
    }
    if (!args.shot) delete args.shot;
    await Promise.all(Array.from({ length: count }, () => call(step.tool, { project, ...args, prompt }, opts)));
  };

  // FilmBlock in the director's tab films a blockout: the step says which, and the clip comes back
  // carrying the step's key.
  const film = async (project, planId, step, args) => {
    await patchStep(project, planId, step.n, { clip: { name: args.name, camera: args.camera || '', at: now() }, clipError: '' });
    for (;;) {
      await sleep(CLIP_POLL_MS); // eslint-disable-line no-await-in-loop
      const s = await look(project); // eslint-disable-line no-await-in-loop
      const error = s.plan?.id === planId ? stepNamed(s.plan, step.n)?.clipError : '';
      if (error) throw new Error(error);
      if (madeBy(s, step.key).some(finished) || !goes(s, planId)) return;
    }
  };

  // One step, from what it already has to its results. Answers with the fields to save.
  const doStep = async (project, planId, { n, key }) => {
    let s = await untilEnded(project, planId, key);
    const step = stepNamed(s.plan, n);
    if (!step?.on) return { state: 'waiting' };
    const args = argsOf(s.plan, step, platesOf(s));
    const rest = restOf(step, args, madeBy(s, key).filter(finished));
    let said = '';
    if (rest) {
      const opts = { step: key, again: !!step.again };
      if (step.tool === 'render_blockout') await film(project, planId, step, rest);
      else if (PLAN_TOOLS[step.tool].writes) await render(project, planId, step, rest, s, opts);
      else {
        const shot = step.tool === 'blockout' && !rest.shot && !rest.from ? shotOf(s, listed(rest.refs)) : null;
        const out = await call(step.tool, { project, ...rest, ...(shot ? { shot } : {}) }, opts);
        said = out?.error || listed(out?.boards).find((b) => b.error)?.error || '';
      }
      s = await untilEnded(project, planId, key);
    }
    const made = madeBy(s, key);
    const good = made.filter(finished);
    const results = good.map((v) => v.name);
    const left = step.tool === 'shot_list' ? null : restOf(step, args, good);
    // Stopped with some of it still to make: the rest is made when the plan goes on.
    if (left && !goes(s, planId)) return { state: 'waiting', results };
    const failure = made.filter((v) => v.status === 'failed').map((v) => v.error).pop() || said;
    if (left && (!good.length || step.tool === 'cast')) throw new Error(failure || 'It made nothing.');
    return { state: PLAN_TOOLS[step.tool].exact ? 'done' : 'review', results, ended: now(), error: left ? `${left.count} of ${left.count + good.length} failed: ${failure}` : '' };
  };

  // The loop reads the film, starts what can start, and waits until a step ends or the plan is changed.
  const go = async (project, planId, run) => {
    const active = new Map();
    for (;;) {
      run.again = false;
      const s = await look(project); // eslint-disable-line no-await-in-loop
      const ready = goes(s, planId) ? readySteps(s.plan, planEffects(s.plan, platesOf(s))).filter((x) => !active.has(x.n)) : [];
      if (ready.length) {
        const begun = new Set(ready.map((x) => x.n));
        // eslint-disable-next-line no-await-in-loop
        await steady(() => change(project, (f) => [!goes(f, planId) ? f : { ...f, plan: { ...f.plan, at: now(), steps: f.plan.steps.map((x) => (begun.has(x.n) && x.on && x.state === 'waiting' ? { ...x, state: 'running', started: x.started || now(), error: '' } : x)) } }, null]));
        ready.forEach((x) => {
          active.set(x.n, doStep(project, planId, x)
            .catch((e) => ({ state: 'failed', error: e.message || String(e), ended: now() }))
            .then((patch) => patchStep(project, planId, x.n, { ...patch, again: false, clip: null }))
            .catch(() => {}) // the store stayed out of reach: the step is found unfinished, and goes on from there
            .finally(() => active.delete(x.n)));
        });
      } else if (active.size) {
        await Promise.race([...active.values(), new Promise((r) => { run.wake = r; })]); // eslint-disable-line no-await-in-loop
      } else if (!run.again) return;
    }
  };

  // `first` saves the change that sets the plan going, and answers with its id. A plan that is going
  // already hears that something changed.
  const start = async (project, first) => {
    const id = await first();
    const at = runs.get(project);
    if (at) { Object.assign(at, { id, again: true }); at.wake?.(); return; }
    const run = { id, again: false, codes: [] };
    runs.set(project, run);
    const loop = () => go(project, run.id, run).then(() => { if (run.again) return loop(); runs.delete(project); return null; });
    loop().catch(() => { runs.delete(project); });
  };
  return { start };
};
