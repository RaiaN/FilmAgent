/**
 * @jest-environment node
 */
// THE FILM TOOLS work on the one film Studio shows: results get short names, wait unplaced until they
// are given a place, and go in the Library; a render's state lives in the film; what the agent can't
// be trusted to hold is checked in code.
const { FILM_TOOLS, createFilmTools, checkEditPrompt } = require('../utils/film/tools');
const { AsyncLocalStorage } = require('async_hooks');
const { applyDeployModels, MODEL_ENV_VARS, setFilmScope } = require('../utils/film/suiteConfig');

const filmPicks = new AsyncLocalStorage();
setFilmScope(() => filmPicks.getStore() || null);
const { addVersion, allVersions, emptyStudio, newScene, newShot } = require('../utils/film/studio/model');

applyDeployModels(Object.fromEntries(Object.keys(MODEL_ENV_VARS).map((k) => [k, `test-${k}`])));

const IMG = { type: 'image', width: 1024, height: 1024 };
const VID = { type: 'video', width: 1920, height: 1080, seconds: 8, has_audio: true };
const AUD = (seconds) => ({ type: 'audio', format: 'mpeg', seconds, codec: 'mp3' });
const SPEC = 'the whole spec\n'.repeat(20000);

// The cloud store, the Library and the routes, in memory.
const studio = ({ startVideo, generateImage, status, reason, conflicts = 0, library = [] } = {}) => {
  const failing = { saves: 0, refused: '' };
  const cloud = new Map();
  let clash = conflicts;
  let stamp = 0;
  const calls = [];
  const lib = [...library];
  const api = {
    get: async (route) => {
      calls.push(['GET', route]);
      if (route.startsWith('/api/film/cloud')) {
        const id = decodeURIComponent(/id=([^&]+)/.exec(route)[1]);
        const m = cloud.get(id);
        if (!m) throw new Error('No cloud save found for this project');
        return JSON.parse(JSON.stringify({ project: m.project, revision: m.revision }));
      }
      if (route.startsWith('/api/film/library')) return { items: lib };
      return status ? status(route) : { status: 'running' };
    },
    post: async (route, body) => {
      calls.push(['POST', route, body]);
      if (route === '/api/film/cloud') {
        if (failing.saves > 0) { failing.saves -= 1; throw new Error('timeout of 120000ms exceeded'); }
        if (failing.refused) return { error: failing.refused };
        if (clash > 0) { clash -= 1; return { conflict: true }; }
        stamp += 1;
        cloud.set(body.project.id, { project: JSON.parse(JSON.stringify(body.project)), revision: `s${stamp}` });
        return { ok: true };
      }
      if (route.startsWith('/api/film/library')) { lib.unshift({ id: `L${lib.length + 1}`, ...body }); return { items: lib }; }
      if (route === '/api/film/upload' && /^data:audio/.test(body.dataUrl)) return { url: 'staged', cacheUrl: `u${calls.length}-${/;s=(\d+)/.exec(body.dataUrl)?.[1] || 8}s.${/^data:audio\/ogg/.test(body.dataUrl) ? 'ogg' : 'mp3'}`, assetId: `asset-${calls.length}` };
      if (route === '/api/film/upload') return { url: 'staged', cacheUrl: `u${calls.length}.png`, assetId: `asset-${calls.length}` };
      if (route === '/api/film/preserve') return { assetId: `asset-${calls.length}` };
      if (route === '/api/film/imagine') return { url: 'x', cacheUrl: 'gen.png' };
      if (route === '/api/film/frames') return { frames: body.timestamps.map((t) => ({ t, url: `f${t}` })) };
      throw new Error(`unexpected ${route}`);
    },
  };
  const tools = createFilmTools({
    withFilm: (picks, fn) => filmPicks.run(picks, fn),
    api,
    client: { startVideo: startVideo || (async () => ({ taskId: 'task-1' })), generateImage: generateImage || (async () => ({ url: 'x', cacheUrl: 'edited.png' })), reason: reason || (async () => ({ content: 'A woman at a door.' })) },
    probe: async (url) => (/\.ogg$/.test(url) ? { ...AUD(8), format: 'ogg' } : /\.mp3$/.test(url) ? AUD(Number(/-(\d+)s\.mp3$/.exec(url)[1])) : /\.mp4|\.mov|video/.test(url) ? VID : IMG),
    skills: async () => [{ id: 'sd25-pe', description: 'spec', text: SPEC }],
    sleep: async () => {},
  });
  return { tools, cloud, calls, lib, failing };
};
const PROJECT = 'film-one';
const withPicture = async (s) => {
  await s.tools.call('ensure_project', { project: PROJECT, name: 'Test' });
  await s.tools.call('add_media', { project: PROJECT, data_url: 'data:image/png;base64,AA', label: 'her face' });
  return PROJECT;
};
const film = (s) => s.cloud.get(PROJECT).project.studio;

