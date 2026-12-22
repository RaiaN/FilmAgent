/**
 * @jest-environment node
 */
// THE FILM'S TOOLS THAT DRAW, WRITE AND RENDER: what is asked for is made or fails visibly, and pictures
// and prompts keep the names the director uses.
const { createFilmTools } = require('../utils/film/tools');
const { applyDeployModels, MODEL_ENV_VARS } = require('../utils/film/suiteConfig');
const { emptyStudio } = require('../utils/film/studio/model');
const { camera, person, sceneOf } = require('./blockoutFixture');

jest.mock('../utils/film/skills', () => ({
  ...jest.requireActual('../utils/film/skills'),
  requireSkillLine: async () => 'spec',
}));

applyDeployModels(Object.fromEntries(Object.keys(MODEL_ENV_VARS).map((k) => [k, `test-${k}`])));

const SCRIPT = 'Morwen opens the door. The sea is gone. She steps out.';
const QUOTES = ['Morwen opens the door.', 'The sea is gone.', 'She steps out.'];
const moment = (quote, i) => ({ title: `Beat ${i + 1}`, turn: 'the turn', figures: [], intExt: 'EXT', place: 'Harbour', seconds: 6, quote, body: `A still of beat ${i + 1}`, motion: quote, audio: '', expression: '' });

// Dan and a cart in front of a camera; Ann stands behind the camera, out of every picture.
const SCENE = sceneOf([
  person('Dan', [0, 0]), person('Ann', [0, -9]),
  { op: 'create', ref: '@cart', kind: 'Cube', name: 'Cart', set: { px: 1.5, pz: 0.5, color: '#2f5fd0' } },
  { op: 'path', target: '@cart', points: [{ frame: 1, at: [1.5, 0] }, { frame: 192, at: [2, 0] }] },
  ...camera('Wide', [0, -6], 'Dan'),
  { op: 'scene', set: { camera: '@Wide' } },
]);
const files = { keep: async () => 'kept.json', read: async () => Buffer.from(JSON.stringify(SCENE)) };

const setup = ({ moments = [QUOTES], studio = emptyStudio() } = {}) => {
  const cloud = new Map([['film', { project: { id: 'film', title: 'Film', studio }, revision: 'r0' }]]);
  let stamp = 0;
  const lib = [];
  const asks = [...moments];
  const seen = { images: [], moments: 0, startVideo: [] };
  const api = {
    get: async (route) => {
      if (route.startsWith('/api/film/cloud')) return JSON.parse(JSON.stringify(cloud.get('film')));
      return { items: lib };
    },
    post: async (route, body) => {
      if (route === '/api/film/cloud') {
        stamp += 1;
        cloud.set('film', { project: JSON.parse(JSON.stringify(body.project)), revision: `r${stamp}` });
        return { ok: true };
      }
      if (route.startsWith('/api/film/library')) { lib.push(body); return { items: lib }; }
      if (route === '/api/film/preserve') return { assetId: `asset-${stamp}` };
      if (route === '/api/film/imagine') { seen.imagine = body; return { url: 'x', cacheUrl: 'gen.png' }; }
      if (route === '/api/film/stitch') { seen.stitch = body; return { cacheUrl: 'cut.mp4' }; }
      if (route === '/api/film/board-sheet') { seen.sheets = [...(seen.sheets || []), body.panels]; seen.grey = [...(seen.grey || []), !!body.grey]; return { url: `board${seen.sheets.length}.png`, width: 2000, height: 1200 }; }
      throw new Error(`unexpected ${route}`);
    },
  };
  const client = {
    reason: jest.fn(async ({ prompt }) => {
      if (/Pick the key moments/.test(prompt)) {
        seen.moments += 1;
        seen.note = prompt;
        return { content: JSON.stringify({ moments: (asks.shift() || QUOTES).map(moment) }) };
      }
      if (/YOUR MOMENT/.test(prompt)) return { content: JSON.stringify({ body: 'A still of [Image 1]', motion: 'She moves in [Image 1]', audio: '', expression: '' }) };
      return { content: '{}' };
    }),
    generateImage: jest.fn(async (req) => { seen.images.push(req); return { url: 'x', cacheUrl: 'sheet.png' }; }),
    startVideo: jest.fn(async (req) => { seen.startVideo.push(req); return { taskId: 'task-1' }; }),
  };
  const tools = createFilmTools({ api, client, files, probe: async () => ({ type: 'image' }), skills: async () => [], sleep: async () => {} });
  return { tools, client, seen, lib, film: () => cloud.get('film').project.studio };
};

