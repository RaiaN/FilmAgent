/**
 * @jest-environment node
 */
// THE FILM TOOLS DO THEIR WAITING TOGETHER: references are added to the Asset Library side by side and
// saved once, changes to one film that arrive together go out as one save, a film left as it was is
// not saved, a call reads its film once, and a previz draws while its prompt is written.
const { createFilmTools } = require('../utils/film/tools');
const { applyDeployModels, MODEL_ENV_VARS } = require('../utils/film/suiteConfig');
const { addVersion, allVersions, emptyStudio } = require('../utils/film/studio/model');
const { nameVersions } = require('../utils/film/studio/sync');
const { keysToCheck } = require('../pages/api/film/cloud');

applyDeployModels(Object.fromEntries(Object.keys(MODEL_ENV_VARS).map((k) => [k, `test-${k}`])));

const PROJECT = 'film-speed';
const tick = () => new Promise((r) => setTimeout(r, 5));
const gate = () => { let open; const wait = new Promise((r) => { open = r; }); return { wait, open }; };
const plate = (i) => ({ id: `v-${i}`, at: i, by: 'you', tags: [], kind: 'plate', status: 'review', url: `p${i}.png` });

// The cloud store and the routes, in memory and slow enough that callers overlap.
const server = ({ pictures = 0, conflicts = 0, preserve, frames, reason } = {}) => {
  let s = emptyStudio();
  for (let i = 1; i <= pictures; i += 1) s = addVersion(s, { at: 'unplaced' }, plate(i));
  const cloud = { project: { id: PROJECT, name: 'Test', studio: nameVersions(s) }, revision: 0 };
  let clash = conflicts;
  const seen = { loads: 0, saves: [], posts: [], preserving: 0, mostPreserving: 0, startVideo: [] };
  const api = {
    get: async (route) => {
      await tick();
      if (route.startsWith('/api/film/cloud')) { seen.loads += 1; return JSON.parse(JSON.stringify(cloud)); }
      return { items: [] };
    },
    post: async (route, body) => {
      seen.posts.push(route === '/api/film/scene-frames' ? `${route}:${body.plan ? 'plan' : 'blockout'}` : route);
      await tick();
      if (route === '/api/film/cloud') {
        if (clash > 0) { clash -= 1; cloud.revision += 1; return { conflict: true }; }
        if (body.baseRevision !== cloud.revision) return { conflict: true };
        cloud.project = JSON.parse(JSON.stringify(body.project));
        cloud.revision += 1;
        seen.saves.push(cloud.project.studio);
        return { ok: true };
      }
      if (route === '/api/film/preserve') {
        seen.preserving += 1;
        seen.mostPreserving = Math.max(seen.mostPreserving, seen.preserving);
        await tick();
        seen.preserving -= 1;
        return preserve ? preserve(body) : { assetId: `asset-${body.name}` };
      }
      if (route === '/api/film/scene-frames') return frames ? frames(body) : body.plan ? { url: 'plan.png', width: 1600, height: 1000 } : { url: 'blockout.mp4' };
      if (route.startsWith('/api/film/library')) return { items: [] };
      throw new Error(`unexpected ${route}`);
    },
  };
  const client = {
    reason: jest.fn(reason || (async () => ({ content: '{}' }))),
    startVideo: jest.fn(async (req) => { seen.startVideo.push(req); return { taskId: 'task-1' }; }),
  };
  const tools = createFilmTools({ api, client, probe: async () => ({ type: 'image' }), skills: async () => [], sleep: async () => {} });
  const version = (name) => allVersions(cloud.project.studio).find((x) => x.v.name === name).v;
  return { tools, seen, client, version, film: () => cloud.project.studio };
};
const assetIdsIn = (studio) => allVersions(studio).filter((x) => x.v.assetId).length;

describe('references are added to the Asset Library together and saved once', () => {
  const VIDEO = { project: PROJECT, prompt: '@R1 meets @R2.', refs: ['R1', 'R2'], seconds: 8, quality: 'draft' };
  test('two references overlap, and one save writes both ids', async () => {
    const s = server({ pictures: 2 });
    const out = await s.tools.call('generate_video', VIDEO);
    expect(out).toMatchObject({ name: 'T1', status: 'running' });
    expect(s.seen.mostPreserving).toBe(2);
    expect(s.seen.saves.map(assetIdsIn)).toEqual([0, 2, 2]);
    expect([s.version('R1').assetId, s.version('R2').assetId]).toEqual(['asset-R1', 'asset-R2']);
    expect(s.seen.startVideo).toHaveLength(1);
  });
  test('one that cannot be added stops the render with its name, and the other keeps its id', async () => {
    const s = server({ pictures: 2, preserve: ({ name }) => (name === 'R1' ? { assetId: null, assetError: 'too small' } : { assetId: `asset-${name}` }) });
    const out = await s.tools.call('generate_video', VIDEO);
    expect(out).toMatchObject({ name: 'T1', status: 'failed', error: 'Could not add R1 to the Asset Library: too small. Nothing was rendered.' });
    expect(s.version('R2').assetId).toBe('asset-R2');
    expect(s.version('R1').assetId).toBeUndefined();
    expect(s.seen.startVideo).toHaveLength(0);
  });
});