describe('what the director takes from a teaser', () => {
  const url = (n) => `/api/film/media?key=${String(n).repeat(32).slice(0, 32)}.png`;
  test('the look, plates under their names, pictures and the video, in one save; nothing twice', async () => {
    const s = studio();
    await withPicture(s);
    await s.tools.call('place', { project: PROJECT, name: 'R1', element: 'Ines', kind: 'character' });
    const items = [{ kind: 'character', name: 'ines', url: url(1), description: 'a girl in a navy coat' }, { kind: 'prop', name: 'Wooden ferry', url: url(2) }, { kind: 'location', name: 'Salt flat', url: url(3) }, { kind: 'picture', name: 'B · Beat 3', url: url(4) }];
    const out = await s.tools.call('use_teaser', { project: PROJECT, style: ' low sun, fine grain ', items });
    expect(out.results.map((x) => [x.name, !!x.result])).toEqual([['ines', true], ['Wooden ferry', true], ['Salt flat', true], ['B · Beat 3', true]]);
    const f = film(s);
    expect(f.style).toBe('low sun, fine grain');
    expect(f.elements.map((e) => [e.name, e.kind, e.versions.find((v) => v.id === e.picked).url])).toEqual([['Ines', 'character', url(1)], ['Wooden ferry', 'prop', url(2)], ['Salt flat', 'location', url(3)]]);
    // the plate it had stays beside the new one
    expect(f.elements[0].versions).toHaveLength(2);
    expect(f.unplaced.versions.map((v) => v.label)).toEqual(['B · Beat 3']);
    // the medium and the look are set on their own as well; what is not given stays
    await s.tools.call('set_look', { project: PROJECT, medium: ' Stop-motion ' });
    expect(film(s)).toMatchObject({ medium: 'Stop-motion', style: 'low sun, fine grain' });
    await s.tools.call('use_teaser', { project: PROJECT, items });
    expect(film(s).elements.map((e) => e.versions.length)).toEqual([2, 1, 1]);
    expect(film(s).unplaced.versions).toHaveLength(1);
    expect(film(s).style).toBe('low sun, fine grain');
    await s.tools.call('use_teaser', { project: PROJECT, items: [{ kind: 'video', name: 'Test teaser B', url: url(5).replace('png', 'mp4'), seconds: 18.6, width: 1920, height: 1080 }] });
    const video = film(s).unplaced.versions.find((v) => v.kind === 'cut');
    expect(video).toMatchObject({ label: 'Test teaser B', seconds: 18.6, width: 1920 });
    // a teaser is no shot, and not the film's cut
    expect([video.shot, film(s).cut.versions.length]).toEqual([undefined, 0]);
    await expect(s.tools.call('use_teaser', { project: PROJECT, items: [{ kind: 'prop', name: 'Kite', url: 'https://elsewhere.com/a.png' }] })).rejects.toThrow('not in the media store');
  });
});