// A shot's board is drawn from its newest blockout: the blockout's frames on a sheet as they are, then
// each frame drawn again in the board's look with the plates of its people and the shot's place.
// Nothing is planned for it, so no planner is asked.
describe("a shot's board", () => {
  const WORDS = ['Dan opens the door. The sea is gone.', 'Dan runs along the wall. He stops.'];
  const SHEET = {
    seconds: 8,
    landmarks: 'door at one end',
    views: [{ name: 'Wide', from: 'by the window, looking at the door' }],
    start: 'Dan at the door',
    beats: [{ view: 'Wide', size: 'Wide', move: 'Static', who: ['Dan'], action: 'Dan opens the door', looksAt: 'the door', seconds: 4 }, { view: 'Wide', size: 'Wide', move: 'Static', who: ['Dan'], action: 'Dan looks at the sea', looksAt: 'the sea', seconds: 4 }],
    against: 'it sticks',
    sound: 'creak',
    end: 'door open',
  };
  const FRAMES = [{ url: 'f0.png', at: 0, camera: 'Wide' }, { url: 'f1.png', at: 7.9, camera: 'Wide' }];
  const PEOPLE = [{ name: 'Dan', colour: 'red', figure: true }, { name: 'Ann', colour: 'green', figure: true }, { name: 'Cart', colour: 'blue', figure: false }];
  const plate = (n, url) => ({ picked: `p${n}`, versions: [{ id: `p${n}`, kind: 'plate', name: `R${n}`, status: 'picked', url, at: n }] });
  const PLATES = { Dan: plate(1, 'dan.png'), Flat: plate(2, 'flat.png'), Street: plate(3, 'street.png') };
  const blockoutFor = (shot, n) => ({ id: `v-l${n}`, name: `P${n}`, kind: 'plan', status: 'review', url: 'f0.png', shot, at: 10 + n, form: 'scene.json', seconds: 8, frames: FRAMES, people: PEOPLE, text: 'Dan red, Cart blue; 1 camera' });
  const filmOf = (laidOut = ['010', '020']) => {
    const layout = require('../utils/film/studio/layout');
    const laid = layout.applyShotList({ ...emptyStudio(), script: `INT. FLAT - NIGHT\n${WORDS[0]}\n\nEXT. STREET - DAY\n${WORDS[1]}` }, { people: [{ name: 'Dan', aka: [] }], places: ['Flat', 'Street'], scriptHash: '0', scenes: [
      { n: 1, slug: 'INT. FLAT - NIGHT', place: 'Flat', time: 'Night', text: WORDS[0], people: ['Dan'], sheet: SHEET },
      { n: 2, slug: 'EXT. STREET - DAY', place: 'Street', time: 'Day', text: WORDS[1], people: ['Dan'], sheet: SHEET },
    ] });
    return { ...laid, names: { R: 3, P: 2 }, unplaced: { versions: laidOut.map((code, i) => blockoutFor(code, i + 1)), picked: null }, elements: laid.elements.map((e) => ({ ...e, ...(PLATES[e.name] || {}) })) };
  };

  test("a shot's blockout frames go on a sheet, then each is drawn again as a marker sketch of its beat with its plates, and no planner is asked", async () => {
    const s = setup({ studio: filmOf() });
    const out = await s.tools.call('storyboard', { project: 'film', shot: '010' });
    expect(out.boards.map((b) => [b.schematic.name, b.board.name, b.board.shot, b.board.panels, b.board.status])).toEqual([['R4', 'R5', '010', 2, 'review']]);
    expect(s.client.reason).not.toHaveBeenCalled();
    // the schematic is the frames as rendered, lettered by code; the board is the drawn frames
    expect(s.seen.sheets).toEqual([[{ url: 'f0.png', label: '1A' }, { url: 'f1.png', label: '1B' }], [{ url: 'sheet.png', label: '1A' }, { url: 'sheet.png', label: '1B' }]]);
    expect(s.seen.images.map((i) => i.referenceImages)).toEqual([['f0.png', 'dan.png', 'flat.png'], ['f1.png', 'dan.png', 'flat.png']]);
    // the board in its own look is greyed by code; the schematic keeps its colours
    expect(s.seen.grey).toEqual([false, true]);
    const frame = s.seen.images[0].prompt;
    expect(frame).toMatch(/^A storyboard thumbnail in one black felt-tip marker/);
    expect(frame).toContain('What happens in this frame: the red figure opens the door');
    expect(s.seen.images[1].prompt).toContain('What happens in this frame: the red figure looks at the sea');
    expect(frame).toContain('[Image 1] is a rough frame of one shot');
    // only who the camera sees at that moment, from the side it sees them
    expect(frame).toContain('The red figure is Dan, as in [Image 2]. Dan is seen from the front. The blue shape is Cart.');
    expect(frame).toContain('People to draw, 1 in all and nobody else: Dan.');
    expect(frame).not.toContain('Ann');
    expect(frame).toContain('The place is Flat, as in [Image 3]');
    const kept = s.film().unplaced.versions.filter((v) => (v.tags || []).includes('storyboard'));
    expect(kept.map((v) => [v.name, v.shot, v.url, v.parent])).toEqual([['R4', '010', 'board1.png', 'v-l1'], ['R5', '010', 'board2.png', 'v-l1']]);
  });

  test("the director's look and note go in every frame; a shot not in the list is refused", async () => {
    const s = setup({ studio: filmOf() });
    const out = await s.tools.call('storyboard', { project: 'film', shot: '20', style: 'charcoal', note: 'Dan small in frame' });
    expect(out.boards.map((b) => b.board.shot)).toEqual(['020']);
    expect(s.seen.images[0].prompt).toMatch(/^charcoal aesthetic\. \[Image 1\] is a rough frame/);
    expect(s.seen.images[0].prompt).toContain("The director's note on this drawing: Dan small in frame");
    expect(s.seen.images[0].referenceImages).toEqual(['f0.png', 'dan.png', 'street.png']);
    expect(s.seen.grey).toEqual([false, false]);
    await expect(s.tools.call('storyboard', { project: 'film', shot: '070' })).rejects.toThrow(/Shot 070 is not in the shot list[\s\S]*010, 020/);
  });

  test('a shot with no blockout is drawn from its shot list, one frame per beat; a film with no shot list is refused', async () => {
    const s = setup({ studio: filmOf(['010']) });
    const out = await s.tools.call('storyboard', { project: 'film', shot: '020' });
    expect(out.boards.map((b) => [b.board.shot, b.board.panels, b.board.from, b.board.status])).toEqual([['020', 2, 'shot list', 'review']]);
    expect(s.client.reason).not.toHaveBeenCalled();
    expect(s.seen.sheets).toEqual([[{ url: 'sheet.png', label: '1A' }, { url: 'sheet.png', label: '1B' }]]);
    expect(s.seen.grey).toEqual([true]);
    const [frame] = s.seen.images;
    expect(frame.referenceImages).toEqual(['dan.png', 'street.png']);
    expect(frame.prompt).toMatch(/^A storyboard thumbnail in one black felt-tip marker/);
    ['The camera: by the window, looking at the door', 'Dan is as in [Image 1].', 'The place is Street, as in [Image 2]', 'What happens in this frame: Dan opens the door', 'Their eyes are on the door.']
      .forEach((line) => expect(frame.prompt).toContain(line));
    const all = await setup({ studio: filmOf(['010']) }).tools.call('storyboard', { project: 'film' });
    expect(all.boards.map((b) => [b.board.shot, b.board.from])).toEqual([['010', 'P1'], ['020', 'shot list']]);
    await expect(setup().tools.call('storyboard', { project: 'film' })).rejects.toThrow(/no shot list/);
  });

  test('an edit of a board stays a board of its shot', async () => {
    const s = setup({ studio: filmOf() });
    await s.tools.call('storyboard', { project: 'film', shot: '020' });
    const out = await s.tools.call('edit_image', { project: 'film', source: 'R5', instruction: 'He is running from something' });
    expect(out).toMatchObject({ name: 'R6', shot: '020', tags: ['storyboard'], status: 'review' });
    const plateEdit = await s.tools.call('edit_image', { project: 'film', source: 'R1', instruction: 'older' });
    expect(plateEdit.tags || []).not.toContain('storyboard');
  });

  test('a blockout FilmBlock has not opened yet has no frames: its board says so', async () => {
    const film = filmOf(['010']);
    film.unplaced.versions[0].frames = [];
    const out = await setup({ studio: film }).tools.call('storyboard', { project: 'film', shot: '010' });
    expect(out.boards).toEqual([{ shot: '010', status: 'failed', error: 'P1 has no pictures yet: open it in FilmBlock, which takes them.' }]);
  });

  test('shapes with no plate are named with the board', async () => {
    const s = setup({ studio: filmOf() });
    const out = await s.tools.call('storyboard', { project: 'film', shot: '010' });
    expect(out.boards[0].board).toMatchObject({ shot: '010', no_plate: ['Ann', 'Cart'] });
  });
});

