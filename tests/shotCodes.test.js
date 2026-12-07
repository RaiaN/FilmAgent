/**
 * @jest-environment node
 */
// A SHOT IS A CODE on what was made for it. Takes and layouts made from scratch open the next free
// one, what is made from them stays in it, pictures have none, and the director can move anything.
// The shots of a film are the planned codes and the carried ones, in order; a shot's cut uses its
// picked take, else its newest.
const { createFilmTools } = require('../utils/film/tools');
const { applyDeployModels, MODEL_ENV_VARS } = require('../utils/film/suiteConfig');
const { emptyStudio, newScene, newShot, takeOf } = require('../utils/film/studio/model');
const { asCode, betweenCode, compareCodes, nextCode, shotsOf, stampCodes, takeOfCode } = require('../utils/film/studio/codes');
const { applyShotList } = require('../utils/film/studio/layout');
const { mergeStudio, withRemovals } = require('../utils/film/studio/sync');
const { filmStateLines } = require('../utils/film/agentRules.mjs');

jest.mock('../utils/film/skills', () => ({
  ...jest.requireActual('../utils/film/skills'),
  requireSkillLine: async () => 'spec',
}));

applyDeployModels(Object.fromEntries(Object.keys(MODEL_ENV_VARS).map((k) => [k, `test-${k}`])));

const WALK = require('../tools/scene_test/scenes/a_one_walk.json');
const PREVIZ = { content: JSON.stringify({ action: 'Shot 1 (8 s): the red figure walks from left of frame to the blue car at right; the green tree and the white building stand behind. Silent grey blockout.', audio: '', dropped: [], toCamera: [] }) };
const LOOK = { content: JSON.stringify({ action: 'Edit @video1: replace the red figure with the person in [Image 1]; the blue car, the white building and the green tree become real. Keep every path, camera move and cut.', audio: '' }) };

const setup = ({ studio = emptyStudio() } = {}) => {
  const cloud = { project: { id: 'film', title: 'Film', studio }, revision: 'r0' };
  let stamp = 0;
  const seen = { saves: 0, stitch: null };
  const api = {
    get: async (route) => {
      if (route.startsWith('/api/film/cloud')) { if (!route.endsWith('id=film')) throw new Error('No cloud save found for this project'); return JSON.parse(JSON.stringify(cloud)); }
      if (route.startsWith('/api/seedance-status')) return { status: 'succeeded', video_url: `https://x/${/taskId=([^&]+)/.exec(route)[1]}.mp4` };
      return { items: [] };
    },
    post: async (route, body) => {
      if (route === '/api/film/cloud') {
        stamp += 1;
        seen.saves += 1;
        Object.assign(cloud, { project: JSON.parse(JSON.stringify(body.project)), revision: `r${stamp}` });
        return { ok: true };
      }
      if (route.startsWith('/api/film/library')) return { items: [] };
      if (route === '/api/film/upload') return { url: 'staged', cacheUrl: `up${stamp}.${/video/.test(body.dataUrl) ? 'mp4' : 'png'}`, assetId: `asset-up${stamp}` };
      if (route === '/api/film/preserve') return { assetId: `asset-${stamp}` };
      if (route === '/api/film/imagine') return { url: 'x', cacheUrl: 'gen.png' };
      if (route === '/api/film/stitch') { seen.stitch = body; return { cacheUrl: 'cut.mp4' }; }
      if (route === '/api/film/frames') return { frames: body.timestamps.map((t) => ({ t, url: `frame-${t}.png` })) };
      if (route === '/api/film/scene-frames' && body?.plan) return { url: 'plan.png', width: 1600, height: 1000 };
      if (route === '/api/film/scene-frames' && body?.blockout) return { url: 'blockout.mp4', seconds: 8 };
      throw new Error(`unexpected ${route}`);
    },
  };
  let task = 0;
  const client = {
    reason: jest.fn(async () => PREVIZ),
    generateImage: jest.fn(async () => ({ url: 'x', cacheUrl: 'edited.png' })),
    startVideo: jest.fn(async () => { task += 1; return { taskId: `task-${task}` }; }),
  };
  const tools = createFilmTools({ api, client, probe: async (url) => (/\.mp4|\.mov/.test(url) ? { type: 'video', seconds: 8 } : { type: 'image', width: 8, height: 8 }), skills: async () => [], sleep: async () => {} });
  const call = (name, args = {}) => tools.call(name, { project: 'film', ...args });
  const video = (args = {}) => call('generate_video', { prompt: 'Something happens', seconds: 6, quality: 'draft', ...args });
  const rows = async () => Object.fromEntries((await call('results')).results.map((r) => [r.name, r.shot]));
  return { call, video, rows, client, seen, film: () => cloud.project.studio, cloud };
};
const take = (id, name, at, extra = {}) => ({ id, name, kind: 'take', status: 'review', url: `https://x/${name}.mp4`, seconds: 8, at, ...extra });
const picture = (id, name, at, extra = {}) => ({ id, name, kind: 'plate', status: 'kept', url: `${name}.png`, assetId: `asset-${name}`, at, ...extra });
const record = (title, extra = {}) => ({ ...newScene(title), shots: [{ ...newShot({ title }), ...extra }] });
const SHEET = { seconds: 8, landmarks: 'a door at one end', views: [{ name: 'Wide', from: 'the far wall' }], start: 'at the door', beats: [{ view: 'Wide', action: 'the door opens', looksAt: 'the door' }], against: '', sound: '', end: 'the door open' };
const heading = (place, n) => ({ n, slug: `INT. ${place.toUpperCase()} - DAY`, place, time: 'Day', text: 'Words of the script.', people: [], sheet: SHEET });
const listOf = (...places) => ({ people: [], places, scriptHash: '0', scenes: places.map((p, i) => heading(p, i + 1)) });