describe('the tools', () => {
  test('every tool is described for a harness and has its code, and an unknown name is refused', async () => {
    const s = studio();
    FILM_TOOLS.forEach((t) => { expect(t.type).toBe('function'); expect(t.description).toBeTruthy(); });
    const answers = await Promise.all(FILM_TOOLS.map((t) => s.tools.call(t.name, {}).then(() => '', (e) => e.message)));
    expect(answers.filter((m) => /^No tool/.test(m))).toEqual([]);
    await expect(s.tools.call('delete_everything')).rejects.toThrow('No tool delete_everything');
  });
  test('results are versions in the one film, with short names', async () => {
    const s = studio();
    const project = await withPicture(s);
    await s.tools.call('generate_image', { project, prompt: 'a face sheet', refs: ['R1'] });
    const { results } = await s.tools.call('list_project', { project });
    expect(results.map((r) => r.name).sort()).toEqual(['R1', 'R2']);
    expect(results[0].place).toBe('Unplaced');
    expect(film(s).unplaced.versions).toHaveLength(2);
    expect((await s.tools.call('read_result', { project, name: '@R2' })).refs).toEqual(['R1']);
    await expect(s.tools.call('read_result', { project, name: 'T9' })).rejects.toThrow('The film has:');
  });
  test('Seedream 5.5 draws 4K as a size it takes', async () => {
    const s = studio();
    const project = await withPicture(s);
    await s.tools.call('generate_image', { project, prompt: 'a face sheet', model: 'seedream55', size: '4K' });
    await s.tools.call('generate_image', { project, prompt: 'a face sheet', model: 'seedream55', size: '7680x4320' });
    await s.tools.call('generate_image', { project, prompt: 'a face sheet', model: 'seedream55', size: '2K' });
    const sent = s.calls.filter((c) => c[1] === '/api/film/imagine').map((c) => [c[2].model, c[2].size]);
    expect(sent).toEqual([['test-seedream55', '2880x2880'], ['test-seedream55', '3840x2160'], ['test-seedream55', '2K']]);
  });
  test("a tool with no model named draws on the film's pick", async () => {
    const s = studio();
    const project = await withPicture(s);
    s.cloud.get(project).project.imageModel = 'seedream55';
    await s.tools.call('generate_image', { project, prompt: 'a face sheet' });
    await s.tools.call('generate_image', { project, prompt: 'a face sheet', model: 'seedreamPro' });
    const sent = s.calls.filter((c) => c[1] === '/api/film/imagine').map((c) => c[2].model);
    expect(sent).toEqual(['test-seedream55', 'test-seedreamPro']);
  });
  test('a running render can be cancelled, and a result arriving later does not land', async () => {
    let finish;
    const s = studio({ generateImage: () => new Promise((r) => { finish = r; }) });
    const project = await withPicture(s);
    const drawing = s.tools.call('edit_image', { project, source: 'R1', instruction: 'make it night' });
    await new Promise((r) => setTimeout(r, 20));
    expect(await s.tools.call('cancel', { project, names: ['R2'] })).toEqual({ cancelled: { R2: 'stopped' } });
    finish({ url: 'x', cacheUrl: 'late.png' });
    await drawing;
    expect(await s.tools.call('read_result', { project, name: 'R2' })).toMatchObject({ status: 'failed', error: 'Cancelled.' });
    await expect(s.tools.call('cancel', { project, names: ['R2'] })).rejects.toThrow(/only running renders stop/);
  });
  test('a result the film could not save is written by the next check', async () => {
    let finish;
    const s = studio({ generateImage: () => new Promise((r) => { finish = r; }) });
    const project = await withPicture(s);
    const drawing = s.tools.call('edit_image', { project, source: 'R1', instruction: 'make it night' });
    await new Promise((r) => setTimeout(r, 20));
    s.failing.saves = 1;
    finish({ url: 'x', cacheUrl: 'night.png' });
    await expect(drawing).rejects.toThrow(/could not be saved to the film .*timeout of 120000ms exceeded/);
    expect((await s.tools.call('read_result', { project, name: 'R2' })).status).toBe('running');
    await s.tools.call('settle_renders', { project });
    expect(await s.tools.call('read_result', { project, name: 'R2' })).toMatchObject({ status: 'review' });
  });
  test('work left running by a server that restarted is marked stopped', async () => {
    const s = studio();
    const project = await withPicture(s);
    const film = s.cloud.get(project).project.studio;
    film.unplaced.versions.push({ id: 'v-old', name: 'R9', kind: 'plate', status: 'running', by: 'filmcode', at: 1 });
    await s.tools.call('settle_renders', { project });
    expect(await s.tools.call('read_result', { project, name: 'R9' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/server restarted/) });
  });
  test('an existing film is left as it was', async () => {
    const s = studio();
    await s.tools.call('ensure_project', { project: PROJECT, name: 'First' });
    await s.tools.call('add_media', { project: PROJECT, data_url: 'data:image/png;base64,AA' });
    await s.tools.call('ensure_project', { project: PROJECT, name: 'Second' });
    expect(s.cloud.get(PROJECT).project.name).toBe('First');
    expect(film(s).unplaced.versions).toHaveLength(1);
  });
  test('a skill reads whole', async () => {
    const s = studio();
    expect((await s.tools.call('read_skill', {})).skills[0].id).toBe('sd25-pe');
    expect((await s.tools.call('read_skill', { id: 'sd25-pe' })).text).toBe(SPEC);
    await expect(s.tools.call('read_skill', { id: 'nope' })).rejects.toThrow('Skills: sd25-pe');
  });
  test('changes at the same moment all land, each under its own name', async () => {
    const cloud = { project: { id: 'film-race', name: 'T', studio: emptyStudio() }, revision: 's0' };
    let stamp = 0;
    const tick = () => new Promise((r) => setTimeout(r, 2));
    const api = {
      get: async () => { await tick(); return JSON.parse(JSON.stringify(cloud)); },
      post: async (route, body) => {
        if (route === '/api/film/upload') return { cacheUrl: 'u', assetId: 'a' };
        if (route.startsWith('/api/film/library')) return {};
        const base = cloud.revision;
        await tick();
        if (body.baseRevision !== base) return { conflict: true };
        await tick();
        stamp += 1;
        Object.assign(cloud, { project: body.project, revision: `s${stamp}` });
        return { ok: true };
      },
    };
    const tools = createFilmTools({ api, client: {}, probe: async () => IMG, skills: async () => [] });
    const add = () => tools.call('add_media', { project: 'film-race', data_url: 'data:image/png;base64,AA' });
    const out = await Promise.all([add(), add(), add(), add()]);
    expect(out.map((r) => r.name).sort()).toEqual(['R1', 'R2', 'R3', 'R4']);
    expect(cloud.project.studio.unplaced.versions).toHaveLength(4);
  });
  test('another save getting in first does not lose the change', async () => {
    const s = studio({ conflicts: 2 });
    s.cloud.set(PROJECT, { project: { id: PROJECT, name: 'T', studio: emptyStudio() }, revision: 's0' });
    const out = await s.tools.call('add_media', { project: PROJECT, data_url: 'data:image/png;base64,AA' });
    expect(out.name).toBe('R1');
    expect(film(s).unplaced.versions).toHaveLength(1);
  });
  test('a save the store refuses fails the change with the store\'s reason', async () => {
    const s = studio();
    const project = await withPicture(s);
    s.failing.refused = 'Refusing to overwrite a cloud save';
    await expect(s.tools.call('label', { project, names: ['R1'], label: 'hero' })).rejects.toThrow('Refusing to overwrite a cloud save');
    s.failing.refused = '';
    expect((await s.tools.call('read_result', { project, name: 'R1' })).label).toBe('her face');
  });
  test('a session the store refuses to save fails with the store\'s reason', async () => {
    const s = studio();
    const project = await withPicture(s);
    s.failing.refused = 'Refusing to overwrite a cloud save';
    await expect(s.tools.call('save_transcript', { project, transcript: [{ type: 'you', text: 'hi' }] })).rejects.toThrow('Refusing to overwrite a cloud save');
    s.failing.refused = '';
    expect((await s.tools.call('read_transcript', { project })).transcript).toEqual([]);
  });
});

describe('a picture', () => {
  test('shows as rendering while it is made, then lands', async () => {
    const s = studio();
    const project = await withPicture(s);
    const seen = [];
    const realPost = s.tools;
    const out = await realPost.call('generate_image', { project, prompt: 'x', label: 'a sheet' });
    seen.push(out.status);
    expect(seen).toEqual(['review']);
    const saves = s.calls.filter((c) => c[0] === 'POST' && c[1] === '/api/film/cloud').map((c) => c[2].project.studio?.unplaced?.versions?.find((v) => v.label === 'a sheet')?.status).filter(Boolean);
    expect(saves[0]).toBe('running');
    expect(saves[saves.length - 1]).toBe('review');
  });
});