describe('enhance', () => {
  const withPicture = async (s) => { await s.tools.call('generate_image', { project: 'film', prompt: 'a' }); };
  test('the rewrite comes back in names, and nothing renders', async () => {
    const s = setup();
    await withPicture(s);
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ action: 'Rewritten: [Image 1] walks at dusk', audio: '' }) }));
    const out = await s.tools.call('enhance_prompt', { project: 'film', prompt: '@R1 walks', refs: ['R1'] });
    expect(out.prompt).toBe('Rewritten: @R1 walks at dusk');
    expect(s.client.startVideo).not.toHaveBeenCalled();
  });
  test('a rewrite that drops a citation gets one fix, then nothing is written', async () => {
    const s = setup();
    await withPicture(s);
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ action: 'Someone walks', audio: '' }) }));
    await expect(s.tools.call('enhance_prompt', { project: 'film', prompt: '@R1 walks', refs: ['R1'] })).rejects.toThrow(/still fails after one fix.*@R1/);
    expect(s.client.reason).toHaveBeenCalledTimes(2);
  });
  test('a written prompt keeps the words the brief quotes', async () => {
    const s = setup();
    await withPicture(s);
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ action: '[Image 1] says hello', audio: '' }) }));
    await expect(s.tools.call('write_prompt', { project: 'film', for: 'video', brief: '@R1 says "the sea is gone"', refs: ['R1'] })).rejects.toThrow(/still fails after one fix.*"the sea is gone"/);
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ action: '[Image 1] says {The sea is gone.}', audio: '' }) }));
    expect((await s.tools.call('write_prompt', { project: 'film', for: 'video', brief: '@R1 says "the sea is gone"', refs: ['R1'] })).prompt).toBe('@R1 says {The sea is gone.}');
  });
  test('an edit prompt is written for its source and comes back in names', async () => {
    const take = { id: 'v-t1', name: 'T1', kind: 'take', status: 'review', url: 'take.mov', seconds: 9, at: 1 };
    const s = setup({ studio: { ...emptyStudio(), unplaced: { versions: [take], picked: null } } });
    await withPicture(s);
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ action: 'Edit @video1: in the red area of [Image 1], replace the lamp with a floodlight.', audio: '' }) }));
    const out = await s.tools.call('write_prompt', { project: 'film', for: 'video_edit', source: 'T1', brief: 'Edit @T1 with the region map @R1: red, a floodlight', refs: ['R1'] });
    expect(out.prompt).toMatch(/^Edit @T1: in the red area of @R1, replace the lamp with a floodlight\./);
    expect(out.prompt).toMatch(/remain unchanged/);
  });
  test('a picture prompt is written under the image model and comes back in names', async () => {
    const s = setup();
    await withPicture(s);
    s.client.reason.mockImplementation(async () => ({ content: 'A portrait of [Image 1] at dawn' }));
    const out = await s.tools.call('write_prompt', { project: 'film', for: 'image', brief: '@R1 at dawn', refs: ['R1'] });
    expect(out).toEqual({ prompt: 'A portrait of @R1 at dawn', model: 'seedream55' });
    expect(s.client.startVideo).not.toHaveBeenCalled();
  });
  test('it refuses a citation that is not a reference', async () => {
    const s = setup();
    await withPicture(s);
    await expect(s.tools.call('enhance_prompt', { project: 'film', prompt: '@R1 walks' })).rejects.toThrow(/not a reference/);
    expect(s.client.reason).not.toHaveBeenCalled();
  });
});

