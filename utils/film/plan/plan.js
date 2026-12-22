// A PLAN: the steps of a task that takes several, each one of the film's tools, read by the director
// before anything runs. It is saved with the film: { id, title, at, going, delivers, steps }.
// A step is { n, key, tool, args, needs, on, state, results, picked, started, ended, error }: what it
// makes carries its key. Its arguments are the tool's own; `$3` in them means what step 3 made, and a
// step whose prompt is written when it runs takes a `brief` in the place of a `prompt`.
// Every step is work. One that has finished is in review: the director looks at what it made, on the
// step itself, before the next one uses it.
// Pure functions: what a plan may hold, what switching a step off does, which steps can start.
import { mentionSlug } from '../studio/assets';

export const MAX_STEPS = 16;
export const MAX_COUNT = 4;

// What each tool makes, and what its arguments take of the results of other steps. `writes` is the
// kind of prompt written for it. `exact` is a copy of what the director has already seen, made by code:
// there is nothing new in it to review.
export const PLAN_TOOLS = {
  shot_list: {},
  cast: { makes: 'image' },
  variations: { makes: 'image' },
  generate_image: { makes: 'image', writes: 'image', takes: { refs: ['image'] } },
  edit_image: { makes: 'image', takes: { source: ['image'] } },
  storyboard: { makes: 'board' },
  blockout: { makes: 'plan', takes: { refs: ['image', 'video'], from: ['plan'] } },
  render_blockout: { makes: 'video', exact: true, takes: { name: ['plan'] } },
  generate_video: { makes: 'video', writes: 'video', takes: { refs: ['image'], video_refs: ['video'], audio_refs: ['audio'], parent: ['video'] } },
  edit_video: { makes: 'video', writes: 'video_edit', takes: { source: ['video'], refs: ['image'] } },
  grab_frame: { makes: 'image', exact: true, takes: { name: ['video'] } },
  finish: { makes: 'video', takes: { name: ['video'] } },
  assemble: { makes: 'video' },
};
const KIND_WORDS = { image: 'a picture', video: 'a video', plan: 'a blockout', audio: 'a sound', board: 'a storyboard' };
// What a step works on: without it there is no step.
const MUST = ['source', 'name', 'from'];
const TEXTS = ['brief', 'direction', 'instruction', 'note', 'description'];

const OWN = {
  render_blockout: { properties: { name: { type: 'string' }, camera: { type: 'string' } }, required: ['name'] },
};
const LEFT_OUT = ['project', 'prompt', 'marked', 'director_asked_retry'];
// A tool's arguments as a plan gives them: its own, a brief where it takes a prompt, and how many.
export const planSchema = (tool, filmTools) => {
  const { writes } = PLAN_TOOLS[tool];
  const own = OWN[tool] || filmTools.find((t) => t.name === tool).parameters;
  const properties = Object.fromEntries(Object.entries(own.properties).filter(([k]) => !LEFT_OUT.includes(k)));
  if (writes) Object.assign(properties, { brief: { type: 'string' }, count: { type: 'integer', minimum: 1, maximum: MAX_COUNT } });
  return { properties, required: [...(own.required || []).filter((k) => !LEFT_OUT.includes(k)), ...(writes ? ['brief'] : [])] };
};

export const finished = (v) => !['running', 'failed', 'rejected'].includes(v.status);
// Cast & World as a plan reads it: each name with the plate it has, or null.
export const platesOf = (s) => Object.fromEntries(s.elements.filter((e) => !e.viewOf).map((e) => [e.name, e.versions?.find((v) => v.id === e.picked && finished(v))?.name || null]));

