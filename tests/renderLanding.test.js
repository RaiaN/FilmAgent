/**
 * @jest-environment node
 */
// A FINISHED RENDER LANDS ONCE, however many loops ask after it: one status check, one poster, one
// Library entry and one save per pass, whichever tools instance the asking loop built.
const { createFilmTools } = require('../utils/film/tools');
const { createLandOnce } = require('../utils/server/landOnce');
const { addVersion, allVersions, emptyStudio } = require('../utils/film/studio/model');
const { nameVersions } = require('../utils/film/studio/sync');

const PROJECT = 'film-landing';
const tick = () => new Promise((r) => setTimeout(r, 5));

// The cloud store and the routes, in memory and slow enough that callers overlap. Each call to
// `tools()` is a new instance over the same server, as every HTTP call to the tools route is.
const server = ({ takes, status }) => {
  let s = emptyStudio();
  takes.forEach((taskId, i) => { s = addVersion(s, { at: 'unplaced' }, { id: `v-${i + 1}`, at: i + 1, by: 'filmcode', tags: [], kind: 'take', status: 'running', taskId, label: `take ${i + 1}` }); });
  const cloud = { project: { id: PROJECT, name: 'Test', studio: nameVersions(s) }, revision: 0 };
  const seen = { status: [], frames: 0, library: [], saves: 0 };
  const api = {
    get: async (route) => {
      await tick();
      if (route.startsWith('/api/film/cloud')) return JSON.parse(JSON.stringify(cloud));
      const taskId = decodeURIComponent(/taskId=([^&]+)/.exec(route)[1]);
      seen.status.push(taskId);
      return status(taskId);
    },
    post: async (route, body) => {
      await tick();
      if (route === '/api/film/cloud') {
        if (body.baseRevision !== cloud.revision) return { conflict: true };
        seen.saves += 1;
        cloud.project = JSON.parse(JSON.stringify(body.project));
        cloud.revision += 1;
        return { ok: true };
      }
      if (route === '/api/film/frames') { seen.frames += 1; return { frames: [{ t: 0.5, url: 'poster.jpg' }] }; }
      if (route.startsWith('/api/film/library')) { seen.library.push(body.url); return { items: [] }; }
      throw new Error(`unexpected ${route}`);
    },
  };
  const tools = () => createFilmTools({ api, client: {}, probe: async () => ({}), skills: async () => [], sleep: async () => {} });
  const take = (name) => allVersions(cloud.project.studio).find((x) => x.v.name === name).v;
  return { tools, seen, take };
};
const done = (taskId) => ({ status: 'succeeded', video_url: `https://x/${taskId}.mp4`, video_cache_url: `${taskId}.mp4` });