describe('resolution', () => {
  const ask = { project: 'film', prompt: 'Walks', seconds: 6, quality: 'final' };
  test('2.5 renders a 4K final, as a MOV', async () => {
    const s = setup();
    const out = await s.tools.call('generate_video', { ...ask, model: 'seedance25', resolution: '4K' });
    expect(out.res).toBe('4K');
    expect(s.seen.startVideo[0]).toMatchObject({ resolution: '4K', outputFormat: 'mov' });
  });
  test('2.5 refuses a 720p final before anything renders', async () => {
    const s = setup();
    await expect(s.tools.call('generate_video', { ...ask, model: 'seedance25', resolution: '720p' })).rejects.toThrow(/not 720p/);
    expect(s.client.startVideo).not.toHaveBeenCalled();
  });
  test('a model with no MOV master renders a finished MP4 at its own resolution', async () => {
    const s = setup();
    const flash = await s.tools.call('generate_video', { ...ask, model: 'seedance25Flash' });
    expect(flash.res).toBe('720p');
    expect(s.seen.startVideo[0]).toMatchObject({ model: 'test-seedance25Flash', resolution: '720p', draft: false, outputFormat: null });
    const two = await s.tools.call('generate_video', { ...ask, model: 'seedance', resolution: '4K' });
    expect(two.res).toBe('4K');
    expect(s.seen.startVideo[1]).toMatchObject({ model: 'test-seedance', resolution: '4K', outputFormat: null });
  });
  test('a model with no draft mode refuses a draft, a resolution it lacks, and an edit', async () => {
    const s = setup();
    await expect(s.tools.call('generate_video', { ...ask, model: 'seedance25Flash', quality: 'draft' })).rejects.toThrow(/has no draft mode/);
    await expect(s.tools.call('generate_video', { ...ask, model: 'seedance25Flash', resolution: '1080p' })).rejects.toThrow(/not 1080p/);
    await expect(s.tools.call('edit_video', { project: 'film', source: 'T1', prompt: 'Edit @T1: make it night.', model: 'seedance' })).rejects.toThrow(/An edit is a MOV master/);
    expect(s.client.startVideo).not.toHaveBeenCalled();
  });
  test('the bar on a model with no drafts asks for a final it renders', () => {
    const { barOnModel, barSummary, emptyBar } = require('../utils/film/studio/bar');
    const bar = barOnModel({ ...emptyBar(emptyStudio()), quality: 'draft', resolution: '4K' }, 'seedance25Flash');
    expect(bar).toMatchObject({ model: 'seedance25Flash', quality: 'final', resolution: '720p' });
    expect(barSummary(bar)).toMatch(/720p MP4$/);
    expect(barOnModel(bar, 'seedance25')).toMatchObject({ quality: 'final', resolution: '1080p' });
  });
  test('going on from a frame keeps the shot and shape, with the frame cited and referenced', () => {
    const { barFromFrame, requestOf } = require('../utils/film/studio/bar');
    const film = emptyStudio();
    const bar = barFromFrame(film, { at: 'take', sceneId: 'a', shotId: 'b' }, { model: 'seedance25', seconds: 6, ratio: '9:16' }, 'R9');
    expect(bar).toMatchObject({ shotId: 'b', sceneId: 'a', text: '@R9 ', refs: ['R9'], seconds: 6, ratio: '9:16' });
    expect(requestOf(film, { ...bar, text: '@R9 she runs' }).args).toMatchObject({ refs: ['R9'], shot_id: 'b' });
  });
});

describe('shots', () => {
  const shot = async (s) => {
    return s.tools.call('add_shot', { project: 'film', title: 'Landing', seconds: 6, text: 'They land' });
  };

  test('a new shot shows in the film as Studio holds it', async () => {
    const s = setup();
    const added = await shot(s);
    expect(added).toEqual({ shot: '010', title: 'Landing', seconds: 6 });
    const { shots } = await s.tools.call('list_project', { project: 'film' });
    expect(shots).toEqual([{ shot: '010', title: 'Landing', planned: true, seconds: 6, text: 'They land', sheet: false, take: null }]);
    expect(s.film().scenes[0]).toMatchObject({ title: 'Landing', shots: [{ code: '010', title: 'Landing' }] });
  });

  test('a take for a shot of the shot list lands on that shot', async () => {
    const s = setup();
    const added = await shot(s);
    const out = await s.tools.call('generate_video', { project: 'film', prompt: 'They land', seconds: 6, quality: 'draft', shot: added.shot });
    expect(out).toMatchObject({ shot: '010' });
    expect(out.place).toMatch(/Landing/);
    const film = s.film();
    expect(film.scenes[0].shots[0].takes.versions.map((v) => v.name)).toEqual(['T1']);
    expect(film.unplaced?.versions || []).toEqual([]);
  });

  test('Studio names the shot by its record, and the take carries that shot', async () => {
    const s = setup();
    await shot(s);
    const { id } = s.film().scenes[0].shots[0];
    const out = await s.tools.call('generate_video', { project: 'film', prompt: 'They land', seconds: 6, quality: 'draft', shot_id: id });
    expect(out).toMatchObject({ shot: '010' });
    expect(s.film().scenes[0].shots[0].takes.versions.map((v) => v.shot)).toEqual(['010']);
  });

  test('a take made from scratch opens the next free shot, and waits unplaced', async () => {
    const s = setup();
    await shot(s);
    const out = await s.tools.call('generate_video', { project: 'film', prompt: 'A test', seconds: 6, quality: 'draft' });
    expect(out).toMatchObject({ name: 'T1', shot: '020' });
    expect(s.film().unplaced.versions.map((v) => [v.name, v.shot])).toEqual([['T1', '020']]);
    expect((await s.tools.call('generate_video', { project: 'film', prompt: 'Another', seconds: 6, quality: 'draft' })).shot).toBe('030');
  });

  test('a refused render stays on the shot it was for', async () => {
    const s = setup();
    const added = await shot(s);
    s.client.startVideo.mockRejectedValueOnce(new Error('refused'));
    const out = await s.tools.call('generate_video', { project: 'film', prompt: 'They land', seconds: 6, quality: 'draft', shot: added.shot });
    expect(out).toMatchObject({ status: 'failed', refused_by_model: true });
    expect(s.film().scenes[0].shots[0].takes.versions).toHaveLength(1);
  });

  test('a shot the director names need not be in the shot list: the take carries it', async () => {
    const s = setup();
    const out = await s.tools.call('generate_video', { project: 'film', prompt: 'A', seconds: 6, quality: 'draft', shot: '25' });
    expect(out).toMatchObject({ shot: '025', place: 'Unplaced' });
    expect((await s.tools.call('generate_video', { project: 'film', prompt: 'B', seconds: 6, quality: 'draft', shot: 'A12' })).shot).toBe('A12');
    await expect(s.tools.call('generate_video', { project: 'film', prompt: 'C', seconds: 6, quality: 'draft', shot: 'not a shot' })).rejects.toThrow(/A shot is a short number or name/);
    await expect(s.tools.call('generate_video', { project: 'film', prompt: 'C', seconds: 6, quality: 'draft', shot_id: 'nope' })).rejects.toThrow(/No shot nope/);
    expect(s.client.startVideo).toHaveBeenCalledTimes(2);
  });
});

