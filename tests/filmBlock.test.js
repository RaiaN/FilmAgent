/**
 * @jest-environment node
 */
// FILMBLOCK: a shot's blockout, built by the planner from the shot's words and references and held to
// what code can check, kept with the film as a file, and used for the storyboard and for a take.
const { planBlockout } = require('../utils/film/filmblock/blockout');
const { coloursFor, colourWord, clipFrames, emptyScene, peopleOf, referenceOf, secondsOf } = require('../utils/film/filmblock/film');
const { packScene, unpackScene } = require('../utils/film/filmblock/files');
const { cameraAt, stretches, validate, value } = require('../utils/film/filmblock/model');
const { SceneTransactions } = require('../utils/film/filmblock/transactions');
const { Stage } = require('../utils/film/filmblock/stage');
const { editScene, diffScene } = require('../utils/film/filmblock/agent-scene');
const { Autosave } = require('../utils/film/filmblock/autosave');
const { createFilmTools } = require('../utils/film/tools');
const { applyDeployModels, MODEL_ENV_VARS } = require('../utils/film/suiteConfig');
const { emptyStudio } = require('../utils/film/studio/model');
const { applyShotList } = require('../utils/film/studio/layout');
const { OPS, answer, camera, formOf, memoryFiles, person, sceneOf } = require('./blockoutFixture');

jest.mock('../utils/film/skills', () => ({
  ...jest.requireActual('../utils/film/skills'),
  requireSkillLine: async () => 'spec',
}));

applyDeployModels(Object.fromEntries(Object.keys(MODEL_ENV_VARS).map((k) => [k, `test-${k}`])));

// The planner answers with each reply in turn, the last one again after that.
const plan = async (replies, given = {}) => {
  const asked = [];
  const out = planBlockout({
    scene: emptyScene('Harbour', 8), direction: 'Dan waits.', people: ['Dan'], refs: [],
    words: async (step, slots) => [step, ...Object.values(slots || {})].join(' '),
    ask: async (q) => { asked.push(q); return replies[Math.min(asked.length, replies.length) - 1]; },
    ...given,
  });
  return { asked, out: await out.then((value_) => value_, (error) => ({ error: error.message })) };
};
const without = (kind) => OPS.filter((o) => o.kind !== kind && o.camera !== '@Wide' && !(kind === 'Camera' && o.op === 'scene'));