describe('the code helpers', () => {
  test('a code is stored trimmed, a plain number padded to three digits', () => {
    expect([' 20 ', 5, '020', '1000', 'A12', ''].map(asCode)).toEqual(['020', '005', '020', '1000', 'A12', '']);
  });
  test('codes sort naturally: numbers by value, names after', () => {
    expect(['A12', '100', '025', '020', '1000', 'A2'].sort(compareCodes)).toEqual(['020', '025', '100', '1000', 'A2', 'A12']);
  });
  test('the next free code is past the highest number, on the next ten', () => {
    expect(nextCode([])).toBe('010');
    expect(nextCode(['010', '020'])).toBe('030');
    expect(nextCode(['010', '025', 'A12'])).toBe('030');
    expect(nextCode(['A12'])).toBe('010');
    expect(nextCode(['990'])).toBe('1000');
  });
  test('an in-between code is the whole number halfway to the next one, when it is free', () => {
    expect(betweenCode(['010', '020', '030'], '020')).toBe('025');
    expect(betweenCode(['020', '025', '030'], '020')).toBe('022');
    expect(betweenCode(['020', '021'], '020')).toBe('030');
    expect(betweenCode(['010', '020'], '020')).toBe('030');
    expect(betweenCode(['010', '020'], '')).toBe('005');
    expect(betweenCode(['010', 'A12'], '010')).toBe('020');
    expect(betweenCode(['010', 'A12'], 'A12')).toBe('020');
  });
});

