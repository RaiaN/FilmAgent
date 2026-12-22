/**
 * @jest-environment node
 */
// A PLAN is checked before the director reads it, its switches say what they do to the rest, and code
// runs it: what depends on nothing starts together, each finished step waits for the director's review
// before the next one uses it, and nothing is rendered twice across a stop, a failure or a restart.
const { AsyncLocalStorage } = require('async_hooks');
const { FILM_TOOLS, createFilmTools } = require('../utils/film/tools');
const { applyDeployModels, MODEL_ENV_VARS, setFilmScope } = require('../utils/film/suiteConfig');
const { emptyStudio } = require('../utils/film/studio/model');
const { mergeStudio } = require('../utils/film/studio/sync');
const { argsOf, checkPlan, phaseOf, planEffects, standOf, stepAbout, stepNote, stepTitle } = require('../utils/film/plan/plan');

const filmPicks = new AsyncLocalStorage();
setFilmScope(() => filmPicks.getStore() || null);
applyDeployModels(Object.fromEntries(Object.keys(MODEL_ENV_VARS).map((k) => [k, `test-${k}`])));

beforeAll(() => { require('../utils/film/skills').primeSkills(require('../utils/film/server/skillsDisk').readSkillsFromDisk(require('path').join(__dirname, '..'))); });

const LIMITS = () => ({ name: 'Seedance 2.5', min: 5, max: 30, refs: 9, drafts: true, finals: ['1080p', '4K'] });
const FILM = { results: [{ name: 'R5', mention: 'Bakery', type: 'image', status: 'picked' }, { name: 'R7', type: 'image', status: 'review', board: true }, { name: 'T2', type: 'video', status: 'review', draft: true }], elements: [{ name: 'Bakery', plate: 'R5' }, { name: 'Tom', plate: null }], limits: LIMITS };
const check = (steps, more = {}) => checkPlan({ steps, film: FILM, filmTools: FILM_TOOLS, ...more });

const BAKERY = [
  { n: 1, tool: 'cast', args: { names: ['Maya'], brief: 'a baker in her forties' } },
  { n: 2, tool: 'blockout', args: { direction: 'Maya carries bread to the counter', seconds: 15 } },
  { n: 3, tool: 'render_blockout', args: { name: '$2' } },
  { n: 4, tool: 'generate_video', args: { brief: 'Maya, @Maya, carries bread to the counter in the bakery, @Bakery. The staging and the camera are those of @$3.', refs: ['Maya', 'Bakery'], video_refs: ['$3'], quality: 'draft', count: 3 } },
  { n: 5, tool: 'finish', args: { name: '$4' } },
];
const planOf = (steps, more) => ({ id: 'plan-1', title: 'Maya in the bakery', going: false, steps: check(steps, more).steps.map((x) => ({ ...x, key: `step-${x.n}` })) });
const off = (plan, ...ns) => ({ ...plan, steps: plan.steps.map((x) => (ns.includes(x.n) ? { ...x, on: false } : x)) });