describe('citations by name', () => {
  const withRefs = async () => {
    const s = setup();
    await s.tools.call('generate_image', { project: 'film', prompt: 'a' });
    await s.tools.call('generate_image', { project: 'film', prompt: 'b' });
    await s.tools.call('generate_image', { project: 'film', prompt: 'c' });
    return s;
  };
  const motionOf = (s) => s.seen.startVideo.at(-1).content.find((c) => c.type === 'text').text;
  const video = (s, prompt, refs) => s.tools.call('generate_video', { project: 'film', prompt, refs, seconds: 6, quality: 'draft' });

  test('names become the numbers of this render, in its order', async () => {
    const s = await withRefs();
    await video(s, '@R3 walks past @R2', ['R2', 'R3']);
    expect(motionOf(s)).toContain('@Image2 walks past @Image1');
  });
  test('dropping a reference can\'t move a citation onto another picture', async () => {
    const s = await withRefs();
    await expect(video(s, '@R1 walks past @R2', ['R2'])).rejects.toThrow(/@R1 \(R1\), which is not a reference/);
    expect(s.client.startVideo).not.toHaveBeenCalled();
    await video(s, 'A figure walks past @R2', ['R2']);
    expect(motionOf(s)).toContain('walks past @Image1');
  });
  test('numbers are refused, whichever way they are written', async () => {
    const s = await withRefs();
    await expect(video(s, '@Image1 walks', ['R1'])).rejects.toThrow(/by name/);
    await expect(video(s, '[Image 1] walks', ['R1'])).rejects.toThrow(/by name/);
  });
  test('an edit cites its source by name', async () => {
    const s = await withRefs();
    await video(s, 'Walks', []);
    Object.assign(s.film().unplaced.versions.find((v) => v.name === 'T1'), { status: 'review', url: 'https://x/t.mp4' });
    await expect(s.tools.call('edit_video', { project: 'film', source: 'T1', prompt: 'Remove the hat' })).rejects.toThrow(/cite its source/);
  });
  test('a prompt stored with numbers reads back with names', async () => {
    const s = await withRefs();
    await video(s, 'Walks', ['R2']);
    const film = s.film();
    film.unplaced.versions.find((v) => v.name === 'T1').prompt = '@Image1 walks';
    expect((await s.tools.call('read_result', { project: 'film', name: 'T1' })).prompt).toBe('@R2 walks');
  });
});

describe('cast', () => {
  const PLAN = { style: 'watercolour', assets: [
    { type: 'character', name: 'Morwen', facePrompt: 'an old keeper', bodyPrompt: 'full body' },
    { type: 'location', name: 'The Harbour', prompt: 'a grey harbour' },
  ] };
  const withPlan = (plans, studio) => {
    const s = setup({ studio });
    const asks = [...plans];
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify(asks.length > 1 ? asks.shift() : asks[0]) }));
    return s;
  };
  test('each plate lands on its element as its plate, the body beside the face, all in the Library', async () => {
    const s = withPlan([PLAN]);
    const out = await s.tools.call('cast', { project: 'film', brief: 'A keeper in a harbour' });
    expect(out.results.map((r) => r.status)).toEqual(['picked', 'picked']);
    const film = s.film();
    const morwen = film.elements.find((e) => e.name === 'Morwen');
    expect(morwen.kind).toBe('character');
    expect(morwen.picked).toBe(morwen.versions[0].id);
    expect(morwen.versions).toHaveLength(1);
    expect(morwen.versions[0].extras[0].label).toBe('body');
    expect(s.seen.images.find((r) => /an old keeper/.test(r.prompt)).prompt).toMatch(/facing camera/i);
    expect(film.elements.find((e) => e.name === 'The Harbour').kind).toBe('location');
    expect(s.lib).toHaveLength(2);
  });
  test('someone waiting in Cast & World comes back under their name, or nothing is drawn', async () => {
    const studio = { ...emptyStudio(), elements: [{ id: 'e1', kind: 'character', name: 'Tam', desc: '', picked: null, versions: [] }] };
    const s = withPlan([PLAN], studio);
    await expect(s.tools.call('cast', { project: 'film', brief: 'x' })).rejects.toThrow(/left out Tam/);
    expect(s.seen.images).toHaveLength(0);
    expect(s.client.reason).toHaveBeenCalledTimes(2);
  });
  test('nothing to cast from is refused', async () => {
    await expect(setup().tools.call('cast', { project: 'film' })).rejects.toThrow(/nothing to cast/);
  });
  test('a plate that fails says why and the others still land', async () => {
    const s = withPlan([PLAN]);
    s.client.generateImage.mockImplementation(async (req) => { if (/harbour/.test(req.prompt)) throw new Error('refused'); return { url: 'x', cacheUrl: 'p.png' }; });
    const out = await s.tools.call('cast', { project: 'film', brief: 'x' });
    expect(out.results.map((r) => r.status)).toEqual(['picked', 'failed']);
    expect(out.results[1].error).toBe('refused');
  });
});