describe('a finished render lands once', () => {
  test('two loops asking at once: one status check, one poster, one Library entry, one save', async () => {
    const s = server({ takes: ['task-1'], status: done });
    const out = await Promise.all([s.tools().call('settle_renders', { project: PROJECT }), s.tools().call('settle_renders', { project: PROJECT })]);
    expect(out).toEqual([{ running: 0 }, { running: 0 }]);
    expect(s.seen).toMatchObject({ status: ['task-1'], frames: 1, library: ['task-1.mp4'], saves: 1 });
    expect(s.take('T1')).toMatchObject({ status: 'review', cacheUrl: 'task-1.mp4', posterUrl: 'poster.jpg' });
  });
  test('a loop arriving while a pass runs waits it out and finds the take recorded', async () => {
    const s = server({ takes: ['task-1'], status: done });
    const first = s.tools().call('settle_renders', { project: PROJECT });
    await tick(); await tick(); await tick();
    const [waited] = await Promise.all([s.tools().call('wait', { project: PROJECT, names: ['T1'] }), first]);
    expect(waited.results[0]).toMatchObject({ name: 'T1', status: 'review' });
    expect(s.seen).toMatchObject({ status: ['task-1'], frames: 1, library: ['task-1.mp4'], saves: 1 });
  });
  test('takes that end together land in one pass with one save', async () => {
    const s = server({ takes: ['task-1', 'task-2', 'task-3'], status: (id) => (id === 'task-3' ? { status: 'running' } : done(id)) });
    expect(await s.tools().call('settle_renders', { project: PROJECT })).toEqual({ running: 1 });
    expect(s.seen.saves).toBe(1);
    expect(s.seen.library.sort()).toEqual(['task-1.mp4', 'task-2.mp4']);
    expect([s.take('T1').status, s.take('T2').status, s.take('T3').status]).toEqual(['review', 'review', 'running']);
  });
  test('a landing that fails is tried again by the next pass, and the takes beside it are recorded', async () => {
    let down = true;
    const s = server({ takes: ['task-1', 'task-2'], status: (id) => { if (id === 'task-1' && down) throw new Error('The store refused it'); return done(id); } });
    await expect(s.tools().call('settle_renders', { project: PROJECT })).rejects.toThrow('The store refused it');
    expect([s.take('T1').status, s.take('T2').status]).toEqual(['running', 'review']);
    down = false;
    expect(await s.tools().call('settle_renders', { project: PROJECT })).toEqual({ running: 0 });
    expect(s.take('T1').status).toBe('review');
    expect(s.seen.status.sort()).toEqual(['task-1', 'task-1', 'task-2']);
  });
  test('wait answers with the take it landed, asking its status once and saving once', async () => {
    const s = server({ takes: ['task-1'], status: done });
    const out = await s.tools().call('wait', { project: PROJECT, names: ['T1'] });
    expect(out.results).toHaveLength(1);
    expect(out.results[0]).toMatchObject({ name: 'T1', status: 'review', type: 'video' });
    expect(out.still_running).toBeUndefined();
    expect(s.seen).toMatchObject({ status: ['task-1'], saves: 1 });
  });
});

describe('one landing per key', () => {
  const slow = (value, counter) => async () => { counter.n += 1; await tick(); return value; };
  test('callers at the same time share one run, and later callers get what it landed', async () => {
    const once = createLandOnce({ max: 10, keepMs: 1000 });
    const ran = { n: 0 };
    const out = await Promise.all([once.run('a', slow('A', ran)), once.run('a', slow('A', ran)), once.run('a', slow('A', ran))]);
    expect(out).toEqual(['A', 'A', 'A']);
    expect(await once.run('a', slow('other', ran))).toBe('A');
    expect(once.peek('a')).toBe('A');
    expect(ran.n).toBe(1);
  });
  test('a run that throws is kept by nobody and runs again', async () => {
    const once = createLandOnce({ max: 10, keepMs: 1000 });
    const failing = [once.run('a', async () => { await tick(); throw new Error('download failed'); }), once.run('a', async () => 'never')];
    await expect(failing[0]).rejects.toThrow('download failed');
    await expect(failing[1]).rejects.toThrow('download failed');
    expect(once.peek('a')).toBeNull();
    expect(await once.run('a', async () => 'A')).toBe('A');
  });
  test('an answer that is not whole is given but not kept', async () => {
    const once = createLandOnce({ max: 10, keepMs: 1000, whole: (v) => !!v.stored });
    expect(await once.run('a', async () => ({ stored: null }))).toEqual({ stored: null });
    expect(once.size()).toBe(0);
    expect(await once.run('a', async () => ({ stored: 'u' }))).toEqual({ stored: 'u' });
    expect(once.size()).toBe(1);
  });
  test('it keeps no more than its size, oldest out first, and nothing past its age', async () => {
    let clock = 0;
    const once = createLandOnce({ max: 2, keepMs: 100, now: () => clock });
    await once.run('a', async () => 'A');
    await once.run('b', async () => 'B');
    await once.run('c', async () => 'C');
    expect(once.size()).toBe(2);
    expect([once.peek('a'), once.peek('b'), once.peek('c')]).toEqual([null, 'B', 'C']);
    clock = 100;
    expect(once.peek('b')).toBeNull();
    const ran = { n: 0 };
    expect(await once.run('c', slow('C2', ran))).toBe('C2');
    expect(ran.n).toBe(1);
  });
});