describe('editing a picture', () => {
  test('with marks: the marked copy goes to the model with its template, and the new version sits beside the source', async () => {
    const generateImage = jest.fn(async () => ({ url: 'x', cacheUrl: 'edited.png' }));
    const s = studio({ generateImage });
    const project = await withPicture(s);
    await s.tools.call('place', { project, name: 'R1', element: 'Morwen', kind: 'character' });
    await s.tools.call('add_media', { project, data_url: 'data:image/png;base64,BB', label: 'R1 with marks' });
    const out = await s.tools.call('edit_image', { project, source: '@Morwen', marked: 'R2', instruction: 'make the wreath red' });
    const sent = generateImage.mock.calls[0][0];
    expect(sent.prompt).toContain('The red hand-drawn marks show where to change: make the wreath red');
    expect(sent.prompt).toContain('Remove the marks');
    expect(sent.referenceImages).toHaveLength(1);
    expect(sent.referenceImages[0]).toBe(allVersions(film(s)).find((x) => x.v.name === 'R2').v.url);
    expect(out).toMatchObject({ status: 'review', parent: 'R1', place: 'Morwen' });
    expect(film(s).elements[0].versions).toHaveLength(2);
  });
  test('without marks: the source goes, with your words', async () => {
    const generateImage = jest.fn(async () => ({ url: 'x', cacheUrl: 'edited.png' }));
    const s = studio({ generateImage });
    const project = await withPicture(s);
    await s.tools.call('edit_image', { project, source: 'R1', instruction: 'make it night' });
    expect(generateImage.mock.calls[0][0].prompt).toContain('make it night');
    expect(generateImage.mock.calls[0][0].prompt).not.toContain('marks');
  });
  test('a failed edit stays on the record, with why', async () => {
    const s = studio({ generateImage: async () => { throw new Error('refused'); } });
    const project = await withPicture(s);
    expect(await s.tools.call('edit_image', { project, source: 'R1', instruction: 'x' })).toMatchObject({ status: 'failed', error: 'refused' });
    await expect(s.tools.call('edit_image', { project, source: 'R1', instruction: ' ' })).rejects.toThrow('Say what changes');
  });
});

describe('the Library', () => {
  test('what is attached or made goes in the Library', async () => {
    const s = studio();
    const project = await withPicture(s);
    await s.tools.call('generate_image', { project, prompt: 'x', label: 'a sheet' });
    expect(s.lib.map((it) => it.name)).toEqual(['a sheet', 'her face']);
    expect(s.lib[0]).toMatchObject({ kind: 'image', project });
  });
  test('a finished render goes in the Library', async () => {
    const s = studio({ status: () => ({ status: 'succeeded', video_url: 'https://x/t.mp4', video_cache_url: 'c.mp4' }) });
    const project = await withPicture(s);
    await s.tools.call('generate_video', { project, prompt: 'A walk', seconds: 8, quality: 'draft', label: 'the walk' });
    expect(s.lib.some((it) => it.name === 'the walk')).toBe(false);
    await s.tools.call('wait', { project, names: ['T1'] });
    expect(s.lib[0]).toMatchObject({ name: 'the walk', kind: 'video', url: 'c.mp4' });
  });
  test('search finds by name, and an item comes into the film once', async () => {
    const s = studio({ library: [{ id: 'm', name: 'Morwen face', kind: 'image', url: 'm.png', assetId: 'am' }, { id: 'c', name: 'Cat clip', kind: 'video', url: 'c.mp4' }] });
    await s.tools.call('ensure_project', { project: PROJECT, name: 'T' });
    expect((await s.tools.call('search_library', { project: PROJECT, query: 'morwen' })).items.map((i) => i.id)).toEqual(['m']);
    expect((await s.tools.call('search_library', { project: PROJECT, kind: 'video' })).items.map((i) => i.id)).toEqual(['c']);
    const used = await s.tools.call('use_from_library', { project: PROJECT, id: 'm' });
    expect(used.name).toBe('R1');
    expect((await s.tools.call('use_from_library', { project: PROJECT, id: 'm' })).name).toBe('R1');
    expect(film(s).unplaced.versions[0].assetId).toBe('am');
    await expect(s.tools.call('use_from_library', { project: PROJECT, id: 'nope' })).rejects.toThrow('No Library item');
  });
});

describe('a deleted file', () => {
  test('leaves the unplaced pool for good; what has a place stays, and is named', async () => {
    const s = studio();
    const project = await withPicture(s);
    await s.tools.call('add_media', { project, data_url: 'data:image/png;base64,BB', label: 'second' });
    const before = film(s).unplaced.versions;
    await s.tools.call('place', { project, name: before[1].name, element: 'Morwen', kind: 'character' });
    expect(await s.tools.call('forget_media', { project, url: before[0].url })).toEqual({ removed: 1, still_placed: [] });
    expect(film(s).removed[before[0].id]).toBeTruthy();
    expect(film(s).unplaced.versions).toEqual([]);
    expect(await s.tools.call('forget_media', { project, url: before[1].url })).toEqual({ removed: 0, still_placed: [before[1].name] });
    expect(film(s).elements[0].versions).toHaveLength(1);
  });
  test('an archived result is listed apart, comes back, and only an archived one is deleted for good', async () => {
    const s = studio();
    const project = await withPicture(s);
    const [one] = (await s.tools.call('results', { project })).results;
    await s.tools.call('place', { project, name: one.name, element: 'Morwen', kind: 'character' });
    await expect(s.tools.call('forget_media', { project, ids: [one.id] })).rejects.toThrow(`${one.name} is not archived. Archive first.`);
    await s.tools.call('archive', { project, ids: [one.id], archived: true });
    const away = await s.tools.call('results', { project });
    expect(away.results).toEqual([]);
    expect(away.archived.map((r) => r.name)).toEqual([one.name]);
    await s.tools.call('archive', { project, ids: [one.id], archived: false });
    expect((await s.tools.call('results', { project })).results.map((r) => r.name)).toEqual([one.name]);
    await s.tools.call('archive', { project, ids: [one.id], archived: true });
    const out = await s.tools.call('forget_media', { project, ids: [one.id] });
    expect(out.removed).toBe(1);
    expect(out.files).toContain(one.url);
    expect(film(s).elements[0].versions).toEqual([]);
    expect(film(s).elements[0].picked).toBeFalsy();
    expect(film(s).removed[one.id]).toBeTruthy();
    expect((await s.tools.call('results', { project })).archived).toEqual([]);
  });
  test('a Library file the film has not taken in is archived by its address, and brought back', async () => {
    const s = studio();
    const project = await withPicture(s);
    await s.tools.call('archive', { project, urls: ['lib/a.png'], archived: true });
    expect((await s.tools.call('results', { project })).archived_media).toEqual(['lib/a.png']);
    await s.tools.call('archive', { project, urls: ['lib/a.png'], archived: false });
    expect((await s.tools.call('results', { project })).archived_media).toEqual([]);
  });
});