describe('cast when every plate fails', () => {
  test('each keeps its own reason', async () => {
    const s = setup();
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ assets: [{ type: 'location', name: 'The Harbour', prompt: 'a harbour' }] }) }));
    s.client.generateImage.mockImplementation(async () => { throw new Error('refused'); });
    const out = await s.tools.call('cast', { project: 'film', brief: 'x' });
    expect(out.results[0]).toMatchObject({ status: 'failed', error: 'refused' });
  });
});

describe('variations', () => {
  const place = (picked = 'p1') => ({ ...emptyStudio(), elements: [{ id: 'e1', kind: 'location', name: 'The Harbour', desc: 'grey', picked, versions: picked ? [{ id: 'p1', kind: 'plate', name: 'R1', status: 'picked', url: 'harbour.png', at: 1 }] : [] }] });
  const planned = (s, n) => s.client.reason.mockImplementation(async () => ({ content: JSON.stringify(Array.from({ length: n }, (_, i) => ({ label: `v${i}`, prompt: `change ${i}` }))) }));
  test('background plates are edits of the plate and sit beside it', async () => {
    const s = setup({ studio: place() });
    planned(s, 2);
    const out = await s.tools.call('variations', { project: 'film', element: '@The-Harbour', direction: 'dusk', count: 2 });
    expect(out.results.map((r) => r.status)).toEqual(['review', 'review']);
    expect(out.plate).toBe('R1');
    s.seen.images.forEach((r) => expect(r.referenceImages).toEqual(['harbour.png']));
    expect(s.film().elements[0].versions).toHaveLength(3);
    expect(s.lib).toHaveLength(2);
  });
  test('with no plate, one is drawn first and becomes the plate', async () => {
    const s = setup({ studio: place(null) });
    planned(s, 1);
    const out = await s.tools.call('variations', { project: 'film', element: 'The Harbour', count: 1 });
    expect(s.seen.images).toHaveLength(2);
    expect(out.plate).toBeTruthy();
    expect(out.results[0].name).not.toBe(out.plate);
  });
  test('a new element needs its kind, and one with no plate needs a description', async () => {
    const s = setup();
    await expect(s.tools.call('variations', { project: 'film', element: 'Tam' })).rejects.toThrow(/say its kind/);
    await expect(s.tools.call('variations', { project: 'film', element: 'Tam', kind: 'character' })).rejects.toThrow(/say what it looks like/);
  });
  test('a planner that fails leaves no render running', async () => {
    const s = setup({ studio: place() });
    s.client.reason.mockRejectedValue(new Error('planner down'));
    const out = await s.tools.call('variations', { project: 'film', element: 'The Harbour', direction: 'dusk', count: 2 });
    expect(out.results.map((r) => r.status)).toEqual(['failed', 'failed']);
    expect(out.results[0].error).toMatch(/planner down/);
  });
});