describe('who gets a code', () => {
  test('a take and a layout made from scratch open the next free shot, each its own even when asked together', async () => {
    const s = setup();
    expect((await s.video()).shot).toBe('010');
    expect(await s.call('save_scene', { scene: WALK })).toEqual({ name: 'P1', shot: '020' });
    expect(await s.call('save_scene', { scene: WALK })).toEqual({ name: 'P2', shot: '030' });
    expect(await s.call('previz_video', { plan: 'P2' })).toMatchObject({ name: 'T2', scene: 'P2', shot: '030' });
    const pair = await Promise.all([s.video({ prompt: 'One' }), s.video({ prompt: 'Two' })]);
    expect(pair.map((o) => o.shot).sort()).toEqual(['040', '050']);
    expect(await s.rows()).toMatchObject({ T1: '010', P1: '020', P2: '030', T2: '030' });
  });

  test('what is made from a coded thing stays in its shot: previz, look pass, edit, final, rework, frame', async () => {
    const plated = { ...WALK, elements: WALK.elements.map((e) => (e.id === 'mara' ? { ...e, plate: 'R1' } : e)) };
    const s = setup({ studio: { ...emptyStudio(), names: { R: 1 }, unplaced: { versions: [picture('v-r1', 'R1', 1)], picked: null } } });
    await s.video({ prompt: 'An earlier shot' });
    await s.call('save_scene', { scene: plated });
    expect(await s.call('previz_video', { plan: 'P1' })).toMatchObject({ name: 'T2', shot: '020' });
    await s.call('wait', { names: ['T2'] });
    s.client.reason.mockImplementation(async () => LOOK);
    expect(await s.call('look_pass', { source: 'T2' })).toMatchObject({ name: 'T3', shot: '020' });
    await s.call('wait', { names: ['T3'] });
    expect(await s.call('edit_video', { source: 'T3', prompt: 'Edit @T3: make it dusk' })).toMatchObject({ name: 'T4', shot: '020' });
    expect(await s.call('finish', { name: 'T2' })).toMatchObject({ name: 'T5', shot: '020' });
    expect(await s.video({ prompt: 'Again', parent: 'T2' })).toMatchObject({ name: 'T6', shot: '020' });
    expect(await s.call('save_scene', { scene: plated, from: 'P1' })).toEqual({ name: 'P2', shot: '020' });
    expect(await s.call('grab_frame', { name: 'T2', last: true })).toMatchObject({ name: 'R2', shot: '020' });
    expect(await s.call('edit_image', { source: 'R2', instruction: 'brighter' })).toMatchObject({ name: 'R3', shot: '020' });
    expect(await s.rows()).toEqual({ R1: '', T1: '010', P1: '020', T2: '020', T3: '020', T4: '020', T5: '020', T6: '020', P2: '020', R2: '020', R3: '020' });
  });

  test('pictures, and what the director brings in, are in no shot', async () => {
    const s = setup();
    expect((await s.call('generate_image', { prompt: 'A plate' })).shot).toBeUndefined();
    expect((await s.call('add_media', { data_url: 'data:image/png;base64,AA', label: 'a picture' })).shot).toBeUndefined();
    expect((await s.call('add_media', { data_url: 'data:video/mp4;base64,AA', label: 'a clip' })).shot).toBeUndefined();
    expect((await s.call('edit_image', { source: 'R1', instruction: 'brighter' })).shot).toBeUndefined();
    expect((await s.call('generate_image', { prompt: 'From @R1', refs: ['R1'] })).shot).toBeUndefined();
    const out = await s.call('results');
    expect(out.results.map((r) => r.shot)).toEqual(['', '', '', '', '']);
    expect(out.shots).toEqual([]);
    // an edit of footage that never had a shot is a new take: it opens one
    await s.call('wait', { names: ['T1'] });
    expect((await s.call('edit_video', { source: 'T1', prompt: 'Edit @T1: make it dusk' })).shot).toBe('010');
  });

  test('a shot the call names is the shot: on takes and layouts, and a planned one keeps its takes on its record', async () => {
    const s = setup();
    const added = await s.call('add_shot', { title: 'First' });
    expect((await s.video({ shot: added.shot })).place).toMatch(/First/);
    expect((await s.video({ prompt: 'Elsewhere', shot: 'A12' })).shot).toBe('A12');
    expect(await s.call('save_scene', { scene: WALK, shot: 40 })).toEqual({ name: 'P1', shot: '040' });
    expect(await s.call('previz_video', { plan: 'P1', shot: '050' })).toMatchObject({ name: 'T3', shot: '050' });
    expect(await s.call('save_scene', { scene: WALK, shot: '060' })).toEqual({ name: 'P2', shot: '060' });
    expect(await s.call('previz_video', { plan: 'P2' })).toMatchObject({ name: 'T4', scene: 'P2', shot: '060' });
    expect(await s.rows()).toEqual({ T1: '010', T2: 'A12', P1: '040', T3: '050', P2: '060', T4: '060' });
    expect(s.film().scenes[0].shots[0].takes.versions.map((v) => v.name)).toEqual(['T1']);
    expect((await s.video({ prompt: 'From scratch' })).shot).toBe('070');
  });
});