describe('a blockout from the planner', () => {
  test('a field an operation does not have is dropped, and the blockout is built from one answer', async () => {
    const extra = OPS.map((o) => (o.op === 'orientCamera' ? { ...o, requireVisible: true } : o));
    const { asked, out } = await plan([answer(extra)]);
    expect(asked).toHaveLength(1);
    expect(out.leftOut).toEqual([]);
    expect(cameraAt(out.scene, 1)).toBeTruthy();
  });
  test('fewer cameras than the shot cuts between is asked for once more, then built and reported', async () => {
    const { asked, out } = await plan([answer()], { cameras: 2 });
    expect(asked).toHaveLength(2);
    expect(JSON.stringify(asked[1])).toContain('fewer-cameras 2 1');
    expect(out.fewer).toEqual({ planned: 2, built: 1 });
    expect((await plan([answer()], { cameras: 1 })).asked).toHaveLength(1);
  });
  test('a change that leaves a camera with nobody in its picture goes back once, then is reported', async () => {
    const scene = sceneOf();
    const wide = scene.objects.find((o) => o.name === 'Wide');
    const away = answer([{ op: 'set', target: wide.id, set: { py: 6 } }, { op: 'orientCamera', camera: wide.id, panDegrees: 0, tiltDegrees: 0 }]);
    const { asked, out } = await plan([away], { scene, isNew: false, people: [] });
    expect(asked).toHaveLength(2);
    expect(JSON.stringify(asked[1])).toContain('camera-lost Wide Dan');
    expect(out.hidden).toEqual([expect.objectContaining({ camera: 'Wide', subject: 'Dan' })]);
    const nearer = answer([{ op: 'set', target: wide.id, set: { py: -5 } }]);
    expect((await plan([nearer], { scene, isNew: false, people: [] })).asked).toHaveLength(1);
  });
  test('an operation that still does not work after the second ask is left out and named', async () => {
    const lost = { op: 'move', target: '@Nobody', by: [1, 0, 0] };
    const { asked, out } = await plan([answer([...OPS, lost])]);
    expect(asked).toHaveLength(2);
    expect(out.leftOut).toHaveLength(1);
    expect(out.leftOut[0]).toMatch(/^Operation 6 move/);
    expect(out.scene.objects.some((o) => o.name === 'Dan')).toBe(true);
  });
  test('one answer that holds is the blockout, its people in their colours', async () => {
    const { asked, out } = await plan([answer()]);
    expect(asked).toHaveLength(1);
    expect(out).toMatchObject({ message: 'Dan stands by a crate.', not_in_picture: [], hidden: [] });
    expect(peopleOf(out.scene)).toEqual([expect.objectContaining({ name: 'Dan', colour: 'blue', figure: true })]);
    expect(secondsOf(out.scene)).toBe(8);
  });
  test('someone of the shot who is missing goes back once with their name, then nothing is built', async () => {
    const fixed = await plan([answer(without('Human figure').filter((o) => o.op !== 'orientCamera')), answer()]);
    expect(fixed.asked).toHaveLength(2);
    expect(fixed.asked[1].prompt).toMatch(/missing-people Dan/);
    expect(fixed.out.scene.objects.map((o) => o.name)).toContain('Dan');
    const never = await plan([answer(without('Human figure'))]);
    expect(never.asked).toHaveLength(2);
    expect(never.out.error).toMatch(/missing-people Dan|no-camera/);
  });
  test('a scene with no camera is not a blockout', async () => {
    const { asked, out } = await plan([answer(without('Camera'))]);
    expect(asked).toHaveLength(2);
    expect(out.error).toBe('no-camera');
  });
  test('someone the camera never has in its picture goes back once, then is reported', async () => {
    const away = [...OPS, person('Mara', [0, -30])];
    const { asked, out } = await plan([answer(away)], { people: ['Dan', 'Mara'] });
    expect(asked).toHaveLength(2);
    expect(asked[1].prompt).toMatch(/out-of-picture Mara/);
    expect(out.not_in_picture).toEqual(['Mara']);
  });
  test('a thing the camera passes behind for a moment is reported; one that hides the subject goes back', async () => {
    const move = { op: 'cameraMove', camera: '@Wide', frames: [1, 190], move: { type: 'truck', rightMetres: 6, ease: 'linear' }, aim: { target: '@Dan', localOffset: [0, 0, 1.2] }, requireVisible: true };
    const post = (width) => ({ op: 'create', ref: '@post', kind: 'Cube', name: 'Post', set: { px: 1.5, py: -3, pz: 1.5, sx: width, sy: 0.1, sz: 3 } });
    const thin = await plan([answer([...OPS, post(0.4), move])]);
    expect(thin.asked).toHaveLength(1);
    expect(thin.out.hidden).toEqual([{ camera: 'Wide', subject: 'Dan', by: 'Post', seconds: expect.any(Number) }]);
    const wall = await plan([answer([...OPS, post(6), move])]);
    expect(wall.asked).toHaveLength(2);
    expect(wall.asked[1].prompt).toMatch(/camera-move Wide Post hides its subject from frame \d+/);
    expect(wall.out.hidden[0]).toMatchObject({ by: 'Post' });
  });
  test('a still camera with something between it and its subject goes back once, then is reported', async () => {
    const wall = { op: 'create', ref: '@wall', kind: 'Cube', name: 'Wall', set: { py: -3, pz: 1.5, sx: 8, sy: 0.1, sz: 3 } };
    const { asked, out } = await plan([answer([...OPS, wall])]);
    expect(asked).toHaveLength(2);
    expect(asked[1].prompt).toMatch(/camera-blocked Wide Wall Dan/);
    expect(out.hidden).toEqual([{ camera: 'Wide', subject: 'Dan', by: 'Wall', seconds: expect.any(Number) }]);
  });
  test('a camera turned by pan and tilt right against a wall goes back', async () => {
    const blind = [...OPS.slice(0, 2), { op: 'create', ref: '@wall', kind: 'Cube', name: 'Wall', set: { py: -5, pz: 1.5, sx: 8, sy: 0.1, sz: 6 } }, OPS[2], { op: 'orientCamera', camera: '@Wide', panDegrees: 0, tiltDegrees: 0 }, OPS.at(-1)];
    const { asked } = await plan([answer(blind)]);
    expect(asked[1].prompt).toMatch(/camera-against Wide Wall/);
  });
  test('a camera turned by pan and tilt with nobody in its picture goes back; one aimed at a thing may film it alone', async () => {
    const far = { op: 'create', ref: '@far', kind: 'Cube', name: 'Barn', set: { px: 40, py: 0, pz: 2, sz: 4 } };
    const away = (aim) => [far, ...OPS, ...camera('Side', [0, -2], 'Dan').slice(0, 1), { op: 'orientCamera', camera: '@Side', ...aim }, { op: 'cut', camera: '@Side', frame: 97 }];
    expect((await plan([answer(away({ panDegrees: 90, tiltDegrees: 0 }))])).asked[1].prompt).toMatch(/camera-empty Side 97 192/);
    expect((await plan([answer(away({ aim: { target: '@far' } }))])).asked).toHaveLength(1);
  });
  test('an aim written in metres above a tall shape is an aim at its middle', () => {
    const at = (offset) => sceneOf([{ op: 'create', ref: '@oven', kind: 'Cube', name: 'Oven', set: { pz: 1.8, sz: 3.6 } }, OPS[2], { op: 'orientCamera', camera: '@Wide', aim: { target: '@oven', localOffset: offset } }]).objects[1].r;
    expect(at([0, 0, 1.5])).toEqual(at([0, 0, 0]));
    expect(at([0, 0, 0.4])).not.toEqual(at([0, 0, 0]));
  });
  test('feet belong on something: a figure in the air goes back, one on a step or on nothing at all does not', async () => {
    const ground = { op: 'create', ref: '@ground', kind: 'Plane', name: 'Ground', set: { sx: 20, sy: 20 } };
    const up = (z) => OPS.map((o) => (o.kind === 'Human figure' ? { ...o, set: { ...o.set, pz: z } } : o));
    const high = await plan([answer([ground, ...up(2)])]);
    expect(high.asked[1].prompt).toMatch(/not-standing Dan 2\.0 Ground 0\.0/);
    expect(high.out.floating).toEqual(['Dan']);
    expect((await plan([answer([ground, ...up(0.2)])])).asked).toHaveLength(1);
    expect((await plan([answer(up(2))])).asked).toHaveLength(1);
  });
  test('the place of a group written again on what is inside it counts once', async () => {
    const rider = [{ op: 'create', ref: '@Dan', kind: 'Group', name: 'Dan', set: { px: 3, py: 2, category: 'People' } }, { op: 'create', ref: '@body', kind: 'Human figure', name: 'Rider', set: { parent: '@Dan', px: 3, py: 2 } }];
    const { out } = await plan([answer([...rider, ...OPS.slice(1)])]);
    expect(out.scene.objects.find((o) => o.name === 'Rider').p).toEqual([0, 0, 0]);
  });
  test('a person keeps the colour of their place in the cast from shot to shot', async () => {
    const { out } = await plan([answer()], { cast: ['Mara', 'Dan'] });
    expect(peopleOf(out.scene)[0].colour).toBe('red');
    expect([...coloursFor(['Zed', 'Dan'], ['Mara', 'Dan']).values()]).toHaveLength(2);
    expect(new Set(coloursFor(Array.from({ length: 10 }, (_, i) => `P${i * 7}`), Array.from({ length: 80 }, (_, i) => `P${i}`)).values()).size).toBe(10);
  });
  test('a change keeps the scene it changes and paints nobody', async () => {
    const scene = sceneOf();
    const dan = scene.objects.find((o) => o.name === 'Dan');
    dan.color = '#3f9c57';
    const { out } = await plan([answer([{ op: 'path', target: dan.id, points: [{ frame: 1, at: [0, 0] }, { frame: 49, at: [2, 0] }] }])], { scene, isNew: false, people: [] });
    expect(out.scene.objects.map((o) => o.name)).toEqual(scene.objects.map((o) => o.name));
    expect(peopleOf(out.scene)[0].colour).toBe('green');
    expect(value(out.scene.objects.find((o) => o.id === dan.id), 'px', 49)).toBeCloseTo(2);
    expect(value(scene.objects.find((o) => o.id === dan.id), 'px', 49)).toBe(0);
  });
  test('a quote mark left behind a bracket does not cost an answer; a broken one goes back', async () => {
    const slip = answer().replace('[0,0,1.2]}', '[0,0,1.2]"}');
    expect(slip).toContain(']"}');
    expect((await plan([slip])).asked).toHaveLength(1);
    expect((await plan([answer().slice(0, -3), answer()])).asked).toHaveLength(2);
  });
  test('references ride as pictures numbered in their order', async () => {
    const refs = [{ name: 'R1', kind: 'image', frames: [{ url: 'a.png' }] }, { name: 'T1', kind: 'video', frames: [{ url: 'b.jpg', time: 0.2 }, { url: 'c.jpg', time: 1 }] }];
    const { asked } = await plan([answer()], { refs });
    expect(asked[0].images).toEqual(['a.png', 'b.jpg', 'c.jpg']);
    ['Image 1', 'Image 2', 'Image 3'].forEach((n) => expect(asked[0].prompt).toContain(n));
  });
});