describe('script to film', () => {
  const SCREENPLAY = 'INT. FLAT - NIGHT\nDAN opens the door.\n\nEXT. STREET - DAY\nDAN runs.';
  const SHEET = { seconds: 8, landmarks: 'door at one end', views: [{ name: 'Wide', from: 'by the window' }], start: 'Dan at the door', beats: [{ view: 'Wide', action: 'Dan opens the door', looksAt: 'the door' }], against: 'it sticks', sound: 'creak', end: 'door open' };
  const laidOut = (studio) => {
    const layout = require('../utils/film/studio/layout');
    return layout.applyShotList(studio || emptyStudio(), { people: [{ name: 'Dan', aka: [] }], places: ['Flat'], scriptHash: '0', scenes: [{ n: 1, slug: 'INT. FLAT - NIGHT', place: 'Flat', time: 'Night', text: 'Dan opens the door.', people: ['Dan'], sheet: SHEET }] });
  };

  test('breaking down again keeps the words of a shot the director edited; an unedited shot takes the script\'s', async () => {
    const first = laidOut();
    const sh = first.scenes[0].shots[0];
    expect(sh.quote).toBe('Dan opens the door.');
    const edited = { ...first, scenes: first.scenes.map((sc) => ({ ...sc, shots: sc.shots.map((x) => ({ ...x, quote: 'Dan kicks the door in.', edited: true })) })) };
    expect(laidOut(edited).scenes[0].shots[0]).toMatchObject({ id: sh.id, quote: 'Dan kicks the door in.' });
    const plain = { ...first, scenes: first.scenes.map((sc) => ({ ...sc, shots: sc.shots.map((x) => ({ ...x, quote: 'stale' })) })) };
    expect(laidOut(plain).scenes[0].shots[0].quote).toBe('Dan opens the door.');
  });
  test('an idea is no screenplay, and the tool says so before spending', async () => {
    const s = setup();
    await expect(s.tools.call('shot_list', { project: 'film', script: 'A man loses his dog.' })).rejects.toThrow(/not a screenplay/);
    expect(s.client.reason).not.toHaveBeenCalled();
  });
  test('breaking down again needs the director to agree', async () => {
    const s = setup({ studio: laidOut() });
    await expect(s.tools.call('shot_list', { project: 'film', script: SCREENPLAY })).rejects.toThrow(/rebuilds the shot list[\s\S]*nothing made is deleted/);
    expect(s.client.reason).not.toHaveBeenCalled();
  });
  test('a screenplay replaces the earlier text, which stays as a version', async () => {
    const s = setup({ studio: { ...emptyStudio(), script: 'my idea' } });
    s.client.reason.mockImplementation(async () => ({ content: SCREENPLAY }));
    await s.tools.call('write_screenplay', { project: 'film', idea: 'my idea' });
    expect(s.film().script).toBe(SCREENPLAY);
    expect(s.film().brief.versions[0]).toMatchObject({ text: 'my idea', kind: 'script' });
  });
  test("the director's script is kept as they wrote it", async () => {
    const s = setup();
    await s.tools.call('set_script', { project: 'film', script: '  my own script\n' });
    expect(s.film().script).toBe('  my own script\n');
    expect(s.film().scriptAt).toBeGreaterThan(0);
  });
  test('scene views are edits of the place plate, and the first becomes the view plate', async () => {
    const film = laidOut();
    const place = film.elements.find((e) => e.name === 'Flat');
    place.versions = [{ id: 'p1', kind: 'plate', name: 'R1', status: 'picked', url: 'flat.png', at: 1 }];
    place.picked = 'p1';
    const s = setup({ studio: film });
    const out = await s.tools.call('scene_views', { project: 'film', scene_id: film.scenes[0].id });
    expect(out.results).toHaveLength(1);
    expect(s.seen.images[0].referenceImages).toEqual(['flat.png']);
    const view = s.film().elements.find((e) => e.viewOf === place.id);
    expect(view.picked).toBe(view.versions[0].id);
  });
  test('views wait for the place to have a plate', async () => {
    const film = laidOut();
    const s = setup({ studio: film });
    await expect(s.tools.call('scene_views', { project: 'film', scene_id: film.scenes[0].id })).rejects.toThrow(/Flat has no plate/);
  });
  test('cast by name draws exactly those, under those names', async () => {
    const s = setup();
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ assets: [{ type: 'location', name: 'The Harbour', prompt: 'a harbour' }, { type: 'prop', name: 'Oil Can', prompt: 'an oil can' }] }) }));
    const out = await s.tools.call('cast', { project: 'film', brief: 'x', names: ['The Harbour'] });
    expect(out.results).toHaveLength(1);
    expect(s.film().elements.map((e) => e.name)).toEqual(['The Harbour']);
  });
  test('cast by name refuses when the planner renames someone, after one corrective ask', async () => {
    const s = setup();
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ assets: [{ type: 'character', name: 'Keeper Morwen', facePrompt: 'x' }] }) }));
    await expect(s.tools.call('cast', { project: 'film', brief: 'x', names: ['Morwen'] })).rejects.toThrow(/left out Morwen/);
    expect(s.client.reason).toHaveBeenCalledTimes(2);
    expect(s.seen.images).toHaveLength(0);
  });
  test('a planned entry with no type the cast takes gets one corrective ask, then nothing is drawn', async () => {
    const s = setup();
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ assets: [{ type: 'vehicle', name: 'Oil Can', prompt: 'an oil can' }] }) }));
    await expect(s.tools.call('cast', { project: 'film', brief: 'x' })).rejects.toThrow(/gave Oil Can no type \(character, creature, location, prop\)/);
    expect(s.client.reason).toHaveBeenCalledTimes(2);
    expect(s.client.reason.mock.calls[1][0].prompt).toMatch(/Your last plan gave Oil Can no type the cast takes\. Give each one of these types: character, creature, location, prop\./);
    expect(s.seen.images).toHaveLength(0);
    expect(s.film().elements).toHaveLength(0);
  });
  test('a take stays where its source is', async () => {
    const film = laidOut();
    const s = setup({ studio: film });
    const shotId = film.scenes[0].shots[0].id;
    await s.tools.call('generate_video', { project: 'film', prompt: 'Walks', seconds: 6, quality: 'draft', shot_id: shotId });
    Object.assign(s.film().scenes[0].shots[0].takes.versions[0], { status: 'review', url: 'https://x/t.mp4', draft: { taskId: 'task-1', modelKey: 'seedance25', at: Date.now() } });
    await s.tools.call('finish', { project: 'film', name: 'T1' });
    await s.tools.call('generate_video', { project: 'film', prompt: 'Runs', seconds: 6, quality: 'draft', parent: 'T1' });
    expect(s.film().scenes[0].shots[0].takes.versions.map((v) => v.name)).toEqual(['T1', 'T2', 'T3']);
  });
  test('a shot whose text names someone no longer in Cast & World says so in the film\'s listing', async () => {
    const { newScene, newShot } = require('../utils/film/studio/model');
    const s = setup({ studio: { ...emptyStudio(), scenes: [{ ...newScene('One'), shots: [newShot({ title: 'One', motion: '{{el:el-gone}} waits.' })] }] } });
    const [shot] = (await s.tools.call('list_project', { project: 'film' })).shots;
    expect(shot.gone_from_cast_and_world).toMatch(/names \{\{el:el-gone\}\}, which is no longer in Cast & World/);
  });
  test('a tab\'s copy merges in: what each side has alone is in the film', async () => {
    const onServer = { id: 'v-t1', name: 'T1', kind: 'take', status: 'review', url: 'take.mp4', seconds: 8, at: 1 };
    const s = setup({ studio: { ...emptyStudio(), unplaced: { versions: [onServer], picked: null } } });
    const out = await s.tools.call('merge_film', { project: 'film', name: 'F', studio: { ...emptyStudio(), script: 'typed in the tab' } });
    expect(s.film().script).toBe('typed in the tab');
    expect(s.film().unplaced.versions.map((v) => v.name)).toEqual(['T1']);
    expect(out.names).toEqual({ 'v-t1': 'T1' });
  });
});

