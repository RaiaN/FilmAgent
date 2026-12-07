/**
 * @jest-environment node
 */
// STORYBOARD AND PREVIZ are Canvas's own steps as agent tools: the count asked for is the count drawn
// or a visible failure, a place's plate joins the sheet, and a schematic stays a diagram with its plan.
const { createFilmTools } = require('../utils/film/tools');
const { applyDeployModels, MODEL_ENV_VARS } = require('../utils/film/suiteConfig');
const { emptyStudio } = require('../utils/film/studio/model');

jest.mock('../utils/film/skills', () => ({
  ...jest.requireActual('../utils/film/skills'),
  requireSkillLine: async () => 'spec',
}));

applyDeployModels(Object.fromEntries(Object.keys(MODEL_ENV_VARS).map((k) => [k, `test-${k}`])));

const SCRIPT = 'Morwen opens the door. The sea is gone. She steps out.';
const QUOTES = ['Morwen opens the door.', 'The sea is gone.', 'She steps out.'];
const moment = (quote, i) => ({ title: `Beat ${i + 1}`, turn: 'the turn', figures: [], intExt: 'EXT', place: 'Harbour', seconds: 6, quote, body: `A still of beat ${i + 1}`, motion: quote, audio: '', expression: '' });
const PLAN = { scene: 'A dock', set: [{ name: 'Dock', where: 'north' }], actors: [{ name: 'Morwen', start: 'south' }], shots: [{ camera: { from: 'east', framing: 'wide', move: 'static' }, action: 'Morwen walks north', seconds: 6 }] };

const setup = ({ moments = [QUOTES], plan = PLAN, studio = emptyStudio() } = {}) => {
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
      if (route === '/api/film/scene-frames' && body?.plan) return { url: 'plan.png', width: 1600, height: 1000 };
      if (route === '/api/film/scene-frames' && body?.blockout) return { url: 'blockout.mp4', seconds: body.scene.seconds - 0.5 };
      if (route === '/api/film/scene-frames') return { frames: [{ camera: 'cam1', order: 1, phase: 'start', url: 'f0.png' }, { camera: 'cam1', order: 1, phase: 'end', url: 'f1.png' }] };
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
      return { content: JSON.stringify(plan) };
    }),
    generateImage: jest.fn(async (req) => { seen.images.push(req); return { url: 'x', cacheUrl: 'sheet.png' }; }),
    startVideo: jest.fn(async (req) => { seen.startVideo.push(req); return { taskId: 'task-1' }; }),
  };
  const tools = createFilmTools({ api, client, probe: async () => ({ type: 'image' }), skills: async () => [], sleep: async () => {} });
  return { tools, client, seen, lib, film: () => cloud.get('film').project.studio };
};

describe('storyboard', () => {
  test('N panels land as one sheet with each panel, in the Library', async () => {
    const s = setup();
    const out = await s.tools.call('storyboard', { project: 'film', script: SCRIPT, panels: 3 });
    expect(out).toMatchObject({ name: 'R1', status: 'review', tags: ['storyboard'] });
    expect(out.panels.map((p) => p.panel)).toEqual([1, 2, 3]);
    expect(s.seen.images).toHaveLength(1);
    expect(s.seen.images[0].prompt).toMatch(/grid of 3 numbered panels/);
    expect(s.seen.note).toMatch(/exactly 3 moments/);
    expect(s.lib).toHaveLength(1);
    const { panels } = await s.tools.call('read_result', { project: 'film', name: 'R1' });
    expect(panels[2].motion).toBeTruthy();
  });

  test('the wrong count gets one corrective ask', async () => {
    const s = setup({ moments: [QUOTES.slice(0, 2), QUOTES] });
    const out = await s.tools.call('storyboard', { project: 'film', script: SCRIPT, panels: 3 });
    expect(s.seen.moments).toBe(2);
    expect(s.seen.note).toMatch(/2 moments came back, not the 3 asked for/);
    expect(out.status).toBe('review');
  });

  test('a count it can\'t reach is a failure, and nothing is cut to fit', async () => {
    const s = setup({ moments: [QUOTES, QUOTES] });
    const out = await s.tools.call('storyboard', { project: 'film', script: SCRIPT, panels: 2 });
    expect(out.status).toBe('failed');
    expect(out.error).toMatch(/3 key moments, not the 2/);
    expect(s.seen.images).toHaveLength(0);
  });

  test('the whole board is one planner call', async () => {
    const s = setup();
    await s.tools.call('storyboard', { project: 'film', script: SCRIPT, panels: 3 });
    expect(s.client.reason).toHaveBeenCalledTimes(1);
  });

  test('a place with a plate in the film sits on the sheet', async () => {
    const studio = { ...emptyStudio(), elements: [{ id: 'e1', kind: 'location', name: 'Harbour', desc: '', picked: 'p1', versions: [{ id: 'p1', kind: 'plate', name: 'R1', status: 'picked', url: 'harbour.png', at: 1 }] }] };
    const s = setup({ studio });
    await s.tools.call('storyboard', { project: 'film', script: SCRIPT });
    expect(s.seen.images[0].referenceImages).toEqual(['harbour.png']);
  });

  test('no script anywhere is refused before anything runs', async () => {
    const s = setup();
    await expect(s.tools.call('storyboard', { project: 'film' })).rejects.toThrow(/no script/);
    expect(s.client.reason).not.toHaveBeenCalled();
  });
});