describe('the director moves things between shots', () => {
  test('label sets a shot on several names, and an empty one takes them out', async () => {
    const s = setup();
    await s.video({ prompt: 'One' });
    await s.video({ prompt: 'Two' });
    await s.call('generate_image', { prompt: 'A plate' });
    const set = await s.call('label', { names: ['T1', 'T2', 'R1'], shot: '25' });
    expect(set.results.map((r) => r.shot)).toEqual(['025', '025', '025']);
    expect((await s.call('results')).shots).toEqual([{ code: '025', title: '', planned: false, sheet: false, text: '' }]);
    const cleared = await s.call('label', { names: ['T2', 'R1'], shot: '' });
    expect(cleared.results.map((r) => r.shot)).toEqual([undefined, undefined]);
    expect(await s.rows()).toEqual({ T1: '025', T2: '', R1: '' });
    // tags and labels work as before, and leave the shot alone
    expect(await s.call('label', { names: ['T1'], label: 'the wide', add_tags: ['keep'] })).toMatchObject({ results: [{ shot: '025', label: 'the wide', tags: ['keep'] }] });
    // what was taken out of its shot stays out, and what is made from it too
    await s.call('wait', { names: ['T2'] });
    expect((await s.call('finish', { name: 'T2' })).shot).toBeUndefined();
    await expect(s.call('label', { names: ['T1'], shot: 'two words' })).rejects.toThrow(/A shot is a short number or name/);
  });
});