describe('the check', () => {
  test('a sound plan passes, and each step knows what it waits for', () => {
    const { steps, problems, delivers } = check(BAKERY);
    expect(problems).toEqual([]);
    expect(delivers).toEqual([5]);
    expect(Object.fromEntries(steps.map((x) => [x.n, x.needs]))).toEqual({ 1: [], 2: [], 3: [2], 4: [1, 3], 5: [4] });
  });
  test.each([
    ['a tool a plan does not run', [{ n: 1, tool: 'cancel', args: {} }], /cancel is not a tool a plan can run/],
    ['an argument the tool does not take', [{ n: 1, tool: 'cast', args: { names: ['Ann'], style: 'noir' } }], /cast takes no style/],
    ['a missing argument', [{ n: 1, tool: 'generate_video', args: { brief: 'x', seconds: 5 } }], /generate_video needs quality/],
    ['a prompt where a brief goes', [{ n: 1, tool: 'generate_video', args: { prompt: 'x', seconds: 5, quality: 'draft' } }], /takes no prompt/],
    ['a name the film does not have', [{ n: 1, tool: 'edit_image', args: { source: 'R99', instruction: 'x' } }], /R99 is not in the film/],
    ['someone with no plate', [{ n: 1, tool: 'generate_video', args: { brief: '@Tom walks', refs: ['Tom'], seconds: 5, quality: 'draft' } }], /Tom has no plate/],
    ['a step that comes later', [{ n: 1, tool: 'finish', args: { name: '$2' } }], /step 2, which does not come before it/],
    ['the wrong kind of thing', [{ n: 1, tool: 'cast', args: { names: ['Ann'] } }, { n: 2, tool: 'edit_video', args: { source: '$1', brief: '@$1 at night' } }], /source takes a video, and step 1 makes a picture/],
    ['a storyboard as a reference', [{ n: 1, tool: 'generate_video', args: { brief: 'as in @R7', refs: ['R7'], seconds: 5, quality: 'draft' } }], /R7 is a storyboard/],
    ['a length the model does not render', [{ n: 1, tool: 'generate_video', args: { brief: 'x', seconds: 60, quality: 'draft' } }], /renders 5 to 30 seconds, not 60/],
    ['a final of something that is no draft', [{ n: 1, tool: 'generate_video', args: { brief: 'x', seconds: 5, quality: 'final' } }, { n: 2, tool: 'finish', args: { name: '$1' } }], /finish takes a draft/],
    ['a citation outside the references', [{ n: 1, tool: 'generate_video', args: { brief: '@Bakery at dawn', seconds: 5, quality: 'draft' } }], /cites @Bakery, which is not in its references/],
    ['drawing someone who has a plate', [{ n: 1, tool: 'cast', args: { names: ['Bakery'] } }], /Bakery already has a plate, R5/],
    ['a step that leads nowhere', [{ n: 1, tool: 'blockout', args: { direction: 'x' } }, { n: 2, tool: 'generate_video', args: { brief: 'x', seconds: 5, quality: 'draft' } }], /Step 1 \(blockout\) leads to nothing/],
    ['a step for the director', [{ n: 1, tool: 'cast', args: { names: ['Ann'] } }, { n: 2, tool: 'ask_director', args: { show: ['$1'] } }], /ask_director is not a tool a plan can run/],
    ['numbers out of order', [{ n: 2, tool: 'cast', args: { names: ['Ann'] } }, { n: 1, tool: 'cast', args: { names: ['Bo'] } }], /numbered in order/],
    ['no steps', [], /no steps/],
  ])('it refuses %s', (_, steps, why) => {
    const { problems } = check(steps);
    expect(problems.join('\n')).toMatch(why);
  });
  test('a name typed with its spaces after @ is that name', () => {
    const { steps, problems } = check([{ n: 1, tool: 'cast', args: { names: ['Old Baker', 'Old'] } }, { n: 2, tool: 'generate_video', args: { brief: '@OLD BAKER hands @Old a loaf', refs: ['Old Baker', 'Old'], seconds: 5, quality: 'draft' } }]);
    expect(problems).toEqual([]);
    expect(steps[1].args.brief).toBe('@Old-Baker hands @Old a loaf');
  });
  test('taking what a step drew is taking everyone it drew', () => {
    const { problems } = check([{ n: 1, tool: 'cast', args: { names: ['Ann', 'Bo'] } }, { n: 2, tool: 'generate_video', args: { brief: '@Ann waves to @Bo', refs: ['$1'], seconds: 5, quality: 'draft' } }]);
    expect(problems).toEqual([]);
  });
  test('it names every problem at once', () => {
    expect(check([{ n: 1, tool: 'cast', args: { style: 'noir', names: ['Bakery'] } }, { n: 2, tool: 'finish', args: {} }]).problems.length).toBeGreaterThanOrEqual(3);
  });
  test('a storyboard is a step only when the director asked for it', () => {
    const steps = [{ n: 1, tool: 'storyboard', args: { shot: '010' } }, { n: 2, tool: 'generate_video', args: { brief: 'x', seconds: 5, quality: 'draft' }, after: [1] }];
    expect(check(steps).problems.join()).toMatch(/Step 1 \(storyboard\) leads to nothing/);
    expect(check(steps, { delivers: [1, 2] }).problems).toEqual([]);
  });
});