// A film with its shots gets one board for each: the shot's own words as panels, drawn from its
// plates, each board written after the one before it.
describe("a shot's board", () => {
  const WORDS = ['Dan opens the door. The sea is gone.', 'Dan runs along the wall. He stops.'];
  const SHEET = { seconds: 8, landmarks: 'door at one end', views: [{ name: 'Wide', from: 'by the window' }], start: 'Dan at the door', beats: [{ view: 'Wide', action: 'Dan opens the door', looksAt: 'the door' }], against: 'it sticks', sound: 'creak', end: 'door open' };
  const plate = (n, url) => ({ picked: `p${n}`, versions: [{ id: `p${n}`, kind: 'plate', name: `R${n}`, status: 'picked', url, at: n }] });
  const PLATES = { Dan: plate(1, 'dan.png'), Flat: plate(2, 'flat.png'), Street: plate(3, 'street.png') };
  const filmOf = () => {
    const layout = require('../utils/film/studio/layout');
    const laid = layout.applyShotList({ ...emptyStudio(), script: `INT. FLAT - NIGHT\n${WORDS[0]}\n\nEXT. STREET - DAY\n${WORDS[1]}` }, { people: [{ name: 'Dan', aka: [] }], places: ['Flat', 'Street'], scriptHash: '0', scenes: [
      { n: 1, slug: 'INT. FLAT - NIGHT', place: 'Flat', time: 'Night', text: WORDS[0], people: ['Dan'], sheet: SHEET },
      { n: 2, slug: 'EXT. STREET - DAY', place: 'Street', time: 'Day', text: WORDS[1], people: ['Dan'], sheet: SHEET },
    ] });
    return { ...laid, names: { R: 3 }, elements: laid.elements.map((e) => ({ ...e, ...(PLATES[e.name] || {}) })) };
  };
  const panel = (quote, figures, body) => ({ quote, action: `Dan acts: ${quote}`, figures, body });
  // a panel that holds the frame of the one before it
  const held = (p) => ({ ...p, holds: true });
  // [Image 1] is Dan and [Image 2] the shot's own place: the order a board's plates are given in.
  const FIRST = { carries: '', jump: false, panels: [panel('Dan opens the door.', [1, 2], 'Dan in [Image 1] opens the door of [Image 2]'), held(panel('The sea is gone.', [1], 'Dan in [Image 1] stares at dry sand'))] };
  const SECOND = { carries: 'Dan in [Image 1], out of breath', jump: false, panels: [panel('Dan runs along the wall.', [1, 2], 'Dan in [Image 1] runs along the wall of [Image 2]'), held(panel('He stops.', [1], 'Dan in [Image 1] stands still'))] };
  const boards = (...list) => {
    const s = setup({ studio: filmOf() });
    const asked = [];
    s.client.reason.mockImplementation(async (req) => { asked.push(req); return { content: JSON.stringify(list[Math.min(asked.length, list.length) - 1]) }; });
    return { ...s, asked };
  };

  test('every shot gets its board, in the film\'s order, with its number and its panels', async () => {
    const s = boards(FIRST, SECOND);
    const out = await s.tools.call('storyboard', { project: 'film' });
    expect(out.stopped).toBeUndefined();
    expect(out.boards.map((b) => [b.name, b.shot, b.panels, b.status])).toEqual([['R4', '010', 2, 'review'], ['R5', '020', 2, 'review']]);
    expect(s.asked).toHaveLength(2);
    expect(s.asked.map((a) => a.images)).toEqual([['dan.png', 'flat.png'], ['dan.png', 'street.png']]);
    WORDS.forEach((w, i) => expect(s.asked[i].prompt).toContain(w));
    // each panel's action is its caption on the sheet
    const sheet = s.seen.images.find((i) => i.prompt.includes('opens the door of'));
    expect(sheet.prompt).toContain('Its caption: "Dan acts: Dan opens the door."');
    expect(sheet.prompt).toContain('Its caption: "Dan acts: The sea is gone."');
    // every panel is the screen's frame, and a panel that holds is drawn as the one before it, a moment later
    expect(sheet.prompt).toContain('the same wide 16:9 rectangle');
    expect(sheet.prompt).toContain('Panel 2 keeps the frame of panel 1, a moment later: Dan in [Image 1] stares at dry sand');
    // a sheet is drawn from the plates its panels use
    expect(s.seen.images.map((i) => i.referenceImages).sort()).toEqual([['dan.png', 'flat.png'], ['dan.png', 'street.png']]);
    const { panels } = await s.tools.call('read_result', { project: 'film', name: 'R4' });
    expect(panels).toEqual([
      { quote: 'Dan opens the door.', action: 'Dan acts: Dan opens the door.', body: 'Dan in @R1 opens the door of @R2', refs: ['R1', 'R2'] },
      { holds: true, quote: 'The sea is gone.', action: 'Dan acts: The sea is gone.', body: 'Dan in @R1 stares at dry sand', refs: ['R1'] },
    ]);
  });

  test('a board is written from the last panel of the one before, and says what it picks up', async () => {
    const s = boards(FIRST, SECOND);
    const out = await s.tools.call('storyboard', { project: 'film' });
    expect(s.asked[1].prompt).toContain('Dan in Dan stares at dry sand');
    expect(s.asked[0].prompt).not.toContain('stares at dry sand');
    expect(out.boards[0].follows).toBeUndefined();
    expect(out.boards[1]).toMatchObject({ follows: ['R1'], carries: 'Dan in @R1, out of breath' });
    expect(out.boards[1].jump).toBeUndefined();
  });

  test('a first frame with nobody the shot before ended on is asked for once more; a jump is said', async () => {
    const empty = { ...SECOND, panels: [panel('Dan runs along the wall.', [2], 'The wall of [Image 2], nobody on it'), panel('He stops.', [1], 'Dan in [Image 1] stands still'), held(panel('', [1], 'Dan in [Image 1], still there'))] };
    const s = boards(FIRST, empty, { ...empty, jump: true });
    const out = await s.tools.call('storyboard', { project: 'film' });
    expect(s.asked).toHaveLength(3);
    expect(s.asked[2].prompt).toContain('[Image 1]');
    expect(out.boards[1]).toMatchObject({ shot: '020', jump: true });
    expect(out.boards[1].follows).toBeUndefined();
  });

  test('a board that leaves words out stops the film there: the boards before it are drawn', async () => {
    const short = { ...SECOND, panels: [SECOND.panels[0], panel('Dan runs along the wall.', [1], 'again')] };
    const s = boards(FIRST, short);
    const out = await s.tools.call('storyboard', { project: 'film' });
    expect(s.asked).toHaveLength(3);
    expect(s.asked[2].prompt).toContain('he stops');
    expect(out.boards.map((b) => b.shot)).toEqual(['010']);
    expect(out.stopped).toMatch(/^Shot 020: /);
    expect(s.seen.images).toHaveLength(1);
  });

  test('one shot is drawn again with the director\'s note, towards the board the next shot has', async () => {
    const s = boards(FIRST, SECOND, FIRST);
    await s.tools.call('storyboard', { project: 'film' });
    const out = await s.tools.call('storyboard', { project: 'film', shot: '10', note: 'He is afraid of the door' });
    expect(out.boards.map((b) => [b.name, b.shot])).toEqual([['R6', '010']]);
    expect(s.asked).toHaveLength(3);
    expect(s.asked[2].prompt).toContain('He is afraid of the door');
    expect(s.asked[2].prompt).toContain('Dan in Dan runs along the wall of Street');
  });

  test('an edit of a board is that shot\'s board: its number, its panels, what it picks up from', async () => {
    const s = boards(FIRST, SECOND);
    await s.tools.call('storyboard', { project: 'film' });
    const out = await s.tools.call('edit_image', { project: 'film', source: 'R5', instruction: 'He is running from something' });
    expect(out).toMatchObject({ name: 'R6', shot: '020', tags: ['storyboard'], status: 'review' });
    const before = await s.tools.call('read_result', { project: 'film', name: 'R5' });
    const after = await s.tools.call('read_result', { project: 'film', name: 'R6' });
    expect(after.panels).toEqual(before.panels);
    const { results } = await s.tools.call('results', { project: 'film' });
    expect(results.find((r) => r.name === 'R6')).toMatchObject({ shot: '020', panels: 2 });
    const edited = s.film().unplaced.versions.find((v) => v.name === 'R6');
    expect(edited).toMatchObject({ follows: ['R1'], carries: 'Dan in @R1, out of breath', parent: s.film().unplaced.versions.find((v) => v.name === 'R5').id });
    expect(edited.prompt).toContain('He is running from something');
    // a plate's edit is no board
    const plate = await s.tools.call('edit_image', { project: 'film', source: 'R1', instruction: 'older' });
    expect(plate.tags || []).not.toContain('storyboard');
    expect((await s.tools.call('read_result', { project: 'film', name: plate.name })).panels).toBeUndefined();
  });
  test('what does not belong to a shot\'s board is refused before anything runs', async () => {
    const s = boards(FIRST);
    await expect(s.tools.call('storyboard', { project: 'film', shot: '010', panels: 3 })).rejects.toThrow(/leave panels out/);
    await expect(s.tools.call('storyboard', { project: 'film', shot: '010', refs: ['R1'] })).rejects.toThrow(/leave refs out/);
    await expect(s.tools.call('storyboard', { project: 'film', shot: '070' })).rejects.toThrow(/Shot 070 is not in the shot list[\s\S]*010, 020/);
    expect(s.asked).toHaveLength(0);
  });

  test('someone with no plate is named with the board', async () => {
    const studio = filmOf();
    const s = setup({ studio: { ...studio, elements: studio.elements.map((e) => (e.name === 'Dan' ? { ...e, picked: null, versions: [] } : e)) } });
    const board = { carries: '', jump: false, panels: [panel('Dan opens the door.', [1], 'A man opens the door of [Image 1]'), held(panel('The sea is gone.', [], 'Dry sand to the horizon'))] };
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify(board) }));
    const out = await s.tools.call('storyboard', { project: 'film', shot: '010' });
    expect(out.boards[0]).toMatchObject({ shot: '010', no_plate: ['Dan'] });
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
  test('a rewrite that drops a citation gets one more ask, then the prompt stays', async () => {
    const s = setup();
    await withPicture(s);
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ action: 'Someone walks', audio: '' }) }));
    await expect(s.tools.call('enhance_prompt', { project: 'film', prompt: '@R1 walks', refs: ['R1'] })).rejects.toThrow(/dropped @R1/);
    expect(s.client.reason).toHaveBeenCalledTimes(2);
  });
  test('a written prompt keeps the words the brief quotes', async () => {
    const s = setup();
    await withPicture(s);
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ action: '[Image 1] says hello', audio: '' }) }));
    await expect(s.tools.call('write_prompt', { project: 'film', for: 'video', brief: '@R1 says "the sea is gone"', refs: ['R1'] })).rejects.toThrow(/dropped "the sea is gone"/);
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
    expect(out).toEqual({ prompt: 'A portrait of @R1 at dawn', model: 'seedreamPro' });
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
  test('Premium renders a 4K final, as a MOV', async () => {
    const s = setup();
    const out = await s.tools.call('generate_video', { ...ask, model: 'seedance25Premium', resolution: '4K' });
    expect(out.res).toBe('4K');
    expect(s.seen.startVideo[0]).toMatchObject({ resolution: '4K', outputFormat: 'mov' });
  });
  test('2.5 refuses 4K before anything renders', async () => {
    const s = setup();
    await expect(s.tools.call('generate_video', { ...ask, model: 'seedance25', resolution: '4K' })).rejects.toThrow(/at 1080p, not 4K/);
    expect(s.client.startVideo).not.toHaveBeenCalled();
  });
  test('going on from a frame keeps the shot and shape, with the frame cited and referenced', () => {
    const { barFromFrame, requestOf } = require('../utils/film/studio/bar');
    const film = emptyStudio();
    const bar = barFromFrame(film, { at: 'take', sceneId: 'a', shotId: 'b' }, { model: 'seedance25', seconds: 6, ratio: '9:16' }, 'R9');
    expect(bar).toMatchObject({ shotId: 'b', sceneId: 'a', text: '@R9 ', refs: ['R9'], seconds: 6, ratio: '9:16' });
    expect(requestOf(film, { ...bar, text: '@R9 she runs' }).args).toMatchObject({ refs: ['R9'], shot_id: 'b' });
  });
  test('moving the bar off Premium brings 4K back to 1080p', () => {
    const { barOnModel, emptyBar, requestOf } = require('../utils/film/studio/bar');
    const bar = { ...emptyBar(emptyStudio()), model: 'seedance25Premium', quality: 'final', resolution: '4K', text: 'x' };
    expect(requestOf(emptyStudio(), bar).args.resolution).toBe('4K');
    expect(barOnModel(bar, 'seedance25').resolution).toBe('1080p');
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

describe('previz from a scene layout', () => {
  const SCENE = require('../tools/scene_test/scenes/a_one_walk.json');
  const FULL = 'Shot 1 (8 s): the red figure walks from left of frame to the blue car at right; the green tree and the white building stand behind. Silent grey blockout.';
  // the shared video writer answers in JSON
  const say = (action) => ({ content: JSON.stringify({ action, audio: '', dropped: [], toCamera: [] }) });
  test("previz renders on the film's video model", async () => {
    const { applyFilmModels } = require('../utils/film/suiteConfig');
    const s = setup();
    s.client.reason.mockImplementation(async () => say(FULL));
    applyFilmModels({ video: 'seedance25Premium' });
    try {
      await s.tools.call('previz_video', { project: 'film', scene: SCENE });
    } finally { applyFilmModels({}); }
    expect(s.seen.startVideo[0].model).toBe('test-seedance25Premium');
    expect((await s.tools.call('read_result', { project: 'film', name: 'T1' })).model).toBe('seedance25Premium');
  });
  test('a film whose video model has no draft mode gets no previz, and no other model renders it', async () => {
    const { applyFilmModels } = require('../utils/film/suiteConfig');
    const s = setup();
    applyFilmModels({ video: 'seedance' });
    try {
      await expect(s.tools.call('previz_video', { project: 'film', scene: SCENE })).rejects.toThrow(/Seedance 2\.0 has no draft mode[\s\S]*Video models that draft: Seedance 2\.5/);
    } finally { applyFilmModels({}); }
    expect(s.client.reason).not.toHaveBeenCalled();
    expect(s.seen.startVideo).toHaveLength(0);
  });
  test('a quoted run in a layout is a fact, not a spoken line: it is never asked for as dialogue', async () => {
    const s = setup();
    s.client.reason.mockImplementation(async () => say(FULL));
    const quoted = { ...SCENE, elements: SCENE.elements.map((e) => (e.id === 'mara' ? { ...e, moves: [{ ...e.moves[0], action: 'walks to the car marked "for sale today" and stops' }] } : e)) };
    await s.tools.call('previz_video', { project: 'film', scene: quoted, dry_run: true });
    expect(s.client.reason).toHaveBeenCalledTimes(1);
    expect(s.client.reason.mock.calls[0][0].prompt).toContain('"for sale today"');
  });
  test('the scene is kept as a plan, and the draft goes out silent at 480p with its blockout video', async () => {
    const s = setup();
    s.client.reason.mockImplementation(async () => say(FULL));
    const out = await s.tools.call('previz_video', { project: 'film', scene: SCENE });
    expect(out).toMatchObject({ name: 'T1', status: 'running', scene: 'P1', blockout: true });
    expect(out.prompt).toMatch(/^@Video1 is a coarse blockout of this scene[\s\S]*Shot 1 \(8 s\)/);
    // the computed facts rule the writer; they are not carried as a director's wording
    expect(s.client.reason.mock.calls[0][0].systemPrompt).toMatch(/shot facts are computed from a layout/);
    expect(s.client.reason.mock.calls[0][0].systemPrompt).not.toMatch(/director's text is the MATERIAL/);
    const req = s.seen.startVideo[0];
    expect(JSON.stringify(req)).toMatch(/480p/);
    expect(req.generateAudio).toBe(false);
    expect(req.content.filter((c) => c.type === 'video_url')).toEqual([{ type: 'video_url', video_url: { url: expect.stringMatching(/^asset:\/\/asset-/) }, role: 'reference_video' }]);
    expect(req.content.some((c) => c.type === 'image_url')).toBe(false);
    expect((await s.tools.call('read_result', { project: 'film', name: 'T1' })).parent).toBe('P1');
  });
  test('a prompt that leaves out a subject gets one more ask, then nothing renders', async () => {
    const s = setup();
    s.client.reason.mockImplementation(async () => say('Shot 1 (8 s): the red figure walks; the green tree and the white building behind.'));
    await expect(s.tools.call('previz_video', { project: 'film', scene: SCENE })).rejects.toThrow(/left out the blue car/);
    expect(s.client.reason).toHaveBeenCalledTimes(2);
    expect(s.seen.startVideo).toHaveLength(0);
  });
  test('FilmJam keeps each layout as a plan, a changed one hanging from the one before', async () => {
    const s = setup();
    s.client.reason.mockImplementation(async () => say(FULL));
    expect(await s.tools.call('save_scene', { project: 'film', scene: SCENE })).toEqual({ name: 'P1', shot: '010' });
    expect(await s.tools.call('save_scene', { project: 'film', scene: SCENE, from: 'P1' })).toEqual({ name: 'P2', shot: '010' });
    const { results } = await s.tools.call('results', { project: 'film' });
    expect(results.find((r) => r.name === 'P2')).toMatchObject({ parent: 'P1', type: 'plan', url: 'plan.png', scene: { ratio: '16:9' } });
    const out = await s.tools.call('previz_video', { project: 'film', plan: 'P2' });
    expect(out).toMatchObject({ scene: 'P2', blockout: true });
    await expect(s.tools.call('save_scene', { project: 'film', scene: { elements: [] } })).rejects.toThrow(/no camera/);
  });
  test('a prompt without its shot heading gets one more ask', async () => {
    const s = setup();
    s.client.reason.mockImplementationOnce(async () => say(FULL.replace('(8 s)', '(S 8)'))).mockImplementation(async () => say(FULL));
    await s.tools.call('previz_video', { project: 'film', scene: SCENE });
    expect(s.client.reason).toHaveBeenCalledTimes(2);
    expect(s.client.reason.mock.calls[1][0].prompt).toMatch(/the heading "Shot 1 \(8 s\)"/);
  });
  test('a scene duration is the take duration, its shots sharing it in cut order', async () => {
    const s = setup();
    const two = { ...SCENE, seconds: 12, elements: [...SCENE.elements, { id: 'cam2', type: 'camera', name: 'Camera 2', x: 2, y: -2, facing: 0, lens: 50, order: 2 }] };
    s.client.reason.mockImplementation(async () => say('Shot 1 (6 s): the red figure walks from left of frame to the blue car at right; the green tree and the white building stand behind. Cut to Shot 2 (6 s): the red figure at the blue car, the white building behind.'));
    const out = await s.tools.call('previz_video', { project: 'film', scene: two, dry_run: true });
    expect(out.prompt).toMatch(/Shot 1 \(6 s\)[\s\S]*Shot 2 \(6 s\)/);
    await expect(s.tools.call('previz_video', { project: 'film', scene: { ...two, seconds: 40 } })).rejects.toThrow(/duration must be 5–30 s/);
  });
  test('a prompt written with the blockout renders only with it', async () => {
    const s = setup();
    s.client.reason.mockImplementation(async () => say(FULL));
    const { prompt } = await s.tools.call('previz_video', { project: 'film', scene: SCENE, dry_run: true });
    await expect(s.tools.call('previz_video', { project: 'film', scene: SCENE, blockout: false, prompt })).rejects.toThrow(/cites the blockout video/);
    await s.tools.call('previz_video', { project: 'film', scene: SCENE, prompt });
    expect(s.seen.startVideo[0].content[0].text).toContain(prompt);
  });
  test('a bad scene is refused before anything runs', async () => {
    const s = setup();
    await expect(s.tools.call('previz_video', { project: 'film', scene: { elements: [] } })).rejects.toThrow(/no camera/);
    expect(s.client.reason).not.toHaveBeenCalled();
  });
  test('only people and objects take a plate', async () => {
    const s = setup();
    const bad = { ...SCENE, elements: SCENE.elements.map((e) => (e.id === 'cam1' ? { ...e, plate: 'R1' } : e)) };
    await expect(s.tools.call('save_scene', { project: 'film', scene: bad })).rejects.toThrow(/only people and objects take a plate/);
  });
});

describe('the look pass: a previz take becomes its plates', () => {
  const SCENE = require('../tools/scene_test/scenes/a_one_walk.json');
  const plated = (plates) => ({ ...SCENE, elements: SCENE.elements.map((e) => (plates[e.id] ? { ...e, plate: plates[e.id] } : e)) });
  const film = (scene) => {
    const plan = { id: 'v-p1', name: 'P1', kind: 'plan', status: 'review', url: 'plan.png', scene, at: 1 };
    const take = { id: 'v-t1', name: 'T1', kind: 'take', status: 'review', url: 'take.mp4', seconds: 8, parent: 'v-p1', tags: ['previz'], at: 2 };
    const face = { id: 'v-r1', name: 'R1', kind: 'plate', status: 'kept', url: 'mara.png', assetId: 'asset-mara', label: 'Mara', at: 3 };
    const car = { id: 'v-r2', name: 'R2', kind: 'plate', status: 'kept', url: 'car.png', assetId: 'asset-car', label: 'Blue car', at: 4 };
    return { ...emptyStudio(), unplaced: { versions: [plan, take, face, car], picked: null } };
  };
  const edit = (action) => ({ content: JSON.stringify({ action, audio: '' }) });
  test('each plated shape is cited by its plate, the rest by name, and it renders as a 1080p edit of the take', async () => {
    const s = setup({ studio: film(plated({ mara: 'R1', car: 'R2' })) });
    s.client.reason.mockImplementation(async () => edit('Edit @video1: replace the red figure with the woman in [Image 1] and the blue car with the car in [Image 2]; the white building and the green tree become real. Keep every path, camera move and cut.'));
    const out = await s.tools.call('look_pass', { project: 'film', source: 'T1' });
    expect(out).toMatchObject({ plan: 'P1', refs: ['R1', 'R2'], status: 'running' });
    expect(out.prompt).toMatch(/@T1[\s\S]*@R1[\s\S]*@R2/);
    const brief = s.client.reason.mock.calls[0][0].prompt;
    expect(brief).toMatch(/Replace the red figure with Mara, as in @?(Image ?1|\[Image 1\])/i);
    expect(brief).toMatch(/The white shape is Building\./);
    expect(brief).toMatch(/The green tree is Tree\./);
    const req = s.seen.startVideo[0];
    expect(JSON.stringify(req)).toMatch(/1080p/);
    expect(req.content.filter((c) => c.type === 'video_url')).toHaveLength(1);
  });
  test('the board\'s plates count over the layout\'s, and an empty one drops it', async () => {
    const s = setup({ studio: film(plated({ mara: 'R1', car: 'R2' })) });
    s.client.reason.mockImplementation(async () => edit('Edit @video1: replace the red figure with the woman in [Image 1]; keep every path, camera move and cut.'));
    const out = await s.tools.call('look_pass', { project: 'film', source: 'T1', plates: { car: '' }, dry_run: true });
    expect(out.refs).toEqual(['R1']);
    expect(s.client.reason.mock.calls[0][0].prompt).toMatch(/The blue car is Car\./);
    expect(s.seen.startVideo).toHaveLength(0);
  });
  test('looks are given by a shape\'s name as the chat lists them, and a name the layout does not hold is refused', async () => {
    const s = setup({ studio: film(plated({ mara: 'R1', car: 'R2' })) });
    s.client.reason.mockImplementation(async () => edit('Edit @video1: replace the red figure with the woman in [Image 1]; keep every path, camera move and cut.'));
    const out = await s.tools.call('look_pass', { project: 'film', source: 'T1', plates: { Mara: '@R1', car: '' }, dry_run: true });
    expect(out.refs).toEqual(['R1']);
    await expect(s.tools.call('look_pass', { project: 'film', source: 'T1', plates: { Zed: 'R1' }, dry_run: true })).rejects.toThrow(/Nothing in P\d+ is called Zed/);
  });
  test('a written prompt that drops a plate or its colour renders nothing', async () => {
    const s = setup({ studio: film(plated({ mara: 'R1', car: 'R2' })) });
    s.client.reason.mockImplementation(async () => edit('Edit @video1: replace the red figure with [Image 1] and the car with [Image 2]; keep every path.'));
    await expect(s.tools.call('look_pass', { project: 'film', source: 'T1' })).rejects.toThrow(/left out blue/);
    expect(s.seen.startVideo).toHaveLength(0);
  });
  test('no plates, or a take not made from a layout, is refused before anything runs', async () => {
    const s = setup({ studio: film(SCENE) });
    await expect(s.tools.call('look_pass', { project: 'film', source: 'T1' })).rejects.toThrow(/has a plate/);
    await expect(s.tools.call('look_pass', { project: 'film', source: 'T1', plates: { mara: 'P1' } })).rejects.toThrow(/a plan, not a picture/);
    const t = setup({ studio: { ...emptyStudio(), unplaced: { versions: [{ id: 'v-t1', name: 'T1', kind: 'take', status: 'review', url: 'x.mp4', seconds: 8, at: 1 }], picked: null } } });
    await expect(t.tools.call('look_pass', { project: 'film', source: 'T1' })).rejects.toThrow(/not a previz from a FilmJam layout/);
    expect(s.client.reason).not.toHaveBeenCalled();
  });
});

describe('layout: a blocked scene staged on FilmJam from its sheet', () => {
  const { newElement, newScene, newShot } = require('../utils/film/studio/model');
  const film = () => {
    const ines = { ...newElement({ kind: 'character', name: 'Ines', desc: 'a girl in a yellow coat' }), id: 'el-ines', versions: [{ id: 'v-ines', name: 'R1', kind: 'plate', status: 'kept', url: 'ines.png', at: 1 }], picked: 'v-ines' };
    const tom = { ...newElement({ kind: 'character', name: 'Tom' }), id: 'el-tom' };
    const ball = { ...newElement({ kind: 'prop', name: 'Snowball' }), id: 'el-ball' };
    const sheet = {
      place: 'Hilltop', landmarks: 'a snowman at the foot of the slope; houses beyond',
      views: [{ name: 'Wide', from: 'at the foot of the slope, looking up the hill' }, { name: 'Close', from: 'beside the snowman, looking at Ines' }],
      start: 'Ines stands at the top beside the snowball; Tom by the snowman.',
      beats: [{ view: 'Wide', who: ['Ines'], action: 'Ines pushes the snowball down the slope', looksAt: 'the snowball' }, { view: 'Wide', who: ['Tom'], action: 'Tom steps back', looksAt: 'the snowball' }, { view: 'Close', who: ['Ines'], action: 'Ines watches', looksAt: 'Tom' }],
      end: 'The snowman is flattened.',
    };
    const shot = { ...newShot({ title: 'Hilltop', seconds: 12 }), sheet, blocked: true, elementIds: ['el-ines', 'el-tom', 'el-ball'] };
    return { ...emptyStudio(), elements: [ines, tom, ball], scenes: [{ ...newScene('The hill'), shots: [shot] }] };
  };
  const LAYOUT = {
    set: [{ name: 'Snowman', kind: 'custom', x: 0, y: 6, w: 0.8, d: 0.8, h: 1.7, facing: 0 }],
    people: [{ name: 'Ines', x: -1, y: 12, facing: 180 }, { name: 'Tom', x: 1, y: 6, facing: 0 }],
    props: [{ name: 'Snowball', x: -1.5, y: 12, w: 1, d: 1, h: 1, facing: 0 }],
    cameras: [{ view: 'Wide', x: 0, y: -2, facing: 0, lens: 28, height: 1.5 }, { view: 'Close', x: 0.5, y: 8, facing: 0, lens: 50, height: 1.4 }],
    shots: [{ n: 1, move: 'static', moves: [{ name: 'Tom', x: 2, y: 5, action: 'steps back' }] }, { n: 2, move: 'static', moves: [] }],
  };
  const answer = (x) => ({ content: JSON.stringify(x) });
  test('beats on one view are one shot; the plan keeps the cut order, the colours, the plates and the length', async () => {
    const s = setup({ studio: film() });
    s.client.reason.mockImplementation(async () => answer(LAYOUT));
    const out = await s.tools.call('layout_scene', { project: 'film', scene: '1' });
    expect(out).toMatchObject({ name: 'P1', shot: { code: '010', title: 'The hill' }, cameras: [{ n: 1, view: 'Wide' }, { n: 2, view: 'Close' }], seconds: 12, plated: ['Ines'] });
    expect(out.out_of_frame).toBeUndefined();
    const { scene } = (await s.tools.call('results', { project: 'film' })).results.find((r) => r.name === 'P1');
    const ines = scene.elements.find((e) => e.name === 'Ines');
    expect(ines).toMatchObject({ type: 'character', color: 'red', plate: 'Ines' });
    expect(scene.elements.find((e) => e.name === 'Snowball').color).toBe('purple');
    expect(scene.elements.filter((e) => e.type === 'camera').map((c) => [c.order, c.lens])).toEqual([[1, 28], [2, 50]]);
    expect(scene.elements.find((e) => e.name === 'Tom').moves).toEqual([{ step: 1, x: 2, y: 5, action: 'steps back' }]);
    const brief = s.client.reason.mock.calls[0][0].prompt;
    expect(brief).toMatch(/Shot 1, on the view Wide:[\s\S]*Ines pushes the snowball[\s\S]*Tom steps back[\s\S]*Shot 2, on the view Close/);
    expect(s.seen.startVideo).toHaveLength(0);
  });
  test('an untitled shot is laid out by its number, and its plan is stored with no title', async () => {
    const untitled = film();
    untitled.scenes[0].title = '';
    const s = setup({ studio: untitled });
    s.client.reason.mockImplementation(async () => answer(LAYOUT));
    const out = await s.tools.call('layout_scene', { project: 'film', scene: '1' });
    expect(out.shot).toEqual({ code: '010', title: '' });
    const plan = (await s.tools.call('results', { project: 'film' })).results.find((r) => r.name === 'P1');
    expect(plan.label).toBeUndefined();
    expect(plan.scene.title).toBe('');
    expect(plan.text).toMatch(/^Laid out from its sheet: /);
  });
  test('someone a shot shows but its camera misses gets one corrective ask, then is reported for the board', async () => {
    const s = setup({ studio: film() });
    const away = { ...LAYOUT, cameras: [LAYOUT.cameras[0], { ...LAYOUT.cameras[1], facing: 180 }] };
    s.client.reason.mockImplementation(async () => answer(away));
    const out = await s.tools.call('layout_scene', { project: 'film', scene: '1' });
    expect(s.client.reason).toHaveBeenCalledTimes(2);
    expect(s.client.reason.mock.calls[1][0].prompt).toMatch(/Ines is out of frame in shot 2 \(Close\)/);
    expect(out.name).toBe('P1');
    expect(out.out_of_frame.join(' ')).toMatch(/Ines is out of frame in camera 2 \(Close\)[\s\S]*while that camera is on/);
  });
  test('a layout that names someone not in the scene, or leaves a view without a camera, is no layout', async () => {
    const s = setup({ studio: film() });
    s.client.reason.mockImplementation(async () => answer({ ...LAYOUT, cameras: [LAYOUT.cameras[0]], people: [...LAYOUT.people, { name: 'Zed', x: 0, y: 0 }] }));
    await expect(s.tools.call('layout_scene', { project: 'film', scene: '1' })).rejects.toThrow(/(?=[\s\S]*no camera for the view Close)(?=[\s\S]*Zed is not one of the people)/);
    expect(s.client.reason).toHaveBeenCalledTimes(2);
    expect((await s.tools.call('results', { project: 'film' })).results.some((r) => r.type === 'plan')).toBe(false);
  });
  test('a scene that is not blocked, or does not exist, is refused before any planner call', async () => {
    const s = setup({ studio: { ...emptyStudio(), scenes: [{ ...newScene('Bare'), shots: [] }] } });
    await expect(s.tools.call('layout_scene', { project: 'film', scene: '1' })).rejects.toThrow(/Bare has no sheet yet/);
    await expect(s.tools.call('layout_scene', { project: 'film', scene: '4' })).rejects.toThrow(/No shot 4/);
    expect(s.client.reason).not.toHaveBeenCalled();
  });
  test('a scene is called by its title, and the plan carries that title alone', async () => {
    const s = setup({ studio: film() });
    s.client.reason.mockImplementation(async () => answer(LAYOUT));
    const out = await s.tools.call('layout_scene', { project: 'film', scene: 'the hill' });
    const plan = (await s.tools.call('results', { project: 'film' })).results.find((r) => r.name === out.name);
    expect(plan.scene.title).toBe('The hill');
  });
  test('a layout carries its shot, and so does everything made from it; the shot gets no take from FilmJam', async () => {
    const s = setup({ studio: film() });
    s.client.reason.mockImplementation(async () => answer(LAYOUT));
    expect((await s.tools.call('layout_scene', { project: 'film', shot: '10' })).shot).toEqual({ code: '010', title: 'The hill' });
    const rows = async () => (await s.tools.call('results', { project: 'film' })).results;
    expect((await rows()).find((r) => r.name === 'P1').shot).toBe('010');
    const walk = require('../tools/scene_test/scenes/a_one_walk.json');
    await s.tools.call('save_scene', { project: 'film', scene: walk, from: 'P1' });
    await s.tools.call('save_scene', { project: 'film', scene: walk });
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ action: 'Shot 1 (8 s): the red figure walks from left of frame to the blue car at right; the green tree and the white building stand behind. Silent grey blockout.', audio: '', dropped: [], toCamera: [] }) }));
    expect(await s.tools.call('previz_video', { project: 'film', plan: 'P2' })).toMatchObject({ name: 'T1', scene: 'P2', shot: '010' });
    const now = await rows();
    expect(now.find((r) => r.name === 'P2').shot).toBe('010');
    expect(now.find((r) => r.name === 'P3').shot).toBe('020');
    expect(now.find((r) => r.name === 'T1').shot).toBe('010');
    expect(s.film().scenes[0].shots[0].takes.versions).toEqual([]);
  });
  test('a layout of a shot the shot list no longer has keeps its shot', async () => {
    const s = setup({ studio: film() });
    s.client.reason.mockImplementation(async () => answer(LAYOUT));
    await s.tools.call('layout_scene', { project: 'film', scene: 'The hill' });
    s.film().scenes = [];
    const out = await s.tools.call('results', { project: 'film' });
    expect(out.results.find((r) => r.name === 'P1').shot).toBe('010');
    expect(out.shots).toEqual([{ code: '010', title: '', planned: false, sheet: false }]);
  });
  test('a shot is named one way, and a shot with no sheet says so by its number', async () => {
    const s = setup({ studio: film() });
    await expect(s.tools.call('layout_scene', { project: 'film' })).rejects.toThrow(/Say which shot/);
    await expect(s.tools.call('layout_scene', { project: 'film', shot: '010', scene: 'The hill' })).rejects.toThrow(/Say which shot/);
    await s.tools.call('add_shot', { project: 'film', title: 'Bare' });
    await expect(s.tools.call('layout_scene', { project: 'film', shot: '020' })).rejects.toThrow(/Shot 020, Bare has no sheet yet/);
    await expect(s.tools.call('layout_scene', { project: 'film', shot: '030' })).rejects.toThrow(/No shot 030\. Shots: 010 Hilltop, 020 Bare/);
    expect(s.client.reason).not.toHaveBeenCalled();
  });
  test('two scenes with one title are not guessed between', async () => {
    const twice = { ...film(), scenes: [...film().scenes, ...film().scenes.map((sc) => ({ ...sc, id: 'sc-again' }))] };
    const s = setup({ studio: twice });
    await expect(s.tools.call('layout_scene', { project: 'film', scene: 'The hill' })).rejects.toThrow(/2 shots are called The hill: say which, 010 or 020/);
    expect(s.client.reason).not.toHaveBeenCalled();
  });
  test('a sheet shorter than a layout runs is lengthened, and the answer says so', async () => {
    const f = film(); f.scenes[0].shots[0].seconds = 4;
    const s = setup({ studio: f });
    s.client.reason.mockImplementation(async () => answer(LAYOUT));
    const out = await s.tools.call('layout_scene', { project: 'film', scene: '1' });
    expect(out.seconds).toBe(5);
    expect(out.seconds_changed).toMatch(/sheet says 4 s; a layout runs 5 to 30 s, so it is 5 s/);
  });
  test('a lens, a height, a facing or a move the planner leaves out is asked for once, never filled in', async () => {
    const s = setup({ studio: film() });
    const bare = { ...LAYOUT, people: [{ name: 'Ines', x: -1, y: 12 }, LAYOUT.people[1]], cameras: [{ view: 'Wide', x: 0, y: -2, facing: 0 }, LAYOUT.cameras[1]], shots: [LAYOUT.shots[0], { n: 2, move: 'dolly', moves: [] }] };
    s.client.reason.mockImplementation(async () => answer(bare));
    await expect(s.tools.call('layout_scene', { project: 'film', scene: '1' })).rejects.toThrow(/(?=[\s\S]*Ines needs a facing)(?=[\s\S]*the view Wide needs a lens and a height)(?=[\s\S]*shot 2 needs a move: one of static, push, pan, track)/);
    expect(s.client.reason).toHaveBeenCalledTimes(2);
    expect(s.client.reason.mock.calls[1][0].prompt).toMatch(/Ines needs a facing/);
  });
  test('who a shot shows is the sheet\'s own list, not its wording; a sheet without one, or showing a stranger, is refused', async () => {
    const f = film();
    f.scenes[0].shots[0].sheet.beats[2] = { view: 'Close', who: ['Ines'], action: 'She watches', looksAt: 'Tom' };
    const s = setup({ studio: f });
    s.client.reason.mockImplementation(async () => answer({ ...LAYOUT, cameras: [LAYOUT.cameras[0], { ...LAYOUT.cameras[1], facing: 180 }] }));
    const out = await s.tools.call('layout_scene', { project: 'film', scene: '1' });
    expect(s.client.reason.mock.calls[0][0].prompt).toMatch(/She watches \(seen: Ines\) \(eyes: Tom\)/);
    expect(out.out_of_frame.join(' ')).toMatch(/Ines is out of frame in camera 2/);
    const g = film(); delete g.scenes[0].shots[0].sheet.beats[0].who;
    const t = setup({ studio: g });
    await expect(t.tools.call('layout_scene', { project: 'film', scene: '1' })).rejects.toThrow(/does not list who each beat shows/);
    const h = film(); h.scenes[0].shots[0].sheet.beats[0].who = ['Zed'];
    const u = setup({ studio: h });
    await expect(u.tools.call('layout_scene', { project: 'film', scene: '1' })).rejects.toThrow(/The sheet shows Zed, not among the people of this shot \(Ines, Tom\)/);
    expect(t.client.reason).not.toHaveBeenCalled();
    expect(u.client.reason).not.toHaveBeenCalled();
  });
  test('who and what is laid out is the shot\'s own elements and the names its sheet lists, never a name found in its wording', async () => {
    const f = film();
    const sled = { ...newElement({ kind: 'prop', name: 'Sled' }), id: 'el-sled' };
    const dog = { ...newElement({ kind: 'prop', name: 'Dog' }), id: 'el-dog' };
    f.elements.push(sled, dog);
    f.scenes[0].shots[0].elementIds = ['el-ines', 'el-ball'];
    f.scenes[0].shots[0].sheet.targets = ['SLED'];
    f.scenes[0].shots[0].sheet.beats[0].action = 'Ines pushes the snowball past the dog';
    const s = setup({ studio: f });
    s.client.reason.mockImplementation(async () => answer({ ...LAYOUT, props: [...LAYOUT.props, { name: 'Sled', x: 3, y: 9, w: 1, d: 0.5, h: 0.3, facing: 0 }] }));
    await s.tools.call('layout_scene', { project: 'film', scene: '1' });
    const brief = s.client.reason.mock.calls[0][0].prompt;
    expect(brief).toMatch(/- Tom/);
    expect(brief).toMatch(/- Sled/);
    expect(brief).not.toMatch(/- Dog/);
  });
});