describe('a blockout that cuts', () => {
  const CUT = [...OPS, ...camera('Close', [1, -2], 'Dan'), { op: 'cut', camera: '@Close', frame: 97 }];
  const nameAt = (d, f) => d.objects.find((o) => o.id === cameraAt(d, f)).name;
  test('each camera films from its cut to the next', () => {
    const scene = sceneOf(CUT);
    expect([1, 96, 96.5, 97, 192].map((f) => nameAt(scene, f))).toEqual(['Wide', 'Wide', 'Wide', 'Close', 'Close']);
    expect(stretches(scene).map(({ from, to }) => [from, to])).toEqual([[1, 96], [97, 192]]);
    expect(diffScene(sceneOf(), scene).lines).toContain('Scene cuts: none → frame 97 Close');
    expect(() => validate(scene)).not.toThrow();
  });
  test('an edit keeps the cuts true: a camera that goes takes its cut along, and undo brings both back', () => {
    const tx = new SceneTransactions();
    tx.reset(sceneOf(CUT));
    const idOf = (name) => tx.scene.objects.find((o) => o.name === name)?.id;
    tx.run((d) => editScene(d, [{ op: 'cut', camera: idOf('Close'), frame: 120 }], 1));
    expect(tx.scene.cuts).toHaveLength(1);
    tx.run((d) => editScene(d, [{ op: 'remove', target: idOf('Close') }], 1));
    expect(tx.scene.cuts).toBeUndefined();
    tx.history();
    expect(tx.scene.cuts).toEqual([{ f: 97, camera: idOf('Close') }]);
    tx.run((d) => editScene(d, [{ op: 'remove', target: idOf('Wide') }], 1));
    expect([nameAt(tx.scene, 1), tx.scene.cuts]).toEqual(['Close', undefined]);
    expect(() => tx.run((d) => editScene(d, [{ op: 'uncut', frame: 50 }], 1))).toThrow(/no cut at frame 50/);
  });
  test('people are looked for through the camera that films', async () => {
    const mara = [...CUT.slice(0, 1), person('Mara', [0, -30]), ...CUT.slice(1, -1), ...camera('Far', [0, -36], 'Mara')];
    expect((await plan([answer(mara)], { people: ['Dan', 'Mara'] })).out.not_in_picture).toEqual(['Mara']);
    expect((await plan([answer([...mara, { op: 'cut', camera: '@Far', frame: 97 }])], { people: ['Dan', 'Mara'] })).out.not_in_picture).toEqual([]);
  });
  test('a camera aimed straight down is aimed', async () => {
    const above = (aim) => [...OPS, { op: 'create', ref: '@Above', kind: 'Camera', name: 'Above', set: { pz: 30, lens: 28 } }, { op: 'orientCamera', camera: '@Above', ...aim }, { op: 'cut', camera: '@Above', frame: 97 }];
    for (const aim of [{ panDegrees: 0, tiltDegrees: -90 }, { aim: { target: '@Dan', localOffset: [0, 0, 1] } }]) {
      const { asked, out } = await plan([answer(above(aim))]);
      expect([asked.length, out.error]).toEqual([1, undefined]);
      expect(out.scene.objects.find((o) => o.name === 'Above').r.map((v) => Math.abs(Math.round(v * 1000)))).toEqual([0, 0, 0]);
    }
  });
  test('a camera placed and never aimed goes back with whatever else is wrong, in one ask', async () => {
    const { asked, out } = await plan([answer([...OPS, { op: 'create', ref: '@b', kind: 'Camera', name: 'Second', set: { px: 3, py: -3, pz: 1.5 } }])], { people: ['Dan', 'Mara'] });
    expect(asked).toHaveLength(2);
    expect(asked[1].prompt).toMatch(/missing-people Mara[\s\S]*not-aimed Second/);
    expect(out.error).toMatch(/not-aimed Second/);
  });
});