describe('the length the director asked for', () => {
  const SCRIPT2 = 'INT. FLAT - NIGHT\nDAN opens the door.\n\nEXT. STREET - DAY\nDAN runs.';
  const sheet = (seconds) => ({ seconds, landmarks: 'door at one end', views: [{ name: 'Wide', from: 'by the window' }], targets: ['the door'], start: 'Dan at the door', beats: [{ turn: 1, view: 'Wide', seconds, size: 'Wide', move: 'Static', who: ['Dan'], action: 'Dan opens the door', looksAt: 'the door' }], against: '', sound: 'creak', end: 'door open' });
  // each scene's answers in turn; scenes in different places are blocked side by side
  const planner = (s, flat, street) => s.client.reason.mockImplementation(async ({ prompt }) => {
    if (/THE SCENE TO READ/.test(prompt)) return { content: JSON.stringify({ objective: 'Dan gets out', obstacle: '', outcome: 'he is out', landmarks: 'door at one end', start: 'Dan at the door', turns: [{ does: 'Dan opens the door', staging: 'at the door' }], end: 'door open' }) };
    if (/THE SCENE TO COVER — INT\. FLAT/.test(prompt)) return { content: JSON.stringify(sheet(flat.shift())) };
    if (/THE SCENE TO COVER/.test(prompt)) return { content: JSON.stringify(sheet(street.shift())) };
    return { content: JSON.stringify({ people: [{ name: 'DAN', aka: [] }] }) };
  });
  const sheetAsks = (s, place = '') => s.client.reason.mock.calls.filter(([a]) => new RegExp(`THE SCENE TO COVER — ${place}`).test(a.prompt));
  test('a length past a take is capped at 30 s, and the answer says so', async () => {
    const s = setup();
    planner(s, [30], [30]);
    const out = await s.tools.call('shot_list', { project: 'film', script: SCRIPT2, seconds: 40 });
    expect(sheetAsks(s)[0][0].prompt).toMatch(/asked for 30 s for this scene/);
    expect(out.scenes.map((sc) => sc.shots[0].seconds)).toEqual([30, 30]);
    expect(out.seconds_changed).toMatch(/You asked for 40 s a shot; .*so each aims at 30 s/);
  });
  test('a scene off the length by more than a fifth gets one corrective ask, then the difference is said', async () => {
    const s = setup();
    planner(s, [12, 12], [18]);
    const out = await s.tools.call('shot_list', { project: 'film', script: SCRIPT2, seconds: 20 });
    expect(sheetAsks(s)).toHaveLength(3);
    expect(sheetAsks(s, 'INT. FLAT')[1][0].prompt).toMatch(/Your last answer ran 12 s; the director asked for 20 s/);
    expect(out.scenes.map((sc) => sc.shots[0].seconds)).toEqual([12, 18]);
    expect(out.seconds_changed).toBe('Shot 1 runs 12 s, not 20 s.');
  });
  test('a script that ends on a line break is kept so, and its shots are of that script', async () => {
    const { shotListFresh } = require('../utils/film/studio/model');
    const s = setup();
    planner(s, [20], [20]);
    await s.tools.call('shot_list', { project: 'film', script: `${SCRIPT2}\n`, seconds: 20 });
    expect(s.film().script).toBe(`${SCRIPT2}\n`);
    expect(shotListFresh(s.film())).toBe(true);
  });
  test('within a fifth of the length, nothing is re-asked or said', async () => {
    const s = setup();
    planner(s, [16], [24]);
    const out = await s.tools.call('shot_list', { project: 'film', script: SCRIPT2, seconds: 20 });
    expect(sheetAsks(s)).toHaveLength(2);
    expect(out.seconds_changed).toBeUndefined();
  });
});

describe('the cut uses the picked take, and says the order', () => {
  const { newScene, newShot } = require('../utils/film/studio/model');
  test('a picked take wins over a newer one, and the answer lists it', async () => {
    const take = (id, name, at, status) => ({ id, name, kind: 'take', status, url: `https://x/${name}.mp4`, at });
    const one = { ...newShot({ title: 'Kite' }), takes: { versions: [take('v3', 'T3', 1, 'picked'), take('v5', 'T5', 2, 'review')], picked: 'v3' } };
    const two = { ...newShot({ title: 'Tree' }), takes: { versions: [take('v6', 'T6', 3, 'review')], picked: null } };
    const s = setup({ studio: { ...emptyStudio(), scenes: [{ ...newScene('Farm'), shots: [one, two] }] } });
    const out = await s.tools.call('assemble', { project: 'film' });
    expect(s.seen.stitch.shots).toEqual(['https://x/T3.mp4', 'https://x/T6.mp4']);
    expect(out.order).toEqual([{ shot: '010', take: 'T3', picked: true }, { shot: '020', take: 'T6', picked: false }]);
  });
});

describe('names typed the way they are written', () => {
  const { newElement } = require('../utils/film/studio/model');
  const { citeNumbers } = require('../utils/film/tools');
  const withKite = () => ({ ...emptyStudio(), elements: [{ ...newElement({ kind: 'prop', name: 'The Kite' }), versions: [{ id: 'k1', kind: 'plate', name: 'R1', status: 'picked', url: 'kite.png', at: 1 }], picked: 'k1' }] });
  test('@The-Kite, @The–Kite and @the-kite are the kite', async () => {
    const s = setup({ studio: withKite() });
    for (const word of ['@The-Kite', '@The–Kite', '@the-kite']) {
      // eslint-disable-next-line no-await-in-loop
      expect((await s.tools.call('read_result', { project: 'film', name: word })).name).toBe('R1');
    }
    expect(citeNumbers('A @The–Kite in the sky', () => ({ id: 'k1', name: 'R1' }), { images: [{ id: 'k1' }] })).toBe('A @Image1 in the sky');
  });
  test('an unknown name lists the names that work', async () => {
    const s = setup({ studio: withKite() });
    await expect(s.tools.call('read_result', { project: 'film', name: '@Kyte' })).rejects.toThrow('The film has: R1; and by name: @The-Kite.');
  });
});

describe('cast names the props still without a plate', () => {
  const { newElement } = require('../utils/film/studio/model');
  test('a prop in Cast & World with no plate is in the answer', async () => {
    const s = setup({ studio: { ...emptyStudio(), script: 'x', elements: [{ ...newElement({ kind: 'prop', name: 'Tractor Cab' }) }] } });
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ assets: [{ type: 'location', name: 'The Farm', prompt: 'a farm' }] }) }));
    const out = await s.tools.call('cast', { project: 'film', names: ['The Farm'] });
    expect(out.unplated).toEqual(['Tractor Cab']);
  });
});