export const listed = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]);
const stepOf = (word) => { const m = /^@?\$(\d+)$/.exec(String(word).trim()); return m ? Number(m[1]) : null; };
const stepsCited = (text) => [...String(text || '').matchAll(/@\$(\d+)/g)].map((m) => Number(m[1]));
const CITED = /@([\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)/gu;
const keyOf = (word) => mentionSlug(String(word).replace(/^@/, '')).toLowerCase();
export const hasPlan = (plan) => !!plan?.steps?.length && plan.steps.every((x) => PLAN_TOOLS[x.tool]);
export const stepNamed = (plan, n) => plan.steps.find((x) => x.n === Number(n)) || null;
// Who a drawing step gives a plate, by the name later steps cite.
const drawsOf = (step) => (step.tool === 'cast' ? listed(step.args.names) : step.tool === 'variations' ? listed(step.args.element) : []);
// Several of one thing are for the director to choose from: later steps use the one they pick.
export const VARIATIONS = 4;
export const isChoice = (step) => (PLAN_TOOLS[step.tool].writes ? step.args.count || 1 : step.tool === 'variations' ? step.args.count || VARIATIONS : 1) > 1;
const and = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

const typeError = (value, schema) => {
  if (schema.type === 'array') return Array.isArray(value) && value.every((x) => typeof x === 'string') ? '' : 'is a list of names';
  if (schema.type === 'integer') return Number.isInteger(value) && value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity) ? '' : `is a whole number${schema.maximum ? ` from ${schema.minimum} to ${schema.maximum}` : ''}`;
  if (schema.type === 'number') return typeof value === 'number' ? '' : 'is a number';
  if (schema.type === 'boolean') return typeof value === 'boolean' ? '' : 'is true or false';
  if (typeof value !== 'string') return 'is words';
  return schema.enum && !schema.enum.includes(value) ? `is one of ${schema.enum.join(', ')}` : '';
};