describe('the length the director asked for', () => {
  const SCRIPT2 = 'INT. FLAT - NIGHT\nDAN opens the door.\n\nEXT. STREET - DAY\nDAN runs.';
  const sheet = (seconds) => ({ seconds, landmarks: 'door at one end', views: [{ name: 'Wide', from: 'by the window' }], targets: ['the door'], start: 'Dan at the door', beats: [{ view: 'Wide', seconds, size: 'Wide', move: 'Static', who: ['Dan'], action: 'Dan opens the door', looksAt: 'the door' }], against: '', sound: 'creak', end: 'door open' });
  // each scene's answers in turn; scenes in different places are blocked side by side
  const planner = (s, flat, street) => s.client.reason.mockImplementation(async ({ prompt }) => {
    if (/THE SCENE TO BLOCK — INT\. FLAT/.test(prompt)) return { content: JSON.stringify(sheet(flat.shift())) };
    if (/THE SCENE TO BLOCK/.test(prompt)) return { content: JSON.stringify(sheet(street.shift())) };
    return { content: JSON.stringify({ people: [{ name: 'DAN', aka: [] }] }) };
  });
  const sheetAsks = (s, place = '') => s.client.reason.mock.calls.filter(([a]) => new RegExp(`THE SCENE TO BLOCK — ${place}`).test(a.prompt));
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

describe('a previz that failed is not rendered again unasked', () => {
  const SCENE = require('../tools/scene_test/scenes/a_one_walk.json');
  const FULL = 'Shot 1 (8 s): the red figure walks from left of frame to the blue car at right; the green tree and the white building stand behind. Silent grey blockout.';
  test('the same layout and prompt after a failure is refused, unless the director asks', async () => {
    const s = setup();
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ action: FULL, audio: '', dropped: [], toCamera: [] }) }));
    s.client.startVideo.mockImplementationOnce(async () => { throw new Error('refused'); });
    await s.tools.call('save_scene', { project: 'film', scene: SCENE });
    const first = await s.tools.call('previz_video', { project: 'film', plan: 'P1' });
    expect(first.status).toBe('failed');
    await expect(s.tools.call('previz_video', { project: 'film', plan: 'P1' })).rejects.toThrow(/T1 failed on exactly these inputs: refused\. Tell the director/);
    expect((await s.tools.call('previz_video', { project: 'film', plan: 'P1', director_asked_retry: true })).status).toBe('running');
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