describe('an answer in another order', () => {
  test('an operation may name what a later one makes', () => {
    const scene = sceneOf([{ op: 'scene', set: { camera: '@Wide', name: 'Pier', end: 240 } }, { op: 'path', target: '@Dan', points: [{ frame: 1, at: [0, 0] }, { frame: 240, at: [2, 0] }] }, ...OPS.slice(0, -1)]);
    expect([scene.name, scene.end, scene.objects.find((o) => o.id === scene.camera).name]).toEqual(['Pier', 240, 'Wide']);
    expect(value(scene.objects.find((o) => o.name === 'Dan'), 'px', 240)).toBe(2);
    expect(() => sceneOf([{ op: 'scene', set: { camera: '@Nobody' } }])).toThrow(/@Nobody/);
  });
  test('a property written beside set counts, and a refusal names every slip', () => {
    expect(sceneOf([{ op: 'create', ref: '@a', kind: 'Cube', name: 'Wall', category: 'Architecture', set: { px: 1 } }]).objects[0]).toMatchObject({ category: 'Architecture', p: [1, 0, 0] });
    expect(() => sceneOf([person('Dan', [0, 0]), { op: 'key', target: '@Dan', channel: 'visible', frame: 1, value: 0 }, { op: 'face', target: '@Nobody', at: [0, 1] }])).toThrow(/Operation 2 key @Dan: "visible" cannot be animated[\s\S]*Operation 3 face @Nobody/);
  });
  test('a cut may come before the scene has its first camera', () => {
    const scene = sceneOf([{ op: 'scene', set: { camera: '@Wide' } }, ...OPS.slice(0, -1), ...camera('Close', [1, -2], 'Dan'), { op: 'cut', camera: '@Close', frame: 97 }]);
    expect(stretches(scene)).toHaveLength(2);
  });
  test('a camera operation may name its camera as its target, and an object nothing refers to needs no reference', () => {
    const { ref, ...crate } = OPS[1];
    const { camera: named, ...aim } = OPS[3];
    expect(sceneOf([OPS[0], crate, OPS[2], { ...aim, target: named }, OPS[4]]).objects.map(({ id, ...o }) => ({ ...o, parent: null }))).toEqual(sceneOf().objects.map(({ id, ...o }) => ({ ...o, parent: null })));
  });
  test('a camera aimed and moved in one batch moves; an aim counts over pan and tilt, and may sit off centre', () => {
    const aimed = (extra) => sceneOf([...OPS.slice(0, 3), { op: 'orientCamera', camera: '@Wide', aim: { target: '@Dan', localOffset: [0, 0, 1.2] }, ...extra }, OPS.at(-1)]).objects.find((o) => o.kind === 'Camera').r;
    expect(aimed({ panDegrees: 90, tiltDegrees: 0 })).toEqual(aimed({}));
    expect(aimed({ screenPosition: [0.3, 0.5] })).not.toEqual(aimed({}));
    const move = { op: 'cameraMove', camera: '@Wide', frames: [1, 96], move: { type: 'truck', rightMetres: 2 }, aim: { target: '@Dan', localOffset: [0, 0, 1.2] } };
    expect(sceneOf([...OPS.slice(0, 3), move, ...OPS.slice(3)]).objects.find((o) => o.kind === 'Camera').cameraMove.move.type).toBe('truck');
  });
  test('two path points on one frame are one point when they are one place, and refused when they are not', () => {
    const walk = (second) => sceneOf([person('Dan', [0, 0]), { op: 'path', target: '@Dan', points: [{ frame: 1, at: [0, 0] }, { frame: 96, at: [4, 0] }, second, { frame: 192, at: [8, 0] }] }]);
    expect(value(walk({ frame: 96, at: [4, 0], face: [0, 9] }).objects[0], 'px', 96)).toBe(4);
    expect(() => walk({ frame: 96, at: [5, 0] })).toThrow(/rising order/);
  });
});