describe('changes to one film go out as one save', () => {
  test('a change that leaves the film as it was is not saved', async () => {
    const s = server({ pictures: 1 });
    expect(await s.tools.call('archive', { project: PROJECT, ids: ['v-none'], archived: true })).toEqual({ archived: 1 });
    expect(s.seen.saves).toHaveLength(0);
    await s.tools.call('label', { project: PROJECT, names: ['R1'], label: 'kept' });
    expect(s.seen.saves).toHaveLength(1);
  });
  test('changes asked together: one read, one save, each caller its own answer', async () => {
    const s = server();
    const titles = ['one', 'two', 'three', 'four', 'five', 'six'];
    const out = await Promise.all(titles.map((title) => s.tools.call('add_shot', { project: PROJECT, title })));
    expect(out.map((o) => o.title)).toEqual(titles);
    expect(out.map((o) => o.shot)).toEqual(['010', '020', '030', '040', '050', '060']);
    expect(s.seen.saves).toHaveLength(1);
    // each call's own read for its settings, and the one read the save is based on
    expect(s.seen.loads).toBe(titles.length + 1);
    expect(s.film().scenes.map((sc) => sc.title)).toEqual(titles);
  });
  test('a change that fails answers only its own caller', async () => {
    const s = server();
    const out = await Promise.allSettled([
      s.tools.call('add_shot', { project: PROJECT, title: 'one' }),
      s.tools.call('pick', { project: PROJECT, name: 'T9' }),
      s.tools.call('add_shot', { project: PROJECT, title: 'two' }),
    ]);
    expect(out.map((o) => o.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect(out[1].reason.message).toMatch(/No result T9/);
    expect(s.seen.saves).toHaveLength(1);
    expect(s.film().scenes.map((sc) => sc.title)).toEqual(['one', 'two']);
  });
  test('a save someone else got in ahead of is made again on the newer copy', async () => {
    const s = server({ conflicts: 1 });
    const out = await Promise.all(['one', 'two'].map((title) => s.tools.call('add_shot', { project: PROJECT, title })));
    expect(out.map((o) => o.shot)).toEqual(['010', '020']);
    expect(s.seen.posts.filter((r) => r === '/api/film/cloud')).toHaveLength(2);
    expect(s.seen.saves).toHaveLength(1);
    expect(s.film().scenes.map((sc) => sc.title)).toEqual(['one', 'two']);
  });
  test('a film that keeps changing fails every change waiting on it', async () => {
    const s = server({ conflicts: 99 });
    await expect(s.tools.call('add_shot', { project: PROJECT, title: 'one' })).rejects.toThrow(`Film ${PROJECT} kept changing while saving it.`);
  });
});

describe('a call reads its film once', () => {
  test('a tool that only reads loads the film one time', async () => {
    const s = server({ pictures: 1 });
    expect(await s.tools.call('read_result', { project: PROJECT, name: 'R1' })).toMatchObject({ name: 'R1' });
    expect(s.seen.loads).toBe(1);
  });
  test('a call that changes the film reads it once more, for its save', async () => {
    const s = server({ pictures: 1 });
    const out = await s.tools.call('label', { project: PROJECT, names: ['R1'], label: 'kept' });
    expect(out.results[0].label).toBe('kept');
    // the call's own read, then the read the save is based on
    expect(s.seen.loads).toBe(2);
  });
  test('two calls at once each read their own film', async () => {
    const s = server({ pictures: 2 });
    const out = await Promise.all([s.tools.call('read_result', { project: PROJECT, name: 'R1' }), s.tools.call('read_result', { project: PROJECT, name: 'R2' })]);
    expect(out.map((o) => o.name)).toEqual(['R1', 'R2']);
    expect(s.seen.loads).toBe(2);
  });
});

describe('a previz draws while its prompt is written', () => {
  const SCENE = require('../tools/scene_test/scenes/a_one_walk.json');
  const FULL = 'Shot 1 (8 s): the red figure walks from left of frame to the blue car at right; the green tree and the white building stand behind. Silent grey blockout.';
  const say = (action) => ({ content: JSON.stringify({ action, audio: '', dropped: [], toCamera: [] }) });
  const drawn = (s) => s.seen.posts.filter((r) => r.startsWith('/api/film/scene-frames') || r === '/api/film/preserve');
  test('the blockout and the plan picture are asked for before the prompt comes back', async () => {
    const writing = gate();
    const s = server({ reason: async () => { await writing.wait; return say(FULL); } });
    const call = s.tools.call('previz_video', { project: PROJECT, scene: SCENE });
    await tick(); await tick(); await tick();
    expect(s.client.reason).toHaveBeenCalledTimes(1);
    expect(drawn(s).sort()).toEqual(['/api/film/scene-frames:blockout', '/api/film/scene-frames:plan']);
    expect(s.seen.saves).toHaveLength(0);
    writing.open();
    expect(await call).toMatchObject({ name: 'T1', status: 'running', scene: 'P1', blockout: true });
    // the plan and its take in one save, then the render's task
    expect(s.seen.saves.map((f) => allVersions(f).map((x) => x.v.name).sort())).toEqual([['P1', 'T1'], ['P1', 'T1']]);
    expect(s.version('T1')).toMatchObject({ parent: s.version('P1').id, taskId: 'task-1', blockout: 'blockout.mp4' });
    expect(s.seen.posts.filter((r) => r === '/api/film/preserve')).toHaveLength(1);
  });
  test('a saved plan\'s blockout is in the Asset Library before the prompt comes back', async () => {
    const writing = gate();
    const s = server({ reason: async () => { await writing.wait; return say(FULL); } });
    await s.tools.call('save_scene', { project: PROJECT, scene: SCENE });
    s.seen.posts.length = 0;
    const call = s.tools.call('previz_video', { project: PROJECT, plan: 'P1' });
    for (let i = 0; i < 6; i += 1) await tick(); // eslint-disable-line no-await-in-loop
    expect(drawn(s)).toEqual(['/api/film/scene-frames:blockout', '/api/film/preserve']);
    expect(s.seen.startVideo).toHaveLength(0);
    writing.open();
    expect(await call).toMatchObject({ name: 'T1', scene: 'P1' });
    expect(s.seen.posts.filter((r) => r === '/api/film/preserve')).toHaveLength(1);
    expect(s.seen.startVideo[0].content.filter((c) => c.type === 'video_url')[0].video_url.url).toBe('asset://asset-P1 blockout');
  });
  test('a dry run draws nothing and adds nothing to the Asset Library', async () => {
    const s = server({ reason: async () => say(FULL) });
    const out = await s.tools.call('previz_video', { project: PROJECT, scene: SCENE, dry_run: true });
    expect(out.prompt).toContain('Shot 1 (8 s)');
    expect(drawn(s)).toEqual([]);
    expect(s.seen.saves).toHaveLength(0);
  });
  test('a prompt that fails renders nothing and saves nothing, whatever was being drawn', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    const s = server({ reason: async () => say('Shot 1 (8 s): the red figure walks.'), frames: async () => { throw new Error('the drawing failed'); } });
    await expect(s.tools.call('previz_video', { project: PROJECT, scene: SCENE })).rejects.toThrow(/The previz prompt left out/);
    await tick();
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    expect(s.seen.startVideo).toHaveLength(0);
    expect(s.seen.saves).toHaveLength(0);
    expect(s.seen.posts).not.toContain('/api/film/preserve');
  });
  test('inputs that failed already are refused before anything is drawn for a written prompt', async () => {
    const s = server({ reason: async () => say(FULL) });
    await s.tools.call('save_scene', { project: PROJECT, scene: SCENE });
    const { prompt } = await s.tools.call('previz_video', { project: PROJECT, plan: 'P1', dry_run: true });
    s.client.startVideo.mockImplementationOnce(async () => { throw new Error('refused'); });
    expect((await s.tools.call('previz_video', { project: PROJECT, plan: 'P1', prompt })).status).toBe('failed');
    s.seen.posts.length = 0;
    await expect(s.tools.call('previz_video', { project: PROJECT, plan: 'P1', prompt })).rejects.toThrow(/T1 failed on exactly these inputs: refused/);
    expect(drawn(s)).toEqual([]);
  });
});

describe('a save checks against TOS only the keys not checked before', () => {
  const keys = new Set(['a.png', 'b.png', 'c.mp4']);
  test('with no earlier manifest, or one that does not say what it could not find, every key is checked', () => {
    expect([...keysToCheck(keys, null)]).toEqual(['a.png', 'b.png', 'c.mp4']);
    expect([...keysToCheck(keys, { media: ['a.png', 'b.png'] })]).toEqual(['a.png', 'b.png', 'c.mp4']);
  });
  test('keys the last manifest checked are skipped; new ones, ones it could not find and ones not mirrored here are checked', () => {
    expect([...keysToCheck(keys, { media: ['a.png', 'b.png'], lost: [] })]).toEqual(['c.mp4']);
    expect([...keysToCheck(keys, { media: ['a.png', 'b.png'], lost: ['b.png'] })]).toEqual(['b.png', 'c.mp4']);
    expect([...keysToCheck(keys, { media: ['a.png', 'b.png', 'c.mp4'], lost: [] }, ['a.png'])]).toEqual(['a.png']);
    expect([...keysToCheck(keys, { media: ['a.png', 'b.png', 'c.mp4'], lost: [] })]).toEqual([]);
  });
});