// THE CHECK, before the director sees a plan: every step is a tool with arguments it takes, every name
// is in the film or made by an earlier step, every render is one its model does, and every step leads
// to what was asked for. `film` says what there is: { results: [{ name, mention, type, status, board,
// draft, shot }], elements: [{ name, plate }], limits(model) → { name, min, max, refs, drafts, finals } }.
// `kept` are the finished steps of the plan this one changes. Answers { steps, problems }.
export const checkPlan = ({ steps: given, delivers, kept = [], film, filmTools }) => {
  const problems = [];
  const wrong = (n, text) => problems.push(`Step ${n}: ${text}`);
  const steps = listed(given).map((x) => ({ n: x?.n, tool: x?.tool, args: x?.args && typeof x.args === 'object' ? { ...x.args } : {}, after: listed(x?.after).map(Number) }));
  // A name of several words is cited with hyphens; typed with its spaces it is the same name.
  const spaced = [...new Set([...film.elements.map((e) => e.name), ...[...kept, ...steps].flatMap((x) => drawsOf(x))].filter((name) => typeof name === 'string' && mentionSlug(name) !== name))].sort((a, b) => b.length - a.length);
  steps.forEach((x) => TEXTS.filter((k) => typeof x.args[k] === 'string' && x.args[k].includes('@')).forEach((k) => {
    x.args[k] = spaced.reduce((text, name) => text.replace(new RegExp(`@${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_-])`, 'giu'), `@${mentionSlug(name)}`), x.args[k]);
  }));
  if (!steps.length) return { steps: [], problems: ['The plan has no steps.'] };
  if (kept.length + steps.length > MAX_STEPS) problems.push(`A plan has at most ${MAX_STEPS} steps, not ${kept.length + steps.length}.`);
  const all = [...kept];
  const makes = new Map();
  const kindsOf = (n) => [PLAN_TOOLS[all.find((y) => y.n === n)?.tool]?.makes].filter(Boolean);
  const uses = new Map(kept.map((x) => [x.n, x.needs]));
  const plate = (word) => film.elements.find((e) => keyOf(e.name) === keyOf(word));
  kept.forEach((x) => drawsOf(x).forEach((name) => makes.set(keyOf(name), x.n)));
  let last = Math.max(0, ...kept.map((x) => x.n));
  for (const step of steps) {
    const { n, tool, args } = step;
    if (!Number.isInteger(n) || n <= last) { problems.push(`Steps are numbered in order${last ? `, from ${last + 1}` : ' from 1'}: ${JSON.stringify(n ?? null)} is not the next number.`); return { steps: [], problems }; }
    last = n;
    const about = PLAN_TOOLS[tool];
    if (!about) { wrong(n, `${tool} is not a tool a plan can run. Those are: ${Object.keys(PLAN_TOOLS).join(', ')}.`); continue; } // eslint-disable-line no-continue
    const schema = planSchema(tool, filmTools);
    Object.entries(args).forEach(([k, v]) => {
      if (!schema.properties[k]) wrong(n, `${tool} takes no ${k}. It takes: ${Object.keys(schema.properties).join(', ')}.`);
      else { const e = typeError(v, schema.properties[k]); if (e) wrong(n, `${k} ${e}.`); }
    });
    schema.required.filter((k) => args[k] === undefined || args[k] === '' || (Array.isArray(args[k]) && !args[k].length)).filter((k) => !(tool === 'generate_video' && k === 'seconds' && listed(args.video_refs).some((w) => all.find((y) => y.n === stepOf(w))?.tool === 'render_blockout')))
      .forEach((k) => wrong(n, `${tool} needs ${k}.`));

    // What it is made from: results of earlier steps, results of the film, plates by name.
    const needs = new Set();
    const taken = new Set();
    Object.entries(about.takes || {}).forEach(([field, kinds]) => listed(args[field]).forEach((word) => {
      if (typeof word !== 'string') return;
      const from = stepOf(word);
      if (from) {
        const made = all.some((y) => y.n === from) ? kindsOf(from) : null;
        if (!made) wrong(n, `${field} names step ${from}, which does not come before it.`);
        else if (!made.length) wrong(n, `${field} names step ${from}, which makes nothing to use.`);
        else if (made.every((k) => !kinds.includes(k))) wrong(n, made.includes('board') ? `step ${from} is a storyboard, which is for the director to see, never a reference.` : `${field} takes ${kinds.map((k) => KIND_WORDS[k]).join(' or ')}, and step ${from} makes ${made.map((k) => KIND_WORDS[k]).join(', ')}.`);
        needs.add(from); taken.add(`$${from}`);
        // whoever that step draws comes with it
        all.filter((y) => y.n === from).flatMap(drawsOf).forEach((name) => taken.add(keyOf(name)));
        return;
      }
      const key = keyOf(word);
      if (makes.has(key)) { needs.add(makes.get(key)); taken.add(key); if (!kinds.includes('image')) wrong(n, `${field} takes ${kinds.map((k) => KIND_WORDS[k]).join(' or ')}, and ${word} is a picture.`); return; }
      const el = plate(word);
      const r = film.results.find((x) => x.name.toLowerCase() === key || x.name === el?.plate);
      if (!r) { wrong(n, el ? `${el.name} has no plate, and no earlier step draws one.` : `${word} is not in the film, and no earlier step makes it.`); return; }
      if (['running', 'failed', 'rejected'].includes(r.status)) wrong(n, `${r.name} is ${r.status}.`);
      else if (r.board) wrong(n, `${r.name} is a storyboard, which is for the director to see, never a reference.`);
      else if (!kinds.includes(r.type)) wrong(n, `${field} takes ${kinds.map((k) => KIND_WORDS[k]).join(' or ')}, and ${r.name} is ${KIND_WORDS[r.type]}.`);
      taken.add(key); taken.add(r.name.toLowerCase());
      if (r.mention) taken.add(keyOf(r.mention));
    }));
    TEXTS.filter((k) => k !== 'brief').forEach((k) => stepsCited(args[k]).filter((m) => !taken.has(`$${m}`)).forEach((m) => wrong(n, `${k} cites @$${m}, which is not in its references.`)));
    if (about.writes) {
      const loose = [...stepsCited(args.brief).map((m) => `$${m}`).filter((w) => !taken.has(w)), ...[...String(args.brief || '').matchAll(CITED)].map((m) => m[1]).filter((w) => !taken.has(keyOf(w)))];
      if (loose.length) wrong(n, `the brief cites ${and([...new Set(loose)].map((w) => `@${w}`))}, which ${loose.length > 1 ? 'are' : 'is'} not in its references.`);
      if (tool === 'edit_video' && args.brief && !String(args.brief).includes(`@${String(args.source).replace(/^@/, '')}`)) wrong(n, `an edit's brief cites the video it changes: @${String(args.source).replace(/^@/, '')}.`);
    }

    // What a step draws, and what a render's model does.
    drawsOf(step).forEach((name) => {
      const has = plate(name)?.plate;
      if (has && tool === 'cast') wrong(n, `${name} already has a plate, ${has}: use it, and leave them out of this step.`);
      if (!has) makes.set(keyOf(name), n);
    });
    if (tool === 'generate_video' || tool === 'edit_video') {
      const limit = film.limits(args.model);
      const refs = listed(args.refs).length;
      if (tool === 'generate_video') {
        if (typeof args.seconds === 'number' && !(args.seconds >= limit.min && args.seconds <= limit.max)) wrong(n, `${limit.name} renders ${limit.min} to ${limit.max} seconds, not ${args.seconds}.`);
        if (args.quality === 'draft' && !limit.drafts) wrong(n, `${limit.name} has no draft mode: ask for quality final.`);
        if (args.quality === 'final' && args.resolution && !limit.finals.includes(args.resolution)) wrong(n, `${limit.name} renders finals at ${limit.finals.join(' or ')}, not ${args.resolution}.`);
      }
      if (refs > limit.refs) wrong(n, `${limit.name} takes ${limit.refs} pictures at most, not ${refs}.`);
    }
    if (tool === 'finish' && args.name) {
      const from = all.find((y) => y.n === stepOf(args.name));
      const isDraft = from ? from.tool === 'generate_video' && from.args.quality === 'draft' : !!film.results.find((r) => r.name === String(args.name).replace(/^@/, '').toUpperCase())?.draft;
      if (!isDraft) wrong(n, `finish takes a draft, and ${args.name} is not one.`);
    }

    // What it uses without naming it: the shot list lays out everything after it, a storyboard is drawn
    // with the plates, a cut joins the takes. Only waiting for a step is no use of it.
    all.forEach((x) => {
      if (x.tool === 'shot_list' || (tool === 'storyboard' && x.tool === 'cast') || (tool === 'assemble' && PLAN_TOOLS[x.tool].makes === 'video')) needs.add(x.n);
    });
    uses.set(n, [...needs]);
    step.after.forEach((m) => needs.add(m));
    step.after.filter((m) => !all.some((y) => y.n === m)).forEach((m) => wrong(n, `it comes after step ${m}, which does not come before it.`));
    all.push({ n, tool, args, needs: [...needs].sort((a, b) => a - b), on: true, state: 'waiting' });
  }
  if (problems.length) return { steps: [], problems };

  // Every step leads to something the director asked for.
  const fresh = all.slice(kept.length);
  const asked = listed(delivers).map(Number).filter((n) => all.some((x) => x.n === n));
  const wanted = asked.length ? asked : [fresh[fresh.length - 1].n];
  const used = new Set();
  const reach = (n) => { if (used.has(n)) return; used.add(n); uses.get(n).forEach(reach); };
  wanted.forEach(reach);
  fresh.filter((x) => !used.has(x.n)).forEach((x) => problems.push(`Step ${x.n} (${x.tool}) leads to nothing the director asked for: leave it out, or name it in delivers if they asked for it.`));
  return { steps: problems.length ? [] : fresh, delivers: wanted, problems };
};