describe('the switches', () => {
  const plates = { Bakery: 'R5', Maya: null, Tom: null };
  const effects = (plan, now = plates) => Object.fromEntries([...planEffects(plan, now)].map(([n, e]) => [n, e.runs]));
  test('a step that needs one that is off is skipped, and a render goes without it', () => {
    const plan = off(planOf(BAKERY), 2);
    expect(effects(plan)).toEqual({ 1: true, 2: false, 3: false, 4: true, 5: true });
    const e = planEffects(plan, plates);
    expect(stepNote(plan.steps[2], e.get(3))).toBe('Skipped: it needs step 2');
    expect(stepNote(plan.steps[3], e.get(4))).toBe('Runs without step 3');
  });
  test('a plate the film has stands in for the one that is not drawn', () => {
    const plan = off(planOf(BAKERY), 1);
    expect(planEffects(plan, plates).get(4).without).toEqual([1]);
    const now = planEffects(plan, { ...plates, Maya: 'R9' }).get(4);
    expect([now.without, now.instead]).toEqual([[], ['R9']]);
  });
  test('a sentence about something left out leaves the brief with it, and a person stays by name', () => {
    const plan = off(planOf(BAKERY), 1, 2);
    const args = argsOf(plan, plan.steps[3], plates);
    expect(args.brief).toBe('Maya, Maya, carries bread to the counter in the bakery, @Bakery.');
    expect([args.refs, args.video_refs]).toEqual([['Bakery'], []]);
  });
  test('what a step made goes in by its name', () => {
    const plan = planOf(BAKERY);
    plan.steps[2] = { ...plan.steps[2], state: 'done', results: ['T5'] };
    const args = argsOf(plan, plan.steps[3], { ...plates, Maya: 'R9' });
    expect(args.video_refs).toEqual(['T5']);
    expect(args.brief).toContain('those of @T5.');
  });
  test('a name of several words goes in the way the tools find it', () => {
    const film = { ...FILM, elements: [{ name: 'Old Baker', plate: 'R5' }], results: [{ name: 'R5', mention: 'Old-Baker', type: 'image', status: 'picked' }] };
    const [step] = checkPlan({ steps: [{ n: 1, tool: 'generate_video', args: { brief: '@Old Baker waves', refs: ['Old Baker', '@R5'], seconds: 5, quality: 'draft' } }], film, filmTools: FILM_TOOLS }).steps;
    const args = argsOf({ steps: [step] }, step, { 'Old Baker': 'R5' });
    expect([args.refs, args.brief]).toEqual([['Old-Baker', 'R5'], '@Old-Baker waves']);
  });
  test('steps are named by what they do', () => {
    const plan = planOf(BAKERY);
    expect(plan.steps.map((x) => stepTitle(x, plan))).toEqual(['Draw Maya', 'Block out the shot', 'Film the blockout', 'Render 3 drafts', 'Finish your pick at 1080p']);
  });
  test('what a step is about reads as words', () => {
    expect(stepAbout({ tool: 'generate_video', args: { brief: '@Old-Baker waves, filmed like @$3.' } })).toBe('Old Baker waves, filmed like step 3.');
  });
  test('a finished step is in review for as long as something is to be built on it', () => {
    const plan = planOf(BAKERY);
    plan.steps[0] = { ...plan.steps[0], state: 'review', results: ['R9'] };
    const stand = (x) => standOf(x, planEffects(x, plates), x.steps[0]);
    expect(stand(plan)).toBe('review');
    expect(stand(off(plan, 4))).toBe('done');
  });
});

test('the later plan stands when two copies of a film merge', () => {
  const a = { ...emptyStudio(), plan: { at: 5, steps: [{ n: 1 }] } };
  const b = { ...emptyStudio(), plan: { at: 9, steps: [] } };
  expect(mergeStudio(a, b).plan.at).toBe(9);
  expect(mergeStudio(b, a).plan.at).toBe(9);
  expect(mergeStudio(a, emptyStudio()).plan.at).toBe(5);
});