describe('the shot list gives each shot its code', () => {
  test('a breakdown numbers its shots in order, and a shot added by hand takes the next, a named, or an in-between one', async () => {
    const s = setup({ studio: applyShotList(emptyStudio(), listOf('First place', 'Second place')) });
    expect(s.film().scenes.map((sc) => sc.shots[0].code)).toEqual(['010', '020']);
    expect(await s.call('add_shot', { title: 'Last' })).toEqual({ shot: '030', title: 'Last', seconds: 8 });
    expect((await s.call('add_shot', { title: 'Between', after: '10' })).shot).toBe('015');
    expect((await s.call('add_shot', { title: 'Named', shot: 'A12' })).shot).toBe('A12');
    await expect(s.call('add_shot', { title: 'Again', shot: '020' })).rejects.toThrow(/already has shot 020/);
    expect(s.film().scenes.map((sc) => [sc.shots[0].code, sc.title])).toEqual([['010', 'First place · Day'], ['015', 'Between'], ['020', 'Second place · Day'], ['030', 'Last'], ['A12', 'Named']]);
    expect((await s.call('add_shot', { title: 'After the last', after: '030' })).shot).toBe('040');
  });

  test('breaking down again keeps a matched shot with its code and takes, numbers a new heading in between, and deletes nothing made', () => {
    const first = applyShotList(emptyStudio(), listOf('First place', 'Gone place', 'Last place'));
    const [a, b, c] = first.scenes;
    const withTakes = {
      ...first,
      scenes: [
        { ...a, shots: [{ ...a.shots[0], takes: { versions: [take('v1', 'T1', 1, { status: 'picked' })], picked: 'v1' } }] },
        { ...b, shots: [{ ...b.shots[0], takes: { versions: [take('v2', 'T2', 2), take('v3', 'T3', 3, { status: 'picked' })], picked: 'v3' } }] },
        c,
      ],
    };
    const again = applyShotList(withTakes, listOf('First place', 'New place', 'Last place'));
    expect(again.scenes.map((sc) => [sc.title, sc.shots[0].code])).toEqual([['First place · Day', '010'], ['New place · Day', '015'], ['Last place · Day', '030']]);
    expect(again.scenes[0].id).toBe(a.id);
    expect(again.scenes[0].shots[0]).toMatchObject({ id: a.shots[0].id, takes: { picked: 'v1' } });
    expect(again.scenes[0].shots[0].sheet.beats).toHaveLength(1);
    expect(again.scenes[2].shots[0].id).toBe(c.shots[0].id);
    // the vanished heading's takes stay in the film, carrying its code, the picked one still picked
    expect(again.unplaced.versions.map((v) => [v.name, v.shot, v.status])).toEqual([['T2', '020', 'review'], ['T3', '020', 'picked']]);
    expect(shotsOf(again).map((x) => [x.code, x.planned])).toEqual([['010', true], ['015', true], ['020', false], ['030', true]]);
    expect(takeOfCode(again, '020')).toMatchObject({ v: { name: 'T3' }, picked: true });
    // the scene that left is gone for every copy of the film; its takes are not
    const marked = withRemovals(withTakes, again);
    expect(Object.keys(marked.removed)).toEqual(expect.arrayContaining([b.id, b.shots[0].id]));
    expect(Object.keys(marked.removed)).not.toEqual(expect.arrayContaining(['v2']));
    const merged = mergeStudio(marked, withTakes);
    expect(merged.scenes.map((sc) => sc.id)).toEqual(expect.not.arrayContaining([b.id]));
    expect(merged.unplaced.versions.map((v) => [v.name, v.status])).toEqual([['T2', 'review'], ['T3', 'picked']]);
  });

  test('two scenes of one heading keep their own records, in order', () => {
    const first = applyShotList(emptyStudio(), listOf('Same place', 'Same place'));
    const again = applyShotList(first, listOf('Same place', 'Same place', 'Same place'));
    expect(again.scenes.slice(0, 2).map((sc) => sc.id)).toEqual(first.scenes.map((sc) => sc.id));
    expect(again.scenes.map((sc) => sc.shots[0].code)).toEqual(['010', '020', '030']);
  });

  test('the shot_list tool re-breaks a film without losing a take', async () => {
    const s = setup();
    s.client.reason.mockImplementation(async ({ prompt }) => (/THE SCENE TO READ/.test(prompt) ? { content: JSON.stringify({ objective: 'JO gets out', obstacle: '', outcome: 'he is out', landmarks: 'door at one end', start: 'JO at the door', turns: [{ does: 'JO opens the door', staging: 'at the door' }], end: 'door open' }) } : /THE SCENE TO COVER/.test(prompt) ? { content: JSON.stringify({ ...SHEET, targets: ['the door'], beats: [{ turn: 1, view: 'Wide', seconds: 8, size: 'Wide', move: 'Static', who: ['JO'], action: 'JO opens the door', looksAt: 'the door' }] }) } : { content: JSON.stringify({ people: [{ name: 'JO', aka: [] }] }) }));
    const script = (second) => `INT. FLAT - DAY\nJO opens the door.\n\nEXT. ${second} - DAY\nJO opens the door.`;
    const first = await s.call('shot_list', { script: script('YARD') });
    expect(first.scenes.map((sc) => sc.shots.map((sh) => sh.shot))).toEqual([['010'], ['020']]);
    const kept = s.film().scenes[0];
    expect((await s.video({ shot: '020' })).place).toMatch(/YARD/);
    await expect(s.call('shot_list', { script: script('ROOF') })).rejects.toThrow(/nothing made is deleted/);
    const out = await s.call('shot_list', { script: script('ROOF'), replace: true });
    expect(out.scenes.map((sc) => sc.shots.map((sh) => sh.shot))).toEqual([['010'], ['030']]);
    expect(s.film().scenes[0]).toMatchObject({ id: kept.id, shots: [{ id: kept.shots[0].id, code: '010' }] });
    expect(await s.rows()).toEqual({ T1: '020' });
    expect((await s.call('results')).shots.map((x) => [x.code, x.title, x.planned, x.sheet])).toEqual([['010', 'FLAT · DAY', true, true], ['020', '', false, false], ['030', 'ROOF · DAY', true, true]]);
  });
});