// THE SWITCHES. What the plan does with some steps off: for each step, whether it runs, which steps it
// goes without, and which plates of the film stand in for ones that will not be drawn. `plates` is
// { name: plate } of Cast & World as it is now.
export const planEffects = (plan, plates = {}) => {
  const byKey = new Map(Object.entries(plates).filter(([, v]) => v).map(([name, v]) => [keyOf(name), v]));
  const out = new Map();
  const runs = (n) => out.get(n)?.runs;
  const drawer = (word, before) => plan.steps.filter((x) => x.n < before && drawsOf(x).some((name) => keyOf(name) === keyOf(word))).pop();
  plan.steps.forEach((step) => {
    const about = PLAN_TOOLS[step.tool];
    const own = { runs: step.on, without: [], instead: [], needs: 0 };
    if (step.on && !['done', 'review'].includes(step.state)) {
      Object.keys(about.takes || {}).forEach((field) => {
        const words = listed(step.args[field]);
        const lost = words.filter((word) => {
          const m = stepOf(word);
          if (m) return !runs(m);
          const by = drawer(word, step.n);
          if (!by || runs(by.n)) return false;
          if (byKey.has(keyOf(word))) { own.instead.push(byKey.get(keyOf(word))); return false; }
          return true;
        }).map((word) => stepOf(word) || drawer(word, step.n).n);
        if (!lost.length) return;
        if (MUST.includes(field) && lost.length === words.length) { own.runs = false; [own.needs] = lost; } else own.without.push(...lost);
      });
      own.without = [...new Set(own.without)];
      own.instead = [...new Set(own.instead)];
    }
    out.set(step.n, own);
  });
  return out;
};