describe('moves across the ground', () => {
  const at = (scene, name, f) => ['px', 'py', 'rz'].map((c) => Math.round(value(scene.objects.find((o) => o.name === name), c, f) * 10) / 10);
  test('a path walks its points evenly, looking where it goes, then at whom it says', () => {
    const scene = sceneOf([person('Dan', [0, 0]), person('Mara', [2, 5]), { op: 'path', target: '@Dan', points: [{ frame: 1, at: [0, 0] }, { frame: 49, at: [2, 0] }, { frame: 80, at: [2, 0], face: '@Mara' }] }]);
    expect(at(scene, 'Dan', 1).slice(0, 2)).toEqual([0, 0]);
    expect(at(scene, 'Dan', 25)).toEqual([1, 0, 90]);
    expect(at(scene, 'Dan', 80).slice(0, 2)).toEqual([2, 0]);
    expect(Math.abs(at(scene, 'Dan', 80)[2])).toBe(180);
  });
  test('face turns a figure to a point', () => {
    const scene = sceneOf([person('Dan', [0, 0]), { op: 'face', target: '@Dan', at: [0, -4] }]);
    expect(at(scene, 'Dan', 1)[2]).toBeCloseTo(0);
  });
});

describe('what the film knows of a scene', () => {
  test('colours have words, and the clip is half a second shorter, first frame to last', () => {
    expect(['#3f6fd8', '#d0453e', '#ffffff'].map(colourWord)).toEqual(['blue', 'red', 'white']);
    const frames = clipFrames(sceneOf());
    expect(frames).toHaveLength(7.5 * 24);
    expect([frames[0], frames.at(-1)]).toEqual([1, 192]);
  });
  test('a thing that crosses the ground counts with the people, a crate that stands does not', () => {
    const scene = sceneOf([...OPS, { op: 'create', ref: '@cart', kind: 'Cube', name: 'Cart', set: { color: '#d0453e' } }, { op: 'path', target: '@cart', points: [{ frame: 1, at: [0, 0] }, { frame: 49, at: [4, 0] }] }]);
    expect(peopleOf(scene).map(({ name, colour, figure }) => [name, colour, figure])).toEqual([['Dan', expect.any(String), true], ['Cart', 'red', false]]);
  });
  test('a clip is read as frames across its length, and one with no length is refused', async () => {
    const got = jest.fn(async ({ timestamps }) => ({ frames: timestamps.map((t) => ({ t, url: `${t}.jpg` })) }));
    const ref = await referenceOf({ name: 'T1', type: 'video', url: 't.mp4', seconds: 10 }, got);
    expect(ref.frames).toHaveLength(6);
    expect(got.mock.calls[0][0].timestamps.every((t) => t > 0 && t < 10)).toBe(true);
    await expect(referenceOf({ name: 'T1', type: 'video', url: 't.mp4' }, got)).rejects.toThrow(/T1 has no length/);
  });
  test('a scene packed into files comes back the same, its models in files of their own', async () => {
    const files = memoryFiles();
    const scene = sceneOf();
    const url = await formOf(files, scene);
    const back = await unpackScene(url, { getText: async (u) => (await files.read(u)).toString('utf8'), getBase64: async () => '' });
    expect(back).toEqual(JSON.parse(JSON.stringify(scene)));
    await expect(unpackScene('x', { getText: async () => '{"scene":1}', getBase64: async () => '' })).rejects.toThrow(/not a FilmBlock scene/);
    const put = jest.fn(async (u) => (u.startsWith('data:model') ? '/m.glb' : u));
    const packed = await packScene({ ...scene, assets: { a1: 'R0xC' } }, put);
    expect(JSON.parse(Buffer.from(packed.split(',')[1], 'base64').toString('utf8')).assets).toEqual({ a1: '/m.glb' });
  });
});