describe('placing and choosing', () => {
  test('a picture becomes the plate of who it is', async () => {
    const s = studio();
    const project = await withPicture(s);
    await expect(s.tools.call('place', { project, name: 'R1', element: 'Morwen' })).rejects.toThrow('say its kind');
    const out = await s.tools.call('place', { project, name: 'R1', element: 'Morwen', kind: 'character', description: 'an old woman' });
    expect(out).toMatchObject({ name: 'R1', status: 'picked', place: 'Morwen' });
    expect(film(s).unplaced.versions).toEqual([]);
    expect(film(s).elements[0]).toMatchObject({ name: 'Morwen', kind: 'character', desc: 'an old woman' });
    await expect(s.tools.call('place', { project, name: 'R1', element: 'Other', kind: 'prop' })).rejects.toThrow('already has its place');
  });
  test('a video goes on a shot, and Studio plates are there to use', async () => {
    const s = studio({ status: () => ({ status: 'succeeded', video_url: 'https://x/t.mp4' }) });
    const project = await withPicture(s);
    const sh = newShot({ title: 'One', motion: 'she walks' });
    const sc = { ...newScene('Scene'), shots: [sh] };
    const m = s.cloud.get(project);
    m.project.studio = { ...m.project.studio, scenes: [sc] };
    await s.tools.call('generate_video', { project, prompt: 'A', seconds: 8, quality: 'draft' });
    await s.tools.call('wait', { project, names: ['T1'] });
    await expect(s.tools.call('pick', { project, name: 'R1' })).rejects.toThrow('no place yet');
    await expect(s.tools.call('place', { project, name: 'R1', shot: '010' })).rejects.toThrow('a shot takes videos');
    expect(await s.tools.call('place', { project, name: 'T1', shot: '010' })).toMatchObject({ name: 'T1', shot: '010' });
    expect(film(s).scenes[0].shots[0].takes.versions.map((v) => v.name)).toEqual(['T1']);
    expect(film(s).unplaced.versions.map((v) => v.name)).toEqual(['R1']);
    expect(await s.tools.call('pick', { project, name: 'T1' })).toMatchObject({ name: 'T1', status: 'picked' });
    const list = await s.tools.call('list_project', { project });
    expect(list.shots).toEqual([{ shot: '010', title: 'One', planned: true, seconds: sh.seconds, text: 'she walks', sheet: false, take: 'T1', picked: true }]);
  });
  test('@Morwen means her current plate, and two of a name is a question', async () => {
    const s = studio();
    const project = await withPicture(s);
    await s.tools.call('place', { project, name: 'R1', element: "Morwen's Cottage", kind: 'location' });
    expect((await s.tools.call('read_result', { project, name: "@Morwens-Cottage" })).name).toBe('R1');
    const m = s.cloud.get(project);
    const el = m.project.studio.elements[0];
    m.project.studio.elements.push({ ...el, id: 'other', name: 'Morwens Cottage' });
    await expect(s.tools.call('read_result', { project, name: '@Morwens-Cottage' })).rejects.toThrow("could mean Morwen's Cottage or Morwens Cottage");
  });
  test('every result says what it is', async () => {
    const s = studio();
    const project = await withPicture(s);
    const { results } = await s.tools.call('results', { project });
    expect(results[0]).toMatchObject({ group: 'upload', title: 'her face', mention: 'R1', lead: true });
    expect(results[0].detail).toContain('Upload');
    await s.tools.call('place', { project, name: 'R1', element: 'Morwen', kind: 'character' });
    const placed = (await s.tools.call('results', { project })).results[0];
    expect(placed).toMatchObject({ group: 'cast', mention: 'Morwen', lead: true });
    expect(placed.detail).toContain('★ plate');
    expect((await s.tools.call('list_project', { project })).results[0].about).toContain('Cast');
  });
  test('takes already in Studio get names and can be used', async () => {
    const s = studio();
    await s.tools.call('ensure_project', { project: PROJECT, name: 'T' });
    const sh = newShot({ title: 'One' });
    const sc = { ...newScene('Scene'), shots: [sh] };
    const m = s.cloud.get(PROJECT);
    m.project.studio = addVersion({ ...m.project.studio, scenes: [sc] }, { at: 'take', sceneId: sc.id, shotId: sh.id }, { id: 'old', at: 1, kind: 'take', status: 'review', url: 'o.mp4', prompt: 'from Studio' });
    expect((await s.tools.call('read_result', { project: PROJECT, name: 'T1' })).prompt).toBe('from Studio');
  });
});