// The steps a step waits for, as the switches are.
const waitsFor = (plan, effects, step) => step.needs.filter((m) => effects.get(m)?.runs).map((m) => stepNamed(plan, m));
export const readySteps = (plan, effects) => plan.steps.filter((x) => x.state === 'waiting' && effects.get(x.n).runs && waitsFor(plan, effects, x).every((y) => y.state === 'done'));
// Where a step stands: off, waiting, running, review, failed or done. It is in review for as long as
// something is still to be built on it; the last ones have nothing waiting for the director's word.
export const standOf = (plan, effects, step) => {
  if (!effects.get(step.n).runs) return 'off';
  if (step.state !== 'review') return step.state;
  return plan.steps.some((x) => effects.get(x.n).runs && x.state !== 'done' && waitsFor(plan, effects, x).includes(step)) ? 'review' : 'done';
};

// Where the plan stands: new, running, review (by the director), stopping, stopped, failed or done.
export const phaseOf = (plan, effects) => {
  const live = plan.steps.map((x) => standOf(plan, effects, x)).filter((x) => x !== 'off');
  if (live.includes('running')) return plan.going ? 'running' : 'stopping';
  if (live.every((x) => x === 'done')) return 'done';
  const ready = readySteps(plan, effects).length > 0;
  if (plan.going && ready) return 'running';
  if (!ready && live.includes('review')) return 'review';
  if (!plan.going) return plan.steps.some((x) => x.state !== 'waiting' || x.started) ? 'stopped' : 'new';
  return live.includes('failed') ? 'failed' : 'running';
};
// A plan nobody is running any more, the server that ran it having stopped, is a stopped plan: it goes
// on from there. `alive` says it runs on this server.
export const asItStands = (plan, alive, plates) => (hasPlan(plan) && !alive && ['running', 'stopping'].includes(phaseOf(plan, planEffects(plan, plates)))
  ? { ...plan, going: false, lost: true, steps: plan.steps.map((x) => (x.state === 'running' ? { ...x, state: 'waiting' } : x)) }
  : plan);

// WHAT A STEP IS RUN WITH: `$3` becomes the names of what step 3 made, and a name is written the way
// the tools find it. An argument that takes one thing
// takes the first. A sentence of the brief that cites something left out goes with it, and a person
// who will have no plate stays in it by name.
export const argsOf = (plan, step, plates = {}) => {
  const effects = planEffects(plan, plates);
  const made = (n) => { const x = stepNamed(plan, n); return x && effects.get(n).runs ? (x.picked?.length ? x.picked : x.results) || [] : []; };
  const plated = new Set(Object.entries(plates).filter(([, v]) => v).map(([name]) => keyOf(name)));
  const drawn = new Set(plan.steps.flatMap(drawsOf).map(keyOf));
  const missing = (word) => !stepOf(word) && drawn.has(keyOf(word)) && !plated.has(keyOf(word));
  const { takes = {} } = PLAN_TOOLS[step.tool];
  const args = { ...step.args };
  const single = new Map();
  Object.keys(takes).forEach((field) => {
    if (args[field] === undefined) return;
    const names = listed(args[field]).filter((w) => !missing(w)).flatMap((w) => (stepOf(w) ? made(stepOf(w)) : [mentionSlug(String(w).replace(/^@/, ''))]));
    if (Array.isArray(args[field])) { args[field] = names; return; }
    if (stepOf(args[field])) single.set(stepOf(args[field]), names[0]);
    if (names.length) [args[field]] = names; else delete args[field];
  });
  TEXTS.filter((k) => typeof args[k] === 'string').forEach((k) => {
    const cited = (n) => (single.has(n) ? [single.get(n)].filter(Boolean) : made(n));
    args[k] = args[k].split(/(?<=[.!?。！？])(?=\s)|(?=\n)/u).filter((t) => stepsCited(t).every((n) => cited(n).length)).join('')
      .replace(/@\$(\d+)/g, (whole, n) => cited(Number(n)).map((name) => `@${name}`).join(', '))
      .replace(CITED, (whole, word) => (missing(word) ? word.replace(/-/g, ' ') : whole)).trim();
  });
  return args;
};

