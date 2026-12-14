// THE 1ST AD: at the Brief the shot list (the people once each, every scene blocked as one take
// whose views are its shots; picking it lays the film out); at a scene, that scene again
// (picking it makes the scene's shot, with its views as elements of the place). Camera's prompt never sends
// anyone toward the lens the shot text did not ask for.
const fs = require('fs');
const path = require('path');
const { blockScene, sceneMotion } = require('../utils/film/core/storyboard');
const { composeShotAction } = require('../utils/film/core/shot');
const { applyShotList, applyBlocking } = require('../utils/film/studio/layout');
const { peopleOfScript, shotList, shotsOf } = require('../utils/film/core/shotList');
const { emptyStudio, newElement, newScene } = require('../utils/film/studio/model');
const { applyDeployModels, MODEL_ENV_VARS } = require('../utils/film/suiteConfig');

applyDeployModels(Object.fromEntries(Object.keys(MODEL_ENV_VARS).map((k) => [k, `test-${k}`])));

beforeAll(() => {
  const skills = require('../utils/film/server/skillsDisk').readSkillsFromDisk(path.join(__dirname, '..'));
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ skills }) }));
});

const SCENE = { slug: 'INT. ENTRY HALL – NIGHT', place: 'Entry Hall', text: 'DAN steps inside the flat and sees the sigils. A faint singing comes from the back room.' };
const sheet = (over = {}) => ({
  seconds: 12,
  landmarks: 'front door at one end; coat rack on the right as you come in',
  views: [{ name: 'Doorway', from: 'just inside the front door, looking down the hall' }, { name: 'Side', from: 'against the left wall, door at frame left' }],
  targets: ['the sigils on the left wall', 'the front door'],
  start: 'Dan seen from behind, just inside the door, looking at the sigils on the left wall.',
  beats: [
    { turn: 1, view: 'Doorway', seconds: 7, size: 'Wide', move: 'Static', who: ['Dan'], action: 'Dan walks slowly down the hall.', looksAt: 'the sigils on the left wall' },
    { turn: 2, view: 'Side', seconds: 5, size: 'Close', move: 'Pan', who: ['Dan'], action: 'Dan stops and turns his head back toward the front door.', looksAt: 'the front door' },
  ],
  against: '', sound: '<footsteps on boards>', end: 'Dan walks out of frame toward the back room.',
  ...over,
});
const READING = {
  objective: 'Dan wants to find who is singing',
  obstacle: '',
  outcome: 'he heads for the back room',
  landmarks: 'front door at one end; coat rack on the right as you come in',
  start: 'Dan seen from behind, just inside the door, looking at the sigils on the left wall.',
  turns: [{ does: 'Dan walks down the hall toward the sigils', staging: 'from the door along the left wall' }, { does: 'Dan stops and turns back to the front door', staging: 'halfway down the hall' }],
  end: 'Dan walks out of frame toward the back room.',
};
// The scene is read first (the director's reading), then covered: each answer goes to its own call.
const reasoner = (...covers) => {
  const readings = [];
  const queue = [...covers];
  const reason = jest.fn(async ({ systemPrompt }) => {
    if (/DIRECTOR reading ONE scene/.test(systemPrompt)) return { content: JSON.stringify(readings.shift() || READING) };
    return { content: JSON.stringify(queue.shift()) };
  });
  return { client: { reason }, readings };
};
// A scene read as one turn, for covers of one shot.
const single = (...covers) => { const c = reasoner(...covers); c.readings.push(...Array(4).fill({ ...READING, turns: [READING.turns[0]] })); return c; };
const readCalls = (ctx) => ctx.client.reason.mock.calls.filter(([c]) => /DIRECTOR reading ONE scene/.test(c.systemPrompt));
const coverCalls = (ctx) => ctx.client.reason.mock.calls.filter(([c]) => !/DIRECTOR reading ONE scene/.test(c.systemPrompt));
const ARGS = { scene: SCENE, references: ['u-dan'], labels: ['Dan (cast)'] };