describe('what code holds', () => {
  test('an edit cites its source, in whatever language it is written', () => {
    expect(() => checkEditPrompt('Remove the lantern from @video1')).not.toThrow();
    expect(() => checkEditPrompt('Quita el farol de @Video1')).not.toThrow();
    expect(() => checkEditPrompt('A witch at dusk')).toThrow('cite its source');
    expect(() => checkEditPrompt('An additional address at dusk')).toThrow('cite its source');
  });
  test("a vendor spec's self-update section does not ride in a planner call", () => {
    const { allSkills, primeSkills, skillLineOf, specText } = require('../utils/film/skills');
    const HEAD = '## Self-update before triggering';
    const disk = allSkills();
    let line;
    try {
      primeSkills(disk.map((x) => (x.id === 'sd25-pe' ? { ...x, text: x.text.replace('## Purpose', `${HEAD}\n\nrun skills@latest update\n\n## Purpose`) } : x)));
      expect(allSkills().find((x) => x.id === 'sd25-pe').text).toContain(HEAD);
      line = skillLineOf('seedance25');
    } finally {
      primeSkills(disk);
    }
    expect(line).toMatch(/^THE OFFICIAL PROMPT SPEC for this model follows, verbatim\. It OUTRANKS/);
    expect(line).toContain('<<<SPEC name: ');
    expect(line).toContain('## Purpose');
    expect(line).not.toContain(HEAD);
    expect(line).not.toContain('skills@latest update');
    expect(specText(`# A\n\n${HEAD}\n\nrun this\n\n## Purpose\n\nkept`)).toBe('# A\n\n## Purpose\n\nkept');
    expect(specText('# A\n\n## Purpose\n\nkept')).toBe('# A\n\n## Purpose\n\nkept');
  });
  test('a film nobody named is stored with no name', async () => {
    const s = studio();
    await s.tools.call('ensure_project', { project: PROJECT });
    expect(s.cloud.get(PROJECT).project).toMatchObject({ name: '', title: '' });
  });
  test('a reference that cannot be an asset stops the render, by name', async () => {
    const startVideo = jest.fn();
    const s = studio({ startVideo });
    const project = await withPicture(s);
    await s.tools.call('generate_image', { project, prompt: 'x' });
    const real = s.cloud.get(project);
    const api = { get: async () => JSON.parse(JSON.stringify({ project: real.project, revision: real.revision })), post: async (route, body) => { if (route === '/api/film/cloud') { real.project = JSON.parse(JSON.stringify(body.project)); return { ok: true }; } return { assetId: null, assetError: 'too small' }; } };
    const bare = createFilmTools({ api, client: { startVideo }, probe: async () => IMG, skills: async () => [] });
    expect(await bare.call('generate_video', { project, prompt: '@R2 walks', refs: ['R2'], seconds: 8, quality: 'draft' })).toMatchObject({ status: 'failed', error: expect.stringContaining('Could not add R2 to the Asset Library: too small') });
    expect(startVideo).not.toHaveBeenCalled();
  });
  test('inputs that already failed are refused until the director asks', async () => {
    const startVideo = jest.fn().mockRejectedValueOnce(new Error('content screen')).mockResolvedValue({ taskId: 't2' });
    const s = studio({ startVideo });
    const project = await withPicture(s);
    const ask = { project, prompt: 'A walk', seconds: 8, quality: 'draft' };
    expect((await s.tools.call('generate_video', ask)).status).toBe('failed');
    await expect(s.tools.call('generate_video', ask)).rejects.toThrow('T1 failed on exactly these inputs: content screen');
    expect(startVideo).toHaveBeenCalledTimes(1);
    expect((await s.tools.call('generate_video', { ...ask, prompt: 'A slow walk' })).status).toBe('running');
    expect((await s.tools.call('generate_video', { ...ask, director_asked_retry: true })).status).toBe('running');
  });
  test('out-of-range lengths and unfinishable drafts are errors', async () => {
    const s = studio();
    const project = await withPicture(s);
    await expect(s.tools.call('generate_video', { project, prompt: 'x', seconds: 2, quality: 'draft' })).rejects.toThrow('renders 5 to');
    await expect(s.tools.call('finish', { project, name: 'R1' })).rejects.toThrow('not a finished draft');
  });
});

describe('a render', () => {
  test('its state lives in the film: start, wait, finish', async () => {
    let answer = { status: 'running' };
    const startVideo = jest.fn(async () => ({ taskId: 'task-1' }));
    const s = studio({ startVideo, status: () => answer });
    const project = await withPicture(s);
    const t = await s.tools.call('generate_video', { project, prompt: '@R1 walks', refs: ['R1'], seconds: 8, quality: 'draft', ratio: '16:9' });
    expect(t).toMatchObject({ name: 'T1', status: 'running', res: '480p' });
    const body = startVideo.mock.calls[0][0];
    expect(body).toMatchObject({ draft: true, ratio: '16:9', duration: 8 });
    expect(body.content.find((c) => c.type === 'image_asset_id').asset_id).toMatch(/^asset-/);
    expect(allVersions(film(s)).find((x) => x.v.name === 'T1').v.taskId).toBe('task-1');
    answer = { status: 'succeeded', video_url: 'https://x/t.mp4', video_cache_url: 'c.mp4', last_frame_url: 'l' };
    const done = await s.tools.call('wait', { project, names: ['T1'] });
    expect(done.results[0]).toMatchObject({ name: 'T1', status: 'review', can_finish: true });
    const f = await s.tools.call('finish', { project, name: 'T1' });
    expect(f).toMatchObject({ name: 'T2', by: 'final', parent: 'T1', res: '1080p' });
    expect(startVideo.mock.calls[1][0]).toMatchObject({ draftTaskId: 'task-1', outputFormat: 'mov' });
  });
  test('a failed render says why and an edit keeps its parent', async () => {
    let answer = { status: 'failed', error: { message: 'screen' } };
    const startVideo = jest.fn(async () => ({ taskId: 'x' }));
    const s = studio({ startVideo, status: () => answer });
    const project = await withPicture(s);
    await s.tools.call('generate_video', { project, prompt: 'A walk', seconds: 8, quality: 'final' });
    const bad = await s.tools.call('wait', { project, names: ['T1'] });
    expect(bad.results[0]).toMatchObject({ status: 'failed', error: 'screen' });
    await s.tools.call('generate_video', { project, prompt: 'B walk', seconds: 8, quality: 'final' });
    answer = { status: 'succeeded', video_url: 'https://x/t.mov' };
    await s.tools.call('wait', { project, names: ['T2'] });
    const e = await s.tools.call('edit_video', { project, source: 'T2', prompt: 'Remove the lantern from @T2' });
    expect(e).toMatchObject({ name: 'T3', by: 'edit', parent: 'T2', status: 'running' });
    const sent = startVideo.mock.calls[2][0];
    expect(sent.content.find((c) => c.type === 'video_url').video_url.url).toMatch(/^asset:\/\/asset-/);
    expect(sent.ratio).toBeFalsy();
    expect(sent.duration).toBe('auto');
  });
});