describe('a film from before shots had codes', () => {
  const old = () => {
    const one = record('One');
    const two = record('Two');
    one.shots[0].takes = { versions: [take('v1', 'T1', 1, { status: 'picked' })], picked: 'v1' };
    const plan = { id: 'v-p1', name: 'P1', kind: 'plan', status: 'review', url: 'plan.png', scene: WALK, shotId: two.shots[0].id, at: 2 };
    const later = { id: 'v-p2', name: 'P2', kind: 'plan', status: 'review', url: 'plan.png', scene: WALK, parent: 'v-p1', at: 3 };
    const previz = take('v2', 'T2', 4, { parent: 'v-p2' });
    const frame = picture('v-r1', 'R1', 5, { parent: 'v2' });
    const loose = take('v3', 'T3', 6);
    const gone = { id: 'v-p3', name: 'P3', kind: 'plan', status: 'review', url: 'plan.png', scene: WALK, shotId: 'sh-gone', at: 7 };
    return { ...emptyStudio(), scenes: [one, two], unplaced: { versions: [plan, later, previz, frame, loose, gone], picked: null } };
  };
  test('reads with derived codes, the same every time, and nothing is saved by reading', async () => {
    const s = setup({ studio: old() });
    const expected = { T1: '010', P1: '020', P2: '020', T2: '020', R1: '020', T3: '', P3: '' };
    expect(await s.rows()).toEqual(expected);
    expect(await s.rows()).toEqual(expected);
    const list = await s.call('list_project');
    expect(list.shots.map((x) => [x.shot, x.title, x.take, x.picked])).toEqual([['010', 'One', 'T1', true], ['020', 'Two', 'T2', false]]);
    expect(list.results.find((r) => r.name === 'P1').shot).toBe('020');
    expect(s.seen.saves).toBe(0);
    expect(s.film().scenes[0].shots[0].code).toBeUndefined();
    const before = old();
    expect(stampCodes(stampCodes(before))).toEqual(stampCodes(before));
  });
  test('the first write stamps them, and Studio still reads its records as before', async () => {
    const s = setup({ studio: old() });
    await s.call('label', { names: ['T3'], add_tags: ['seen'] });
    const film = s.film();
    expect(film.scenes.map((sc) => sc.shots[0].code)).toEqual(['010', '020']);
    expect(Object.fromEntries(film.unplaced.versions.map((v) => [v.name, v.shot]))).toEqual({ P1: '020', P2: '020', T2: '020', R1: '020', T3: undefined, P3: undefined });
    expect(film.scenes[0].shots[0].takes.versions[0]).toMatchObject({ name: 'T1', shot: '010', status: 'picked' });
    expect(takeOf(film.scenes[0].shots[0]).name).toBe('T1');
    // a take made from scratch in this film opens the shot after its planned ones
    expect((await s.video()).shot).toBe('030');
  });
  test('a shot Studio adds by hand gets a code at its place', () => {
    const film = stampCodes({ ...emptyStudio(), scenes: [record('One'), record('Two')] });
    const [one, two] = film.scenes;
    const more = stampCodes({ ...film, scenes: [record('Zero'), one, record('Middle'), two, record('End')] });
    expect(more.scenes.map((sc) => sc.shots[0].code)).toEqual(['005', '010', '015', '020', '030']);
  });
});