// ---- running -------------------------------------------------------------------------------------
// each test has a film of its own: the server keeps what runs by film
let PROJECT = '';
let films = 0;
const world = () => {
  films += 1;
  PROJECT = `film-plan-${films}`;
  const cloud = new Map();
  let stamp = 0;
  const started = [];
  const cancelled = [];
  const over = new Set(); // tasks that have ended at Ark
  const broken = new Set(); // tasks that failed there
  const w = { hold: false, queued: false, written: 0, drawn: 0, cloud, started, cancelled, over, broken };
  const api = {
    get: async (route) => {
      if (route.startsWith('/api/film/cloud')) { const m = cloud.get(PROJECT); if (!m) throw new Error('No cloud save found for this project'); return JSON.parse(JSON.stringify(m)); }
      const id = /taskId=([^&]+)/.exec(route)[1];
      if (broken.has(id)) return { status: 'failed', error: 'The model refused it.' };
      return !w.hold || over.has(id) ? { status: 'succeeded', video_url: `${id}.mp4`, video_cache_url: `${id}.mp4` } : { status: 'running' };
    },
    post: async (route, body) => {
      if (route === '/api/film/cloud') { stamp += 1; cloud.set(PROJECT, JSON.parse(JSON.stringify({ project: body.project, revision: `s${stamp}` }))); return { ok: true }; }
      if (route === '/api/film/cancel') { if (!w.queued) return { cancelled: false, error: 'running' }; cancelled.push(body.taskId); return { cancelled: true }; }
      if (route === '/api/film/preserve') return { assetId: `asset-${body.name}` };
      if (route === '/api/film/imagine') { w.drawn += 1; return { cacheUrl: `gen${w.drawn}.png` }; }
      if (route === '/api/film/frames') return { frames: body.timestamps.map((t) => ({ t, url: `f${t}` })) };
      if (route.startsWith('/api/film/library')) return { items: [] };
      if (route === '/api/film/upload') return { url: 'up', cacheUrl: 'up.png', assetId: 'asset-up' };
      throw new Error(`unexpected ${route}`);
    },
  };
  const make = () => createFilmTools({
    withFilm: (picks, fn) => filmPicks.run(picks, fn),
    api,
    client: {
      startVideo: async () => { const taskId = `task-${started.length + 1}`; started.push(taskId); return { taskId }; },
      generateImage: async () => ({ url: 'x', cacheUrl: 'x.png' }),
      // a prompt that cites what its brief cites, in numbers
      reason: async ({ prompt }) => { w.written += 1; return { content: ['A loaf on a counter', ...new Set(String(prompt).match(/@Image\d+/g))].join(' ') }; },
    },
    probe: async () => ({ type: 'image', width: 10, height: 10 }),
    skills: async () => [],
    sleep: () => new Promise((r) => { setTimeout(r, 1); }),
  });
  w.tools = make();
  w.call = (name, args = {}) => w.tools.call(name, { project: PROJECT, ...args });
  w.plan = async () => (await w.call('results')).plan;
  w.states = async () => Object.fromEntries((await w.plan()).steps.map((x) => [x.n, x.state]));
  w.until = async (ok) => { for (let i = 0; i < 400; i += 1) { if (await ok()) return; await new Promise((r) => { setTimeout(r, 5); }); } throw new Error(`never: ${JSON.stringify((await w.plan()).steps.map((x) => [x.n, x.state, x.error]))}`); }; // eslint-disable-line no-await-in-loop
  w.phase = async () => (await w.call('list_project')).plan.state;
  return w;
};
const PICTURES = [
  { n: 1, tool: 'generate_image', args: { brief: 'a loaf', label: 'Loaf', count: 2 } },
  { n: 2, tool: 'generate_image', args: { brief: 'a jar', label: 'Jar' } },
  { n: 3, tool: 'generate_image', args: { brief: 'The loaf, @$1, beside the jar, @$2', refs: ['$1', '$2'] } },
];
const open = async (steps, more = {}) => {
  const w = world();
  await w.call('ensure_project', { name: 'Test' });
  await w.call('plan', { action: 'propose', title: 'Bread', steps, ...more });
  return w;
};