describe('the 1st AD blocks one scene', () => {
  test('two calls, the scene read and then covered, from its own words and the plates of who is in it', async () => {
    const ctx = reasoner(sheet());
    const out = await blockScene(ARGS, ctx);
    expect(ctx.client.reason).toHaveBeenCalledTimes(2);
    expect(readCalls(ctx)[0][0].prompt).toMatch(/sees the sigils/);
    // the cover is given the staging the reading set
    expect(coverCalls(ctx)[0][0].prompt).toMatch(/What the scene is about: Dan wants to find who is singing[\s\S]*1\. Dan walks down the hall toward the sigils Staging: from the door along the left wall\n2\. Dan stops/);
    expect(out.story).toEqual({ objective: READING.objective, outcome: READING.outcome, turns: READING.turns });
    expect(out).toMatchObject({ start: READING.start, end: READING.end, against: '' });
    const call = coverCalls(ctx)[0][0];
    expect(call.images).toEqual(['u-dan']);
    expect(call.systemPrompt).toMatch(/\[Image 1\] Dan \(cast\)/);
    expect(call.prompt).toMatch(/INT\. ENTRY HALL – NIGHT/);
    expect(call.prompt).toMatch(/sees the sigils/);
    expect(out).toMatchObject({ place: 'Entry Hall', seconds: 12, landmarks: sheet().landmarks });
    expect(out.beats[1].looksAt).toBe('the front door');
  });
  test('a place blocked before keeps its landmarks; the scene before in the same place hands over its end frame', async () => {
    const ctx = reasoner(sheet({ landmarks: 'something else' }));
    const out = await blockScene({ ...ARGS, landmarks: 'the fixed landmarks', before: 'Dan at the back-room door.' }, ctx);
    const { prompt } = readCalls(ctx)[0][0];
    expect(prompt).toMatch(/landmarks are FIXED[\s\S]*the fixed landmarks/);
    expect(prompt).toMatch(/ends on this frame: Dan at the back-room door\./);
    expect(out.landmarks).toBe('the fixed landmarks');
  });
  test('a looksAt that is none of the sheet\'s targets or the people in its beats is re-asked once, then an error naming the scene', async () => {
    const bad = sheet({ beats: [{ view: 'Doorway', seconds: 12, size: 'Wide', move: 'Static', who: ['Dan'], action: 'Dan walks.', looksAt: 'the camera' }] });
    const ctx = reasoner(bad, bad);
    await expect(blockScene(ARGS, ctx)).rejects.toThrow(/INT\. ENTRY HALL – NIGHT failed the checks: beat 1: looksAt "the camera" is not one of the sheet's targets or people \(the sigils on the left wall, the front door, Dan\)/);
    expect(coverCalls(ctx)).toHaveLength(2);
    expect(coverCalls(ctx)[1][0].prompt).toMatch(/RETRY — your previous answer broke these rules; fix every one:\n• beat 1: looksAt "the camera"/);
    const person = sheet({ beats: [{ turn: 1, view: 'Doorway', seconds: 12, size: 'Wide', move: 'Static', who: ['Dan'], action: 'Dan walks.', looksAt: 'dan' }] });
    expect((await blockScene(ARGS, single(person))).beats[0].looksAt).toBe('dan');
  });
  test('the brief is the step\'s lines, a line with nothing to say left out, the scene\'s words untouched', async () => {
    const ctx = reasoner(sheet());
    await blockScene({ ...ARGS, scene: { ...SCENE, text: 'DAN  steps {note} inside.\n\nHe stops.' } }, ctx);
    expect(readCalls(ctx)[0][0].prompt).toBe('THE SCENE TO READ — INT. ENTRY HALL – NIGHT\nPlace: Entry Hall.\nThe place has no landmarks yet — set them.\nThe scene\'s words:\n"""\nDAN  steps {note} inside.\n\nHe stops.\n"""\nRead this scene and return the JSON.');
    await expect(blockScene({ ...ARGS, scene: { place: 'Entry Hall', text: 'Dan steps inside.' } }, reasoner(sheet()))).rejects.toThrow(/no slugline or title/);
  });
  test('a reading with no objective or turns is re-asked once, then an error naming the scene', async () => {
    const ctx = reasoner(sheet());
    ctx.readings.push({ ...READING, objective: '', turns: [] });
    await blockScene(ARGS, ctx);
    expect(readCalls(ctx)).toHaveLength(2);
    expect(readCalls(ctx)[1][0].prompt).toMatch(/• no objective[\s\S]*• needs 1–5 turns/);
    const never = reasoner(sheet());
    never.readings.push({ ...READING, outcome: '' }, { ...READING, outcome: '' });
    await expect(blockScene(ARGS, never)).rejects.toThrow(/INT\. ENTRY HALL – NIGHT failed the checks: no outcome/);
  });
  test('every turn is shown by the shots, in order', async () => {
    const skips = sheet({ beats: sheet().beats.map((b) => ({ ...b, turn: 1 })) });
    const ctx = reasoner(skips, sheet());
    await blockScene(ARGS, ctx);
    expect(coverCalls(ctx)[1][0].prompt).toMatch(/• no shot shows turn 2/);
    const back = sheet({ beats: [...sheet().beats].reverse().map((b, i) => ({ ...b, turn: 2 - i })) });
    await expect(blockScene(ARGS, reasoner(back, back))).rejects.toThrow(/the shots must go through the turns in order/);
  });
  test('a blocked scene carries its shot text', async () => {
    const out = await blockScene(ARGS, reasoner(sheet()));
    expect(out.motion).toBe(sceneMotion(sheet()));
    expect(sceneMotion({ ...sheet(), motion: 'kept' })).toBe('kept');
  });
  test('a beat on an unlisted view or a length out of range is re-asked', async () => {
    const ctx = reasoner(sheet({ seconds: 40, beats: [{ view: 'Overhead', seconds: 40, size: 'Wide', move: 'Static', who: ['Dan'], action: 'Dan walks.', looksAt: 'the floor' }] }), sheet());
    const out = await blockScene(ARGS, ctx);
    const retry = coverCalls(ctx)[1][0].prompt;
    expect(retry).toMatch(/seconds must be 4–30/);
    expect(retry).toMatch(/"Overhead" is not one of the scene's views/);
    expect(out.seconds).toBe(12);
  });
  test('a scene is one take on the film\'s video model: its longest take is the scene\'s longest', async () => {
    const { applyFilmModels } = require('../utils/film/suiteConfig');
    const long = sheet({ seconds: 20, beats: [{ turn: 1, view: 'Doorway', seconds: 20, size: 'Wide', move: 'Static', who: ['Dan'], action: 'Dan walks.', looksAt: 'the front door' }] });
    const ctx = reasoner(long, sheet());
    applyFilmModels({ video: 'seedance' });
    try {
      await blockScene(ARGS, ctx);
    } finally { applyFilmModels({}); }
    expect(coverCalls(ctx)[0][0].systemPrompt).toMatch(/an integer 4–15:/);
    expect(coverCalls(ctx)[1][0].prompt).toMatch(/seconds must be 4–15/);
    expect((await blockScene(ARGS, single(long))).seconds).toBe(20);
  });
  test('every beat is one shot with its length and people, and the lengths add up', async () => {
    const off = sheet({ beats: [
      { view: 'Doorway', seconds: 4, size: 'Medium', move: 'Zoom', who: ['Dan', 'Mia'], action: 'Dan walks.', looksAt: 'the hall' },
      { view: 'Side', seconds: 1, size: 'Close', move: 'Static', who: [], action: 'He stops.', looksAt: 'the door' },
    ] });
    const ctx = reasoner(off, sheet());
    await blockScene({ ...ARGS, people: [{ name: 'Dan', aka: [] }] }, ctx);
    const retry = coverCalls(ctx)[1][0].prompt;
    expect(retry).toMatch(/add up to 5, not the scene's 12/);
    expect(retry).toMatch(/beat 1: "Mia" is not one of the scene's people \(Dan\)/);
    expect(retry).toMatch(/beat 2: seconds must be a whole number, 2 or more/);
  });
  test('a person named in other letter case is that person, under the film\'s spelling', async () => {
    const out = await blockScene({ ...ARGS, people: [{ name: 'DAN', aka: [] }] }, reasoner(sheet()));
    expect(out.beats.map((b) => b.who)).toEqual([['DAN'], ['DAN']]);
  });
  test('the sheet reads as the shot text: a new view is a cut, every beat says where eyes go', () => {
    const text = sceneMotion(sheet());
    expect(text).toMatch(/Camera 1 — the camera is just inside the front door[^\n]* Dan walks/);
    expect(text).not.toMatch(/shot, the camera holds still|camera: pan/);
    expect(text).toMatch(/Camera 2 — a cut to the camera against the left wall/);
    expect(text).toMatch(/Eyes on: the front door\./);
    expect(text.split('\n')[0]).toBe('Landmarks: front door at one end; coat rack on the right as you come in');
    expect(text.split('\n').pop()).toBe('At the end: Dan walks out of frame toward the back room.');
  });
});

const SCRIPT = 'EXT. TERRACE – DAY\nELIAS VOSS (40) parks. LILA (8) hugs a rabbit.\n\nINT. FLAT – NIGHT\nElias opens the door. Lila follows.\n\nINT. FLAT – NIGHT\nElias finds the closet.';

describe('the shot list', () => {
  test('one name under two people is re-asked; names keep the script\'s spelling', async () => {
    const ctx = reasoner({ people: [{ name: 'ELIAS VOSS', aka: ['Elias'] }, { name: 'Elias' }, { name: 'Lila' }] }, { people: [{ name: 'ELIAS VOSS', aka: ['Elias'] }, { name: 'LILA' }] });
    const people = await peopleOfScript({ script: SCRIPT }, ctx);
    expect(ctx.client.reason.mock.calls[0][0].prompt).toBe(`THE SCRIPT:\n"""\n${SCRIPT}\n"""\n\nReturn the JSON.`);
    expect(ctx.client.reason.mock.calls[1][0].prompt).toMatch(/RETRY — your previous answer broke these rules; fix every one:\n• "ELIAS VOSS" and "Elias" both go by "Elias"/);
    expect(people).toEqual([{ name: 'ELIAS VOSS', aka: ['Elias'] }, { name: 'LILA', aka: [] }]);
  });
  test('two people whose names share a word are two people: nothing is guessed from the words', async () => {
    const ctx = reasoner({ people: [{ name: 'ELIAS VOSS' }, { name: 'Elias' }, { name: 'Lila' }] });
    expect(await peopleOfScript({ script: SCRIPT }, ctx)).toHaveLength(3);
    expect(ctx.client.reason).toHaveBeenCalledTimes(1);
  });
  test('a name the script never uses is re-asked, then an error', async () => {
    const bad = { people: [{ name: 'Elias Voss', aka: ['Eli'] }] };
    await expect(peopleOfScript({ script: SCRIPT }, reasoner(bad, bad))).rejects.toThrow(/"Eli" is not a name the script uses/);
  });
  test('every scene blocked with its people by one name; scenes in one place one after another', async () => {
    const nobody = (over = {}) => sheet({ ...over, beats: sheet().beats.map((b) => ({ ...b, who: [] })) });
    const ctx = reasoner({ people: [{ name: 'Elias Voss', aka: ['Elias'] }, { name: 'Lila' }] }, nobody(), nobody(), nobody({ landmarks: 'ignored' }));
    const list = await shotList({ script: SCRIPT }, ctx);
    expect(list.scenes.map((sc) => [sc.n, sc.place, sc.people])).toEqual([[1, 'TERRACE', ['Elias Voss', 'Lila']], [2, 'FLAT', ['Elias Voss', 'Lila']], [3, 'FLAT', ['Elias Voss']]]);
    const third = readCalls(ctx).map(([c]) => c.prompt).find((p) => p.includes('finds the closet'));
    expect(third).toMatch(/landmarks are FIXED/);
    expect(third).toMatch(/ends on this frame: Dan walks out of frame/);
    expect(third).toMatch(/Elias Voss \(the script also says Elias\)/);
    expect(shotsOf(list.scenes[0].sheet)).toEqual([{ view: 'Doorway', action: 'Dan walks slowly down the hall.' }, { view: 'Side', action: 'Dan stops and turns his head back toward the front door.' }]);
  });
});

describe('picking the shot list', () => {
  test('the film laid out: people and places without a plate, every scene with its shot', () => {
    const payload = {
      people: [{ name: 'Dan', aka: [] }],
      places: ['Entry Hall'],
      scenes: [{ n: 1, slug: 'INT. ENTRY HALL – NIGHT', place: 'Entry Hall', time: 'Night', text: 'DAN steps inside.', people: ['Dan'], sheet: sheet() }],
    };
    const next = applyShotList(emptyStudio(), payload);
    expect(next.shotList).toBe(payload);
    const dan = next.elements.find((e) => e.name === 'Dan');
    expect(dan).toMatchObject({ kind: 'character', picked: null });
    expect(next.scenes[0]).toMatchObject({ title: 'Entry Hall · Night', n: 1, place: 'Entry Hall', people: ['Dan'] });
    expect(next.scenes[0].blocking.versions[0]).toMatchObject({ status: 'picked', by: 'ad', kind: 'blocking' });
    const [shot] = next.scenes[0].shots;
    expect(shot).toMatchObject({ blocked: true, seconds: 12 });
    expect(shot.elementIds[0]).toBe(dan.id);
    expect(shot.motion).toMatch(new RegExp(`\\{\\{el:${dan.id}\\}\\} walks slowly`));
  });
});

describe('picking a scene\'s blocking', () => {
  test('the scene gets one blocked shot; the place its landmarks; each view an element of the place; unplated people elements', () => {
    const hall = newElement({ kind: 'location', name: 'Entry Hall' });
    const dan = newElement({ kind: 'character', name: 'Dan' });
    const sc = newScene('Entry Hall · Night', SCENE);
    const s = { ...emptyStudio(), elements: [hall, dan], scenes: [sc] };
    const story = { objective: 'get out', outcome: 'he leaves', turns: [{ does: 'Dan walks out.', staging: 'Dan from the door to the back room.' }] };
    const payload = { ...sheet(), place: 'Entry Hall', elementIds: [dan.id], unplated: [{ name: 'The Doll', kind: 'prop' }], story };
    const next = applyBlocking(s, sc.id, payload);
    const views = next.elements.filter((e) => e.viewOf === hall.id);
    expect(views.map((e) => e.name)).toEqual(['Entry Hall · Doorway', 'Entry Hall · Side']);
    const doll = next.elements.find((e) => e.name === 'The Doll');
    expect(doll).toMatchObject({ kind: 'prop', picked: null });
    expect(next.elements.find((e) => e.id === hall.id).landmarks).toBe(sheet().landmarks);
    const [shot] = next.scenes[0].shots;
    expect(shot).toMatchObject({ blocked: true, seconds: 12, audio: '<footsteps on boards>' });
    expect(shot.sheet.viewIds).toEqual(views.map((e) => e.id));
    expect(shot.sheet.story).toEqual(story);
    expect(shot.elementIds).toEqual([dan.id, doll.id, ...views.map((e) => e.id)]);
    expect(shot.motion).toMatch(new RegExp(`\\{\\{el:${dan.id}\\}\\} walks slowly`));
    // Blocked again: the same shot takes the new text and keeps its takes; the views are shared.
    const withTake = { ...next, scenes: next.scenes.map((x) => ({ ...x, shots: x.shots.map((sh) => ({ ...sh, takes: { versions: [{ id: 't1' }], picked: 't1' } })) })) };
    const again = applyBlocking(withTake, sc.id, { ...payload, seconds: 9 });
    expect(again.scenes[0].shots).toHaveLength(1);
    expect(again.scenes[0].shots[0]).toMatchObject({ seconds: 9, takes: { picked: 't1' } });
    expect(again.elements.filter((e) => e.viewOf === hall.id)).toHaveLength(2);
  });
});

describe('a sentence Camera\'s planner reports as sending someone toward the lens gets one fix', () => {
  const SHOT = { references: ['u1'], roster: ['[Image 1] start frame'], kfIndices: [1], modelKey: 'seedance25', derive: false };
  const reply = (action, toCamera = []) => ({ action, audio: '', toCamera });
  test('a sentence the planner reports goes back once, quoted, in a small call that edits the prompt', async () => {
    const ctx = reasoner(reply('Use @Image1 as the first frame. The man walks toward the camera.', ['The man walks toward the camera.']), reply('Use @Image1 as the first frame. The man walks toward the back-room door.'));
    const out = await composeShotAction({ text: 'The man walks down the hall.', ...SHOT }, ctx);
    expect(out.action).toMatch(/back-room door/);
    expect(out).not.toHaveProperty('toCamera');
    expect(ctx.client.reason).toHaveBeenCalledTimes(2);
    const fix = ctx.client.reason.mock.calls[1][0];
    expect(fix.prompt).toMatch(/These sentences send someone toward the lens: "The man walks toward the camera\."/);
    expect(fix.prompt).toContain('Use @Image1 as the first frame. The man walks toward the camera.');
    expect(fix.images).toBeUndefined();
    expect(fix.systemPrompt).not.toContain('spec');
  });
  test('still reported after the fix: nothing is shot, and the refusal quotes the sentence', async () => {
    const ctx = reasoner(reply('He turns to the camera.', ['He turns to the camera.']), reply('He waits. Then he slowly turns to the camera and nods.', ['Then he slowly turns to the camera and nods.']));
    await expect(composeShotAction({ text: 'He waits.', ...SHOT }, ctx))
      .rejects.toThrow(/still fails after one fix — nothing was shot: These sentences send someone toward the lens: "Then he slowly turns to the camera and nods\."/);
  });
  test.each([
    ['She looks into the lens and smiles.', 'Use @Image1 as the first frame. She looks into the lens and smiles.'],
    ['He waits.', 'He waits by the door. His eyes never turn toward the camera.'],
    ['Three people watch a cinema screen, seen from the front.', 'None of the three looks at, faces, or walks toward the camera: their eyes stay on the screen.'],
  ])('nothing reported, nothing re-asked, whatever the words are: %s', async (text, action) => {
    const ctx = reasoner(reply(action));
    const out = await composeShotAction({ text, ...SHOT }, ctx);
    expect(out.action).toBe(action);
    expect(ctx.client.reason).toHaveBeenCalledTimes(1);
  });
  test('an answer with no prompt in it is asked for once more, then refused with what came back', async () => {
    const ok = reasoner({}, reply('He walks down the hall.'));
    expect((await composeShotAction({ text: 'He walks down the hall.', ...SHOT }, ok)).action).toBe('He walks down the hall.');
    expect(ok.client.reason).toHaveBeenCalledTimes(2);
    expect(ok.client.reason.mock.calls[1][0].prompt).toMatch(/RETRY — your last answer held no prompt\./);
    const bad = reasoner({}, {});
    await expect(composeShotAction({ text: 'He walks down the hall.', ...SHOT }, bad)).rejects.toThrow(/came back empty twice\. The planner answered: \{\}/);
  });
  test('a reply with no report at all passes', async () => {
    const ctx = reasoner({ action: 'He walks down the hall, eyes on the door.', audio: '' });
    expect((await composeShotAction({ text: 'He walks down the hall.', ...SHOT }, ctx)).action).toMatch(/eyes on the door/);
  });
  test('the planner is told where eyes go and what to report', async () => {
    const ctx = reasoner(reply('Use @Image1 as the first frame. He walks down the hall, eyes on the door.'));
    await composeShotAction({ text: 'He walks down the hall.', ...SHOT }, ctx);
    expect(ctx.client.reason).toHaveBeenCalledTimes(1);
    expect(ctx.client.reason.mock.calls[0][0].systemPrompt).toMatch(/EYES: in every beat/);
    expect(ctx.client.reason.mock.calls[0][0].systemPrompt).toMatch(/"toCamera": after writing the prompt, read it back/);
  });
});