describe('the shots list', () => {
  test('is the planned codes and the carried ones, in natural order, with the planned title and sheet', async () => {
    const planned = applyShotList(emptyStudio(), listOf('Flat'));
    const s = setup({ studio: { ...planned, unplaced: { versions: [take('v1', 'T1', 1, { shot: 'A12' }), take('v2', 'T2', 2, { shot: '025' }), picture('v3', 'R1', 3, { shot: '100' }), take('v4', 'T3', 4, { shot: '025' }), take('v5', 'T4', 5, { shot: '200', archived: true }), picture('v6', 'R2', 6)], picked: null } } });
    await s.call('add_shot', { title: 'By hand', shot: '5' });
    const out = await s.call('results');
    expect(out.shots).toEqual([
      { code: '005', title: 'By hand', planned: true, sheet: false, text: '' },
      { code: '010', title: 'Flat · Day', planned: true, sheet: true, text: 'Words of the script.' },
      { code: '025', title: '', planned: false, sheet: false, text: '' },
      { code: '100', title: '', planned: false, sheet: false, text: '' },
      { code: 'A12', title: '', planned: false, sheet: false, text: '' },
    ]);
    expect(out.results.every((r) => typeof r.shot === 'string' && !('shot_id' in r))).toBe(true);
    expect(out.archived.map((r) => r.shot)).toEqual(['200']);
    // an archived take still holds its number: the next free shot is past it
    expect((await s.video()).shot).toBe('210');
    expect((await s.call('results', { project: 'no-such-film' })).shots).toEqual([]);
  });
});

describe('the take a shot uses', () => {
  test('pick makes a take the picked one of its shot and un-picks the others, wherever they sit', async () => {
    const one = record('One', { code: '010' });
    one.shots[0].takes = { versions: [take('v1', 'T1', 1, { status: 'picked' })], picked: 'v1', pickedAt: 1 };
    const s = setup({ studio: { ...emptyStudio(), scenes: [one], unplaced: { versions: [take('v2', 'T2', 2, { shot: '010' }), take('v3', 'T3', 3, { shot: '020' }), take('v4', 'T4', 4, { shot: '020' }), take('v5', 'T5', 5)], picked: null } } });
    const used = async () => Object.fromEntries((await s.call('list_project')).shots.map((x) => [x.shot, `${x.take} ${x.picked ? 'picked' : 'newest'}`]));
    expect(await used()).toEqual({ '010': 'T1 picked', '020': 'T4 newest' });
    // a take outside the record, picked for the record's shot
    expect(await s.call('pick', { name: 'T2' })).toMatchObject({ name: 'T2', status: 'picked', shot: '010' });
    expect(s.film().scenes[0].shots[0].takes).toMatchObject({ picked: null, versions: [{ name: 'T1', status: 'kept' }] });
    expect(await used()).toEqual({ '010': 'T2 picked', '020': 'T4 newest' });
    // back to the take on the record: Studio's own pick, and the other one is no longer picked
    await s.call('pick', { name: 'T1' });
    expect(s.film().scenes[0].shots[0].takes).toMatchObject({ picked: 'v1', versions: [{ name: 'T1', status: 'picked' }] });
    expect(s.film().unplaced.versions.find((v) => v.name === 'T2').status).toBe('kept');
    // within a shot nobody planned
    await s.call('pick', { name: 'T3' });
    expect(await used()).toEqual({ '010': 'T1 picked', '020': 'T3 picked' });
    await s.call('pick', { name: 'T4' });
    expect(s.film().unplaced.versions.filter((v) => v.status === 'picked').map((v) => v.name)).toEqual(['T4']);
    // rejecting the picked take falls back to the newest that stands
    await s.call('reject', { name: 'T4' });
    expect(await used()).toEqual({ '010': 'T1 picked', '020': 'T3 newest' });
    await expect(s.call('pick', { name: 'T5' })).rejects.toThrow(/T5 is in no shot yet/);
  });

  test('a pick in the unplaced pool survives a merge with a tab that has not seen it, and the later shot stands', () => {
    const base = { ...emptyStudio(), unplaced: { versions: [take('v1', 'T1', 1, { shot: '010' }), take('v2', 'T2', 2, { shot: '010', status: 'picked', pickAt: 5 })], picked: null } };
    const server = { ...base, unplaced: { ...base.unplaced, versions: [{ ...base.unplaced.versions[0], status: 'picked', pickAt: 9, shot: '030', shotAt: 9 }, { ...base.unplaced.versions[1], status: 'kept', pickAt: 9 }] } };
    const merged = mergeStudio(server, base);
    expect(merged.unplaced.versions.map((v) => [v.name, v.status, v.shot])).toEqual([['T1', 'picked', '030'], ['T2', 'kept', '010']]);
    // two copies equally far along: the shot set later stands, whichever side holds it
    const tab = { ...emptyStudio(), unplaced: { versions: [take('v3', 'T3', 3, { shot: '010', shotAt: 3 })], picked: null } };
    const moved = { ...emptyStudio(), unplaced: { versions: [take('v3', 'T3', 3, { shot: '040', shotAt: 7 })], picked: null } };
    expect(mergeStudio(moved, tab).unplaced.versions[0].shot).toBe('040');
    expect(mergeStudio(tab, moved).unplaced.versions[0].shot).toBe('040');
  });
});