describe('a render ends whatever the agent does', () => {
  const started = async (status) => {
    const s = studio({ status });
    const project = await withPicture(s);
    await s.tools.call('generate_video', { project, prompt: 'A walk', seconds: 8, quality: 'draft' });
    return { s, project };
  };
  test('a pass records what ended and counts what still runs', async () => {
    let answer = { status: 'running' };
    const { s, project } = await started(() => answer);
    expect(await s.tools.call('settle_renders', { project })).toEqual({ running: 1 });
    answer = { status: 'succeeded', video_url: 'https://x/t.mp4' };
    expect(await s.tools.call('settle_renders', { project })).toEqual({ running: 0 });
    expect(allVersions(film(s)).find((x) => x.v.name === 'T1').v).toMatchObject({ status: 'review', draft: { taskId: 'task-1' } });
    expect(s.lib.filter((it) => it.url === 'https://x/t.mp4')).toHaveLength(1);
  });
  test('a dropped connection leaves it running for the next pass', async () => {
    let down = true;
    const { s, project } = await started(() => { if (down) throw new Error('fetch failed'); return { status: 'succeeded', video_url: 'https://x/t.mp4' }; });
    expect(await s.tools.call('settle_renders', { project })).toEqual({ running: 1 });
    down = false;
    expect(await s.tools.call('settle_renders', { project })).toEqual({ running: 0 });
  });
  test('wait rides out a dropped connection', async () => {
    let calls = 0;
    const { s, project } = await started(() => { calls += 1; if (calls < 3) throw new Error('fetch failed'); return { status: 'succeeded', video_url: 'https://x/t.mp4' }; });
    const out = await s.tools.call('wait', { project, names: ['T1'] });
    expect(out.results[0].status).toBe('review');
    expect(calls).toBe(3);
  });
  test('a render Ark no longer has is a failure, not running for ever', async () => {
    const { s, project } = await started(() => ({ error: 'Status check failed', details: { error: { code: 'ResourceNotFound' } } }));
    expect(await s.tools.call('settle_renders', { project })).toEqual({ running: 0 });
    expect(allVersions(film(s)).find((x) => x.v.name === 'T1').v).toMatchObject({ status: 'failed', error: 'Ark no longer has this render.' });
  });
  test('a render on the Canvas is left to the Canvas', async () => {
    let asked = 0;
    const { s, project } = await started(() => { asked += 1; return { status: 'running' }; });
    const stored = s.cloud.get(project);
    stored.project.studio.unplaced.versions.forEach((v) => { if (v.name === 'T1') v.by = 'board'; });
    expect(await s.tools.call('settle_renders', { project })).toEqual({ running: 0 });
    expect(asked).toBe(0);
  });
  test('an unknown name is still refused at once', async () => {
    const { s, project } = await started(() => ({ status: 'running' }));
    await expect(s.tools.call('wait', { project, names: ['T9'] })).rejects.toThrow('No result T9');
  });
});

describe('a frame of a take', () => {
  const ready = async () => {
    const s = studio({ status: () => ({ status: 'succeeded', video_url: 'https://x/video.mp4' }) });
    const project = await withPicture(s);
    await s.tools.call('generate_video', { project, prompt: 'A', seconds: 8, quality: 'draft' });
    await s.tools.call('wait', { project, names: ['T1'] });
    return { s, project };
  };
  test('becomes a named picture that a new take can cite', async () => {
    const { s, project } = await ready();
    const out = await s.tools.call('grab_frame', { project, name: 'T1', at: 5.6 });
    expect(out).toMatchObject({ name: 'R2', type: 'image', label: 'T1 at 5.6 s' });
    expect(s.lib.some((it) => it.url === 'f5.6')).toBe(true);
    const next = await s.tools.call('generate_video', { project, prompt: 'Then @R2 walks', refs: ['R2'], seconds: 8, quality: 'draft' });
    expect(next.status).toBe('running');
  });
  test('the last frame is just before the end, and past the end there is none', async () => {
    const { s, project } = await ready();
    expect((await s.tools.call('grab_frame', { project, name: 'T1', last: true })).label).toBe('T1 last frame');
    const asked = s.calls.filter((c) => c[1] === '/api/film/frames').pop()[2].timestamps;
    expect(asked).toHaveLength(1);
    expect(asked[0]).toBeCloseTo(7.95, 5);
    await expect(s.tools.call('grab_frame', { project, name: 'T1', at: 99 })).rejects.toThrow('no frame at 99');
  });
  test('a picture has no frames', async () => {
    const { s, project } = await ready();
    await expect(s.tools.call('grab_frame', { project, name: 'R1', at: 1 })).rejects.toThrow('is a picture');
  });
});