describe('running', () => {
  test('nothing runs until the director says so; then each finished step waits for their review', async () => {
    const w = await open(PICTURES);
    expect(await w.phase()).toBe('new');
    expect(w.drawn).toBe(0);
    await w.call('plan', { action: 'run' });
    await w.until(async () => (await w.phase()) === 'review');
    expect(await w.states()).toEqual({ 1: 'review', 2: 'review', 3: 'waiting' });
    const [loaf, jar] = (await w.plan()).steps.map((x) => x.results);
    expect([loaf.length, jar.length]).toEqual([2, 1]);
    // two loaves are for them to choose from, and one jar for them to approve
    await expect(w.call('plan', { action: 'run' })).rejects.toThrow(/Which one\? /);
    await expect(w.call('plan', { action: 'run', step: 1, picked: ['R9'] })).rejects.toThrow(/No result R9/);
    await expect(w.call('plan', { action: 'run', step: 1, picked: jar })).rejects.toThrow(/The choice is from/);
    await w.call('plan', { action: 'run', step: 2 });
    expect(await w.states()).toEqual({ 1: 'review', 2: 'done', 3: 'waiting' });
    await w.call('plan', { action: 'run', picked: [loaf[1]] });
    await w.until(async () => (await w.phase()) === 'done');
    // the last one is built from the loaf they picked, and nothing waits for a review of it
    const both = (await w.plan()).steps[2].results;
    expect(JSON.stringify((await w.call('read_result', { name: both[0] })).refs)).toContain(loaf[1]);
    expect(JSON.stringify((await w.call('read_result', { name: both[0] })).refs)).not.toContain(loaf[0]);
    await expect(w.call('plan', { action: 'run' })).rejects.toThrow('Every step of the plan is done.');
  });

  const TAKES = [{ n: 1, tool: 'generate_video', args: { brief: 'bread rises', seconds: 5, quality: 'draft', count: 3 } }, { n: 2, tool: 'finish', args: { name: '$1' } }];
  // the prompt writer is a planner call of its own, checked elsewhere
  const withPrompt = async (w) => {
    const film = w.cloud.get(PROJECT).project.studio;
    film.plan.steps[0].prompt = 'bread rises';
    film.plan.steps[0].promptFor = JSON.stringify({ for: 'video', brief: 'bread rises' });
  };

  test('drafts of one step share one shot, and the pick is finished', async () => {
    const w = await open(TAKES);
    await withPrompt(w);
    await w.call('plan', { action: 'run' });
    await w.until(async () => (await w.phase()) === 'review');
    expect(w.started).toHaveLength(3);
    const { results } = await w.call('results');
    expect(new Set(results.map((r) => r.shot))).toEqual(new Set(['010']));
    await w.call('plan', { action: 'run', picked: ['T2'] });
    await w.until(async () => (await w.phase()) === 'done');
    expect(await w.call('read_result', { name: 'T4' })).toMatchObject({ parent: 'T2', by: 'final' });
    expect((await w.call('list_project')).shots[0]).toMatchObject({ shot: '010' });
  });

  test('a stop keeps what has begun, starts nothing new, and going on renders nothing twice', async () => {
    const w = await open(TAKES);
    await withPrompt(w);
    w.hold = true;
    await w.call('plan', { action: 'run' });
    await w.until(async () => w.started.length === 3);
    await w.call('plan', { action: 'stop' });
    expect(await w.phase()).toBe('stopping');
    w.hold = false;
    await w.until(async () => (await w.phase()) === 'review');
    expect((await w.plan()).steps[0].results).toHaveLength(3);
    await w.call('plan', { action: 'run', picked: ['T1'] });
    await w.until(async () => (await w.phase()) === 'done');
    expect(w.started).toHaveLength(4); // the three drafts, and the final of the one they picked
  });

  test('a stop cancels what is still in the queue, and going on renders only what is missing', async () => {
    const w = await open(TAKES);
    await withPrompt(w);
    w.hold = true;
    await w.call('plan', { action: 'run' });
    await w.until(async () => (await w.call('results')).results.length === 3 && w.started.length === 3);
    w.over.add('task-1');
    await w.until(async () => (await w.call('results')).results.filter((r) => r.status === 'review').length === 1);
    w.queued = true;
    await w.call('plan', { action: 'stop' });
    await w.until(async () => (await w.phase()) === 'stopped');
    expect(w.cancelled.sort()).toEqual(['task-2', 'task-3']);
    expect(await w.states()).toEqual({ 1: 'waiting', 2: 'waiting' });
    w.hold = false;
    await w.call('plan', { action: 'run' });
    await w.until(async () => (await w.phase()) === 'review');
    expect(w.started).toHaveLength(5);
    expect(new Set((await w.call('results')).results.map((r) => r.shot))).toEqual(new Set(['010']));
    expect((await w.plan()).steps[0].results).toHaveLength(3);
  });

  test('a step that fails says why, holds back only what needs it, and is tried again when asked', async () => {
    const w = await open([TAKES[0], TAKES[1], { n: 3, tool: 'generate_image', args: { brief: 'a jar' } }], { delivers: [2, 3] });
    await withPrompt(w);
    ['task-1', 'task-2', 'task-3'].forEach((t) => w.broken.add(t));
    await w.call('plan', { action: 'run' });
    await w.until(async () => (await w.phase()) === 'failed');
    expect(await w.states()).toEqual({ 1: 'failed', 2: 'waiting', 3: 'review' });
    expect((await w.plan()).steps[0].error).toBe('The model refused it.');
    // asked for again, it starts over on a prompt written anew
    w.hold = true;
    await w.call('plan', { action: 'run' });
    expect((await w.plan()).steps[0]).toMatchObject({ again: true, prompt: '' });
  });

  test('a restart leaves the plan stopped, with what it made still counted', async () => {
    const w = await open(TAKES);
    await withPrompt(w);
    w.hold = true;
    await w.call('plan', { action: 'run' });
    await w.until(async () => w.started.length === 3 && (await w.states())[1] === 'running');
    const saved = JSON.stringify(w.cloud.get(PROJECT));
    w.hold = false;
    await w.until(async () => (await w.phase()) === 'review');
    // the film as the server left it when it died
    w.cloud.set(PROJECT, JSON.parse(saved));
    expect(await w.phase()).toBe('stopped');
    expect((await w.plan()).lost).toBe(true);
    await w.call('plan', { action: 'run' });
    await w.until(async () => (await w.phase()) === 'review');
    expect(w.started).toHaveLength(3);
  });

  test('a finished step stays on, and with nothing left to build on it the plan is done', async () => {
    const w = await open(PICTURES);
    await w.call('plan', { action: 'run' });
    await w.until(async () => (await w.phase()) === 'review');
    await expect(w.call('plan', { action: 'switch', step: 1, on: false })).rejects.toThrow('Step 1 is done.');
    await w.call('plan', { action: 'switch', step: 3, on: false });
    expect(await w.phase()).toBe('done');
  });

  test('a change to a plan under way keeps its finished steps and goes on; before it runs, it is read again', async () => {
    const w = await open(PICTURES);
    await w.call('plan', { action: 'run' });
    await w.until(async () => (await w.phase()) === 'review');
    const [loaf] = (await w.plan()).steps[0].results;
    await expect(w.call('plan', { action: 'propose', revises: true, steps: [{ n: 2, tool: 'edit_image', args: { source: loaf, instruction: 'x' } }] })).rejects.toThrow(/from 3/);
    await w.call('plan', { action: 'propose', revises: true, steps: [{ n: 3, tool: 'edit_image', args: { source: loaf, instruction: 'make it dawn' } }] });
    // the change is their answer to what was in review
    await w.until(async () => (await w.phase()) === 'done');
    expect((await w.call('results')).results).toHaveLength(4);
    const unread = await open(PICTURES);
    await unread.call('plan', { action: 'propose', revises: true, steps: PICTURES.slice(0, 1) });
    expect(await unread.phase()).toBe('new');
  });

  test('FilmBlock films a blockout for a step, once, or says why not', async () => {
    const w = await open([{ n: 1, tool: 'generate_image', args: { brief: 'a jar' } }]);
    const film = w.cloud.get(PROJECT).project.studio;
    film.unplaced.versions.push({ id: 'v-p', name: 'P1', at: 1, kind: 'plan', form: 'scene.json', status: 'review', seconds: 6, people: [{ name: 'Maya', colour: 'blue' }], shot: '010' });
    await w.call('plan', { action: 'propose', title: 'Clip', steps: [{ n: 1, tool: 'render_blockout', args: { name: 'P1' } }] });
    await w.call('plan', { action: 'run' });
    await w.until(async () => !!(await w.plan()).steps[0].clip);
    const { key, clip } = (await w.plan()).steps[0];
    expect(clip.name).toBe('P1');
    await w.call('set_plan', { step: 1, error: 'The blockout has no camera yet.' });
    await w.until(async () => (await w.phase()) === 'failed');
    await w.call('plan', { action: 'run' });
    await w.until(async () => !!(await w.plan()).steps[0].clip && !(await w.plan()).steps[0].clipError);
    const [one, two] = [await w.call('save_blockout_video', { name: 'P1', url: 'clip.mp4', seconds: 6, step: key }), await w.call('save_blockout_video', { name: 'P1', url: 'clip2.mp4', seconds: 6, step: key })];
    expect(two.name).toBe(one.name);
    await w.until(async () => (await w.phase()) === 'done');
    expect((await w.plan()).steps[0].results).toEqual([one.name]);
  });

  test('a closed plan is gone, and what it made stays', async () => {
    const w = await open([{ n: 1, tool: 'generate_image', args: { brief: 'a jar' } }]);
    await w.call('plan', { action: 'run' });
    await w.until(async () => (await w.phase()) === 'done');
    await w.call('set_plan', { close: true });
    expect(await w.plan()).toBe(null);
    expect((await w.call('results')).results).toHaveLength(1);
    await expect(w.call('plan', { action: 'run' })).rejects.toThrow('The film has no plan.');
  });
});
test('a plan stands where its steps do', () => {
  const plan = { going: true, steps: planOf(PICTURES).steps };
  expect(phaseOf(plan, planEffects(plan))).toBe('running');
  expect(phaseOf({ ...plan, going: false }, planEffects(plan))).toBe('new');
});