describe('autosave', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  test('edits close together are one save, of the newest', async () => {
    const save = jest.fn(async () => {});
    const auto = new Autosave(save);
    auto.changed('a'); auto.changed('b');
    await jest.advanceTimersByTimeAsync(3000);
    expect(save.mock.calls).toEqual([['b']]);
    expect(auto.state).toEqual({ saved: true });
  });
  test('a save that fails says so, keeps the scene, and saves it when asked again', async () => {
    const save = jest.fn(async () => {}).mockRejectedValueOnce(new Error('offline'));
    const auto = new Autosave(save);
    auto.changed('a');
    await jest.advanceTimersByTimeAsync(3000);
    expect(auto.state).toEqual({ error: 'offline' });
    await auto.flush();
    expect(save).toHaveBeenLastCalledWith('a');
    expect(auto.state).toEqual({ saved: true });
  });
});

// The film tools, with the cloud, the routes and the file store in memory.
const TEXT = 'Dan waits by a crate. He looks at the sea.';
const SHEET = { seconds: 8, landmarks: 'a crate', views: [{ name: 'Wide', from: 'the water' }], start: 'Dan by the crate', beats: [{ view: 'Wide', size: 'Wide', move: 'Static', who: ['Dan'], action: 'Dan looks at the sea', looksAt: 'the sea' }], against: '', sound: '', end: 'Dan still there' };
const planned = () => {
  const laid = applyShotList({ ...emptyStudio(), script: TEXT }, { people: [{ name: 'Dan', aka: [] }], places: ['Harbour'], scriptHash: '0', scenes: [{ n: 1, slug: 'EXT. HARBOUR - DAY', place: 'Harbour', time: 'Day', text: TEXT, people: ['Dan'], sheet: SHEET }] });
  return { ...laid, names: { R: 1 }, elements: laid.elements.map((e) => (e.name === 'Harbour' ? { ...e, picked: 'p1', versions: [{ id: 'p1', kind: 'plate', name: 'R1', status: 'picked', url: 'harbour.png', at: 1 }] } : e)) };
};
const setup = (studio = planned()) => {
  const files = memoryFiles();
  let film = { project: { id: 'film', title: 'Film', studio }, revision: 'r0' };
  let stamp = 0;
  const seen = { startVideo: [], frames: [] };
  const api = {
    get: async (route) => (route.startsWith('/api/film/cloud') ? JSON.parse(JSON.stringify(film)) : { items: [] }),
    post: async (route, body) => {
      if (route === '/api/film/cloud') { stamp += 1; film = { project: JSON.parse(JSON.stringify(body.project)), revision: `r${stamp}` }; return { ok: true }; }
      if (route.startsWith('/api/film/library')) return { items: [] };
      if (route === '/api/film/preserve') { stamp += 1; return { assetId: `asset-${stamp}` }; }
      if (route === '/api/film/frames') { seen.frames.push(body); return { frames: body.timestamps.map((t) => ({ t, url: `f${t}.jpg` })) }; }
      throw new Error(`unexpected ${route}`);
    },
  };
  const client = {
    reason: jest.fn(async () => ({ content: answer() })),
    startVideo: jest.fn(async (req) => { seen.startVideo.push(req); return { taskId: `task-${seen.startVideo.length}` }; }),
  };
  const tools = createFilmTools({ api, client, files, probe: async () => ({ type: 'image' }), skills: async () => [], sleep: async () => {} });
  const call = (name, args = {}) => tools.call(name, { project: 'film', ...args });
  const row = async (name) => (await call('results')).results.find((r) => r.name === name);
  return { call, client, files, row, seen, film: () => film.project.studio };
};