// THE WORDS on the page. A step is named by what it does, from its own arguments.
export const stepTitle = (step, plan) => {
  const a = step.args;
  const from = (word) => plan.steps.find((x) => x.n === stepOf(word));
  const of = (word) => { const x = from(word); return !x ? String(word || '').replace(/^@/, '') : isChoice(x) ? 'your pick' : { generate_video: 'the take', edit_video: 'the edited video', edit_image: 'the edited picture', generate_image: 'the picture', blockout: 'the blockout', render_blockout: 'the clip', finish: 'the final', grab_frame: 'the frame', assemble: 'the cut' }[x.tool] || `step ${x.n}`; };
  const at = a.shot ? ` of shot ${a.shot}` : '';
  const many = (one, more) => (a.count > 1 ? `${a.count} ${more}` : one);
  const words = {
    shot_list: () => 'Break the script down into shots',
    cast: () => (listed(a.names).length ? `Draw ${and(listed(a.names))}` : 'Draw everyone and everywhere the film needs'),
    variations: () => `Draw ${a.count || VARIATIONS} variations of ${a.element}`,
    generate_image: () => (a.label ? `Make ${many('a picture', 'pictures')}: ${a.label}` : `Make ${many('a picture', 'pictures')}`),
    edit_image: () => `Edit ${of(a.source)}`,
    storyboard: () => (a.shot ? `Draw the storyboard${at}` : 'Draw the storyboards'),
    blockout: () => (a.from ? `Change ${of(a.from)}` : a.shot ? `Block out shot ${a.shot}` : 'Block out the shot'),
    render_blockout: () => `Film ${of(a.name)}`,
    generate_video: () => `Render ${many(a.quality === 'final' ? 'the final take' : 'a draft', a.quality === 'final' ? 'final takes' : 'drafts')}${at}${a.seconds ? `, ${a.seconds} s` : ''}`,
    edit_video: () => `Edit ${of(a.source)}${a.count > 1 ? `, ${a.count} versions` : ''}`,
    grab_frame: () => `Take a frame of ${of(a.name)}`,
    finish: () => `Finish ${of(a.name)} at ${a.resolution || '1080p'}`,
    assemble: () => 'Join the shots into one cut',
  };
  return words[step.tool]();
};
// What a step is about, in the plan's own words, for the line under its name.
export const stepAbout = (step) => String((PLAN_TOOLS[step.tool].makes === 'video' && step.args.label) || step.args.brief || step.args.instruction || step.args.direction || step.args.note || step.args.description || '').replace(/@\$(\d+)/g, 'step $1').replace(CITED, (_, word) => word.replace(/-/g, ' '));
// What the switches do to a step, or nothing when it runs as planned.
export const stepNote = (step, effect) => {
  if (!step.on || ['done', 'review'].includes(step.state)) return '';
  if (!effect.runs) return `Skipped: it needs step ${effect.needs}`;
  return [
    effect.without.length ? `Runs without step ${and(effect.without.map(String))}` : '',
    effect.instead.length ? `Uses ${and(effect.instead)}, already in the film` : '',
  ].filter(Boolean).join(' · ');
};
// The plan as the agent is told of it: numbers, tools, states and names, and in full the arguments too.
export const planLines = (plan, effects, full = false) => plan.steps.map((x) => ({ n: x.n, tool: x.tool, ...(full ? { args: x.args } : {}), state: standOf(plan, effects, x) === 'review' ? 'waits for the director' : standOf(plan, effects, x), ...(x.results?.length ? { made: x.results } : {}), ...(isChoice(x) && x.picked?.length ? { picked: x.picked } : {}), ...(x.state === 'failed' ? { error: x.error } : {}) }));