describe('look and label', () => {
  test('a video is checked in one call with its frames, its references and its prompt, and answers in words', async () => {
    const reason = jest.fn(async () => ({ content: 'She matches R1. The door is missing.' }));
    const s = studio({ reason, status: () => ({ status: 'succeeded', video_url: 'https://x/video.mp4' }) });
    const project = await withPicture(s);
    await s.tools.call('generate_video', { project, prompt: 'She opens the door @R1', refs: ['R1'], seconds: 8, quality: 'final' });
    await s.tools.call('wait', { project, names: ['T1'] });
    const seen = await s.tools.call('look', { project, name: 'T1', question: 'the door' });
    expect(reason).toHaveBeenCalledTimes(1);
    const asked = reason.mock.calls[0][0];
    expect(asked.images).toHaveLength(7);
    expect(asked.images.slice(0, 6)).toEqual(seen.frames_at.map((t) => `f${t}`));
    expect(asked.prompt).toContain('She opens the door');
    expect(asked.prompt).toContain('the door');
    expect(asked.prompt).toMatch(/image 7: R1/);
    expect(seen.seen).toBe('She matches R1. The door is missing.');
    expect(seen.checked_with).toEqual(['R1']);
    expect(seen).not.toHaveProperty('frames');
    expect(seen).not.toHaveProperty('image_url');
    const times = seen.frames_at;
    expect(times).toEqual([...new Set(times)].sort((a, b) => a - b));
    expect(times[0]).toBeLessThan(1);
    expect(times[5]).toBeGreaterThan(7);
    expect(times[5]).toBeLessThanOrEqual(8);
    expect(seen.facts.has_audio).toBe(true);
    expect((await s.tools.call('look', { project, name: 'T1', at: [4] })).frames_at).toEqual([4]);
  });
  test('a check that comes back empty fails', async () => {
    const s = studio({ reason: async () => ({ content: ' ' }) });
    const project = await withPicture(s);
    await expect(s.tools.call('look', { project, name: 'R1' })).rejects.toThrow('came back empty');
  });
  test('labels and tags organise and render nothing', async () => {
    const startVideo = jest.fn();
    const s = studio({ startVideo });
    const project = await withPicture(s);
    const out = await s.tools.call('label', { project, names: ['R1'], label: 'hero', add_tags: ['scene 2'] });
    expect(out.results[0]).toMatchObject({ label: 'hero', tags: ['scene 2'] });
    expect((await s.tools.call('list_project', { project, tag: 'scene 2' })).results).toHaveLength(1);
    expect((await s.tools.call('list_project', { project, tag: 'scene 3' })).results).toHaveLength(0);
    expect(startVideo).not.toHaveBeenCalled();
  });
  test('the session is saved with the film, and archived results leave the preview', async () => {
    const s = studio();
    const project = await withPicture(s);
    await s.tools.call('save_transcript', { project, transcript: [{ type: 'you', text: 'hi' }] });
    expect((await s.tools.call('read_transcript', { project })).transcript).toHaveLength(1);
    const { results } = await s.tools.call('results', { project });
    await s.tools.call('archive', { project, ids: [results[0].id], archived: true });
    expect((await s.tools.call('results', { project })).results).toHaveLength(0);
    expect((await s.tools.call('results', { project: 'film-new' })).results).toEqual([]);
  });
});

describe('a sound', () => {
  const sound = (s, seconds, label = 'her voice') => s.tools.call('add_media', { project: PROJECT, data_url: `data:audio/mpeg;s=${seconds};base64,AA`, label });
  test('comes in as A1, and only as an mp3 or wav', async () => {
    const s = studio();
    const project = await withPicture(s);
    expect(await sound(s, 8)).toMatchObject({ name: 'A1', type: 'audio', seconds: 8 });
    await expect(s.tools.call('add_media', { project, data_url: 'data:audio/ogg;base64,AA' })).rejects.toThrow('A sound is an mp3 or wav file, not ogg.');
    expect(s.lib[0]).toMatchObject({ kind: 'audio' });
    await expect(s.tools.call('generate_video', { project, prompt: '@A1 walks', refs: ['A1'], seconds: 8, quality: 'draft' })).rejects.toThrow('A1 is a sound, not a picture.');
    await expect(s.tools.call('place', { project, name: 'A1', shot: '010' })).rejects.toThrow('A1 is a sound: a shot takes videos.');
  });
  test('rides a take as a reference sound, cited by name and numbered for the model', async () => {
    const sent = [];
    const s = studio({ startVideo: async (ask) => { sent.push(ask); return { taskId: 'task-1' }; } });
    const project = await withPicture(s);
    await sound(s, 8);
    await sound(s, 6, 'rain');
    const take = await s.tools.call('generate_video', { project, prompt: '@R1 speaks in the voice of @A1 while @A2 falls outside.', refs: ['R1'], audio_refs: ['A1', 'A2'], seconds: 8, quality: 'draft' });
    expect(take.status).toBe('running');
    const { content } = sent[0];
    expect(content[0].text).toContain('@Image1 speaks in the voice of @Audio1 while @Audio2 falls outside.');
    expect(content.filter((c) => c.type === 'audio_url').map((c) => [c.role, /^asset:\/\//.test(c.audio_url.url)])).toEqual([['reference_audio', true], ['reference_audio', true]]);
    const read = await s.tools.call('read_result', { project, name: take.name });
    expect(read.audio_refs).toEqual(['A1', 'A2']);
    expect(read.prompt).toContain('@A1');
    await expect(s.tools.call('generate_video', { project, prompt: '@A2 plays', audio_refs: ['A1'], seconds: 8, quality: 'draft' })).rejects.toThrow('not a reference of this render');
    await expect(s.tools.call('generate_video', { project, prompt: '@Audio1 plays', audio_refs: ['A1'], seconds: 8, quality: 'draft' })).rejects.toThrow('Cite references by name');
  });
  test('is held to what the model takes: 2 to 30 s each, 30 s together, 10 clips', async () => {
    const s = studio();
    const project = await withPicture(s);
    await sound(s, 1);
    await sound(s, 20);
    await sound(s, 12);
    const ask = (audio_refs, model = 'seedance25') => s.tools.call('generate_video', { project, prompt: 'A walk', audio_refs, seconds: 8, quality: 'final', model });
    await expect(ask(['A1'])).rejects.toThrow('A1 is 1 s. A reference sound runs 2 to 30 s.');
    await expect(ask(['A2', 'A3'])).rejects.toThrow('The sounds run 32 s together (A2 20 s, A3 12 s). seedance25 takes 30 s of reference sound in all.');
    await expect(ask(Array(11).fill('A2'))).rejects.toThrow('seedance25 takes 10 sounds at most, not 11.');
    await expect(ask(['A2'], 'seedance')).rejects.toThrow('takes no reference sound here');
  });
});