describe('the blockout tool', () => {
  test("a shot's blockout is asked for with its words, its people, its place's plate and its length", async () => {
    const s = setup();
    const out = await s.call('blockout', { shot: '10', direction: 'Low and wide' });
    expect(out).toEqual({ name: 'P1', shot: '010', seconds: 8, people: [{ name: 'Dan', colour: 'blue' }], cameras: ['Wide'], about: 'Dan stands by a crate.' });
    const { prompt, images } = s.client.reason.mock.calls[0][0];
    [TEXT, 'Dan', 'Harbour', 'Low and wide', 'frames 1 to 192'].forEach((w) => expect(prompt).toContain(w));
    expect(images).toEqual(['harbour.png']);
    expect(await s.row('P1')).toMatchObject({ type: 'plan', shot: '010', seconds: 8, tags: ['blockout'], form: expect.stringMatching(/\.json$/) });
  });
  test('references, pictures and clips, go to the planner; nothing to build from is refused', async () => {
    const clip = { id: 'v-t1', name: 'T1', kind: 'take', status: 'review', url: 'walk.mp4', seconds: 6, at: 1 };
    const s = setup({ ...emptyStudio(), unplaced: { versions: [clip], picked: null } });
    await expect(s.call('blockout')).rejects.toThrow(/Say what to block out/);
    expect(s.client.reason).not.toHaveBeenCalled();
    const out = await s.call('blockout', { refs: ['T1'], direction: 'As in @T1' });
    expect(out).toMatchObject({ name: 'P1', shot: '010', seconds: 6 });
    expect(s.seen.frames[0].url).toBe('walk.mp4');
    expect(s.client.reason.mock.calls[0][0].images).toHaveLength(6);
  });
  test('a change hangs from the blockout it changes, which stays; a change of nothing is refused', async () => {
    const s = setup();
    await s.call('blockout', { shot: '010' });
    const before = await s.row('P1');
    await expect(s.call('blockout', { from: 'P1' })).rejects.toThrow(/Say what changes in P1/);
    s.client.reason.mockImplementation(async () => ({ content: answer([person('Mara', [2, 1])], 'Mara joins him.') }));
    expect(await s.call('blockout', { from: 'P1', direction: 'Mara stands beside him' })).toMatchObject({ name: 'P2', from: 'P1', shot: '010', people: [{ name: 'Dan' }, { name: 'Mara' }] });
    expect(await s.row('P2')).toMatchObject({ parent: 'P1' });
    expect((await s.row('P1')).form).toBe(before.form);
  });
  test('FilmBlock saves over a blockout nothing was made from; one something was made from gets a new one', async () => {
    const s = setup();
    await s.call('blockout', { shot: '010' });
    const frames = [{ url: 'a.jpg', at: 0, camera: 'Wide' }, { url: 'b.jpg', at: 4, camera: 'Wide' }];
    expect(await s.call('save_blockout', { name: 'P1', scene: await formOf(s.files), frames })).toEqual({ name: 'P1', shot: '010' });
    expect(await s.row('P1')).toMatchObject({ url: 'a.jpg', frames });
    expect(await s.call('save_blockout_video', { name: 'P1', url: 'clip.mp4', seconds: 7.5 })).toMatchObject({ name: 'T1', shot: '010' });
    expect(await s.call('save_blockout', { name: 'P1', scene: await formOf(s.files), frames })).toEqual({ name: 'P2', shot: '010' });
    expect(await s.row('P2')).toMatchObject({ parent: 'P1' });
  });
  test('a take made from its clip is told what the clip is and who each colour is', async () => {
    const s = setup();
    await s.call('blockout', { shot: '010' });
    await s.call('save_blockout_video', { name: 'P1', url: 'clip.mp4', seconds: 7.5 });
    s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ action: 'Dan waits as in @video1.', audio: '', dropped: [], toCamera: [] }) }));
    await s.call('write_prompt', { for: 'video', brief: 'Dan waits as in @T1', video_refs: ['T1'] });
    expect(s.client.reason.mock.calls.at(-1)[0].prompt).toMatch(/Dan blue/);
    const out = await s.call('generate_video', { prompt: 'Dan waits as in @T1', video_refs: ['T1'], seconds: 8, quality: 'draft', shot: '010' });
    expect(out).toMatchObject({ name: 'T2', shot: '010' });
    expect(s.seen.startVideo[0].content.filter((c) => c.type === 'video_url')).toHaveLength(1);
  });
  test('a grey or depth clip says who is who by where they stand, and names no colour', async () => {
    const s = setup();
    await s.call('blockout', { shot: '010' });
    s.client.reason.mockImplementation(async () => ({ content: answer([person('Mara', [1, 0])], 'Mara stands beside him.') }));
    const { name } = await s.call('blockout', { from: 'P1', direction: 'Mara stands beside him' });
    for (const [look, words] of [['clay', /plain grey/], ['depth', /depth map/]]) {
      const made = await s.call('save_blockout_video', { name, url: `${look}.mp4`, seconds: 7.5, look });
      const v = await s.row(made.name);
      expect(v.people).toBeUndefined();
      expect(v.left_to_right[0].names).toEqual(expect.arrayContaining(['Dan', 'Mara']));
      s.client.reason.mockImplementation(async () => ({ content: JSON.stringify({ action: 'Mara waits as in @video1.', audio: '', dropped: [], toCamera: [] }) }));
      await s.call('write_prompt', { for: 'video', brief: `Mara waits as in @${made.name}`, video_refs: [made.name] });
      const { prompt } = s.client.reason.mock.calls.at(-1)[0];
      expect(prompt).toMatch(words);
      expect(prompt).toMatch(/from left to right: .*Mara/);
      expect(prompt).not.toMatch(/Mara (blue|red|green)/);
    }
    await expect(s.call('save_blockout_video', { name, url: 'x.mp4', seconds: 7.5, look: 'matte' })).rejects.toThrow(/lit, albedo, clay, depth/);
  });
  test('the people of a clip without colours are listed from left to right, in as few moments as hold them all', () => {
    const scene = sceneOf();
    const [dan, crate] = [scene.objects.find((o) => o.name === 'Dan'), scene.objects.find((o) => o.name === 'Crate')];
    const line = (doc) => new Stage().lineup(doc, [crate, dan].map(({ id, name }) => ({ id, name })));
    expect(line(scene)).toEqual([{ at: 0, names: ['Dan', 'Crate'] }]);
    crate.p[0] = -1.5;
    expect(line(scene)).toEqual([{ at: 0, names: ['Crate', 'Dan'] }]);
  });
  test('a flat layout of an older film is left out of what the film holds', async () => {
    const flat = { id: 'v-p1', name: 'P1', kind: 'plan', status: 'review', url: 'plan.png', scene: { elements: [] }, at: 1 };
    const s = setup({ ...emptyStudio(), unplaced: { versions: [flat], picked: null } });
    expect((await s.call('results')).results).toEqual([]);
    await expect(s.call('blockout', { from: 'P1', direction: 'x' })).rejects.toThrow(/P1/);
  });
});