describe('the cut', () => {
  const filmOf = () => {
    const one = record('One', { code: '010' });
    const two = record('Two', { code: '020' });
    one.shots[0].takes = { versions: [take('v1', 'T1', 1, { status: 'picked' }), take('v2', 'T2', 9)], picked: 'v1' };
    return { ...emptyStudio(), scenes: [one, two], unplaced: { versions: [take('v3', 'T3', 3, { shot: 'A12' }), take('v4', 'T4', 4, { shot: '015' }), take('v5', 'T5', 5, { shot: '015', tags: ['previz'] }), take('v6', 'T6', 6, { shot: '015', status: 'failed' }), take('v7', 'T7', 7)], picked: null } };
  };
  test('plays the shots in order, each its picked take else its newest, and says where nobody picked', async () => {
    const s = setup({ studio: filmOf() });
    await expect(s.call('assemble')).rejects.toThrow(/1 of 4 shots have no take yet: 020/);
    const out = await s.call('assemble', { without_missing: true });
    expect(out.order).toEqual([{ shot: '010', take: 'T1', picked: true }, { shot: '015', take: 'T5', picked: false }, { shot: 'A12', take: 'T3', picked: false }]);
    expect(s.seen.stitch.shots).toEqual(['https://x/T1.mp4', 'https://x/T5.mp4', 'https://x/T3.mp4']);
    expect(out.shot).toBeUndefined();
    await s.call('label', { names: ['T7'], shot: '020' });
    expect((await s.call('assemble')).order.map((x) => x.shot)).toEqual(['010', '015', '020', 'A12']);
  });
  test('with no take anywhere there is nothing to join', async () => {
    const s = setup({ studio: { ...emptyStudio(), scenes: [record('One')] } });
    await expect(s.call('assemble', { without_missing: true })).rejects.toThrow(/No shot has a take yet/);
  });
});

describe("the film's state lists its shots by code", () => {
  test('one line a shot: planned ones with title, length, sheet and newest layout, and the take each uses', async () => {
    const planned = applyShotList(emptyStudio(), listOf('Flat'));
    const s = setup({ studio: { ...planned, unplaced: { versions: [take('v1', 'T1', 1, { shot: '010' }), take('v2', 'T2', 2, { shot: '025', status: 'picked' }), { id: 'v-p1', name: 'P1', kind: 'plan', status: 'review', url: 'plan.png', scene: WALK, shot: '010', at: 3 }], picked: null } } });
    await s.call('add_shot', { title: 'By hand', seconds: 6 });
    const lines = filmStateLines(await s.call('list_project'));
    expect(lines.slice(lines.indexOf('shots: 3'), lines.indexOf('shots: 3') + 4)).toEqual([
      'shots: 3',
      '- 010 | Flat · Day | 8 s | sheet yes | layout P1 | take T1 newest',
      '- 025 | take T2 picked',
      '- 030 | By hand | 6 s | sheet no | take none',
    ]);
    expect(lines).toContain('- plan: P1 (010)');
    expect(lines.join('\n')).not.toMatch(/shot_id|scene_id/);
  });
});
