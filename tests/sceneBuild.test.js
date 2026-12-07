/**
 * @jest-environment node
 */
// SCENE BUILD: each pass adds one layer to the layout; code works out every facing, turn, opening and camera position.
const { buildPlace, buildMoves, buildCameras } = require('../utils/film/scene/build');
const { normalizeScene } = require('../utils/film/scene/format');
const { blockerOf } = require('../utils/film/scene/geometry');

const CAST = [{ name: 'Sari', kind: 'character', plate: 'Sari' }, { name: 'Scooter', kind: 'prop' }];
const PLACE = [
  { do: 'row', name: 'Stalls', from: [-4, 2], to: [-4, 22], d: 2, h: 2.5, faces: [0, 12] },
  { do: 'opening', name: 'Arch', at: [0, 0], toward: [0, 30], width: 4, h: 4 },
  { do: 'person', name: 'Sari', at: [0, 3], faces: [0, 30] },
  { do: 'prop', name: 'Scooter', with: 'Sari', w: 0.7, d: 1.8, h: 1.1 },
  { do: 'person', name: 'Vendor', at: [-2, 10], faces: 'Sari' },
];
const placed = () => buildPlace({ steps: PLACE, cast: CAST, seconds: 8 }).scene;
const TEXT = 'Sari rides in. She stops.';
const MOVES = { beats: [{ text: 'Sari rides in.', seconds: 5 }, { text: 'She stops.', seconds: 3 }], steps: [{ do: 'walk', beat: 1, name: 'Sari', to: [0, 15], action: 'rides north' }] };
const moved = () => buildMoves({ answer: MOVES, text: TEXT, seconds: 8, scene: placed() }).scene;

describe('place', () => {
  test('a row runs from one point to the other, its front toward what it faces; an opening is two posts the camera sees through', () => {
    const { scene, problems } = buildPlace({ steps: PLACE, cast: CAST, seconds: 8 });
    expect(problems).toEqual([]);
    expect(scene.elements.find((e) => e.name === 'Stalls')).toMatchObject({ x: -4, y: 12, w: 20, d: 2, facing: 90 });
    const posts = scene.elements.filter((e) => e.name === 'Arch');
    expect(posts.map((e) => [e.x, e.y])).toEqual([[-2.3, 0], [2.3, 0]]);
    expect(new Set(posts.map((e) => e.color)).size).toBe(1);
    expect(blockerOf(normalizeScene(scene), { x: 0, y: -5 }, { x: 0, y: 3 })).toBeNull();
  });
  test('the cast keep their names and plates; anyone else is a person with no plate; everyone a colour of their own; a ridden prop starts with its rider', () => {
    const scene = placed();
    expect(scene.elements.find((e) => e.name === 'Scooter')).toMatchObject({ with: 'sari', x: 0, y: 3 });
    expect(scene.elements.find((e) => e.name === 'Sari')).toMatchObject({ type: 'character', plate: 'Sari', facing: 0 });
    expect(scene.elements.find((e) => e.name === 'Vendor')).toMatchObject({ type: 'character' });
    const colours = scene.elements.filter((e) => e.name !== 'Arch').map((e) => e.color);
    expect(new Set(colours).size).toBe(colours.length);
  });
  test('what is already on the layout stays: a step for it is passed over', () => {
    const before = placed();
    const hand = { ...before, elements: before.elements.map((e) => (e.name === 'Sari' ? { ...e, x: 9 } : e)) };
    const { scene } = buildPlace({ steps: PLACE, cast: CAST, scene: hand });
    expect(scene.elements.filter((e) => e.name === 'Sari')).toEqual([expect.objectContaining({ x: 9 })]);
  });
  test('a step without what it needs is a problem naming it, never filled in', () => {
    const { problems } = buildPlace({ steps: [{ do: 'row', name: 'Wall', from: [1, 1], to: [1, 1], d: 1, h: 2 }, { do: 'block', name: 'Box', at: [0, 0] }, { do: 'prop', name: 'Cart', with: 'Nobody', w: 1, d: 2, h: 1 }], cast: CAST });
    expect(problems.map((p) => p.why).sort()).toEqual(['bad-with', 'needs-size', 'same-point']);
  });
  test('nobody stands inside a set piece, and a thing held in the hand is not placed', () => {
    const { problems } = buildPlace({ steps: [...PLACE, { do: 'person', name: 'Stuck', at: [-4, 12], faces: [0, 0] }, { do: 'prop', name: 'Phone', at: [1, 1], w: 0.1, d: 0.2, h: 0.01 }], cast: CAST });
    expect(problems).toEqual([expect.objectContaining({ why: 'too-small', name: 'Phone' }), expect.objectContaining({ why: 'inside', name: 'Stuck', piece: 'Stalls' })]);
  });
});

describe('moves', () => {
  test('beats are the text word for word with their seconds; walks belong to beats', () => {
    const { scene, problems } = buildMoves({ answer: MOVES, text: TEXT, seconds: 8, scene: placed() });
    expect(problems).toEqual([]);
    expect(scene.beats).toEqual([{ n: 1, text: 'Sari rides in.', seconds: 5 }, { n: 2, text: 'She stops.', seconds: 3 }]);
    expect(scene.elements.find((e) => e.name === 'Sari').moves).toEqual([{ step: 1, x: 0, y: 15, action: 'rides north', beat: 1 }]);
  });
  test('nobody walks into or through a set piece', () => {
    const through = { ...MOVES, steps: [{ do: 'walk', beat: 1, name: 'Vendor', to: [-6, 10], action: 'crosses' }] };
    expect(buildMoves({ answer: through, text: TEXT, seconds: 8, scene: placed() }).problems).toEqual([expect.objectContaining({ why: 'walks-through', name: 'Vendor', piece: 'Stalls', beat: '1' })]);
  });
  test('beats that change the text, or do not add up, are problems', () => {
    const { problems } = buildMoves({ answer: { beats: [{ text: 'Sari rides.', seconds: 2 }], steps: [] }, text: TEXT, seconds: 8, scene: placed() });
    expect(problems.map((p) => p.why)).toEqual(['beats-not-text', 'beats-add-up']);
  });
  test('the board stays: beats and walks already made are kept, with their cameras', () => {
    const covered = buildCameras({ answer: { cameras: [{ name: 'Wide', beats: [1, 2], watches: 'Sari', size: 'full', side: 'front', lens: 35, height: 1.5, move: 'pan' }] }, scene: moved() }).scene;
    const other = { ...MOVES, steps: [{ do: 'walk', beat: 1, name: 'Sari', to: [3, 15], action: 'rides off' }] };
    const out = buildMoves({ answer: other, text: TEXT, seconds: 8, scene: covered });
    expect(out.problems).toEqual([]);
    expect(out.scene.elements.find((e) => e.name === 'Sari').moves[0]).toMatchObject({ x: 0, y: 15 });
    expect(out.dropped).toEqual([]);
    const recut = { ...MOVES, beats: [{ text: 'Sari rides in. She stops.', seconds: 8 }] };
    expect(buildMoves({ answer: recut, text: TEXT, seconds: 8, scene: covered }).problems.map((p) => p.why)).toEqual(['beats-kept']);
  });
  test('with a note, a person walked again is walked anew; beats cut anew walk everyone again and take off the cameras on them', () => {
    const covered = buildCameras({ answer: { cameras: [{ name: 'Wide', beats: [1, 2], watches: 'Sari', size: 'full', side: 'front', lens: 35, height: 1.5, move: 'pan' }] }, scene: moved() }).scene;
    const other = { ...MOVES, steps: [{ do: 'walk', beat: 1, name: 'Sari', to: [3, 15], action: 'rides off' }] };
    expect(buildMoves({ answer: other, text: TEXT, seconds: 8, scene: covered, edit: true }).scene.elements.find((e) => e.name === 'Sari').moves[0]).toMatchObject({ x: 3, y: 15 });
    const recut = { beats: [{ text: 'Sari rides in. She stops.', seconds: 8 }], steps: [] };
    const out = buildMoves({ answer: recut, text: TEXT, seconds: 8, scene: covered, edit: true });
    expect(out.problems).toEqual([expect.objectContaining({ why: 'walk-again', name: 'Sari' })]);
    expect(out.dropped).toEqual(['Wide']);
  });
});

describe('cameras', () => {
  test('a camera is placed from what it watches, how big, from which side and on which lens', () => {
    const { scene, problems } = buildCameras({ answer: { cameras: [{ name: 'Side', beats: [1], watches: 'Sari', size: 'full', side: 'right', lens: 35, height: 1.5, move: 'pan' }, { name: 'Stop', beats: [2], watches: 'Sari', size: 'medium', side: 'front', lens: 50, height: 1.5, move: 'static' }] }, scene: moved() });
    const [side, stop] = scene.elements.filter((e) => e.type === 'camera');
    // she rides north, so her right is east: the camera stands east of her way, looking west, and pans after her
    expect(side.x).toBeGreaterThan(0);
    expect(Math.round(side.facing)).toBeGreaterThan(180);
    expect(side).toMatchObject({ move: 'pan', order: 1, beats: [1], watches: 'sari' });
    // standing at the end of her ride, facing north: a front camera is north of her, looking south
    expect(stop.y).toBeGreaterThan(15);
    expect(Math.round(stop.facing)).toBe(180);
    expect(problems.filter((p) => p.why === 'out-of-frame')).toEqual([]);
  });
  test('cameras must cover every beat once, in order, and be said in the words given', () => {
    const { problems } = buildCameras({ answer: { cameras: [{ name: 'A', beats: [2], watches: 'Nobody', size: 'huge', side: 'front', lens: 35, height: 1.5, move: 'static' }] }, scene: moved() });
    expect(problems.map((p) => p.why)).toEqual(['not-placed', 'beats-once']);
  });
  test('a static camera too close for a long ride loses the rider, and says when', () => {
    const { problems } = buildCameras({ answer: { cameras: [{ name: 'Tight', beats: [1, 2], watches: 'Sari', size: 'close', side: 'right', lens: 50, height: 1.5, move: 'static' }] }, scene: moved() });
    expect(problems.map((p) => p.why)).toContain('out-of-frame');
  });
});

describe('the board stays', () => {
  test('place adds only what is missing; with a note a thing is put anew under its name, keeping its colour, or taken off', () => {
    const before = placed();
    const sari = before.elements.find((e) => e.name === 'Sari');
    expect(buildPlace({ steps: [{ do: 'person', name: 'Sari', at: [2, 3], faces: [0, 30] }], cast: CAST, scene: before }).scene.elements.find((e) => e.name === 'Sari')).toMatchObject({ x: 0 });
    const moved = buildPlace({ steps: [{ do: 'person', name: 'Sari', at: [2, 3], faces: [0, 30] }, { do: 'remove', name: 'Vendor' }], cast: CAST, scene: before, edit: true });
    expect(moved.problems).toEqual([]);
    expect(moved.scene.elements.find((e) => e.name === 'Sari')).toMatchObject({ id: sari.id, x: 2, color: sari.color, plate: 'Sari' });
    expect(moved.scene.elements.some((e) => e.name === 'Vendor')).toBe(false);
    expect(buildPlace({ steps: [{ do: 'remove', name: 'Vendor' }], cast: CAST, scene: before }).problems.map((p) => p.why)).toEqual(['needs-note']);
  });
  test('cameras on the board stay; a pass covers only the beats left; with a note a camera named is set anew or taken off', () => {
    const one = buildCameras({ answer: { cameras: [{ name: 'Side', beats: [1], watches: 'Sari', size: 'full', side: 'right', lens: 35, height: 1.5, move: 'pan' }, { name: 'Stop', beats: [2], watches: 'Sari', size: 'medium', side: 'front', lens: 50, height: 1.5, move: 'static' }] }, scene: moved() }).scene;
    const side = one.elements.find((e) => e.name === 'Side');
    const hand = { ...one, elements: one.elements.map((e) => (e.name === 'Side' ? { ...e, x: e.x + 1 } : e)) };
    const again = buildCameras({ answer: { cameras: [{ name: 'Side', beats: [1], watches: 'Sari', size: 'wide', side: 'left', lens: 35, height: 1.5, move: 'static' }] }, scene: hand });
    expect(again.scene.elements.find((e) => e.name === 'Side').x).toBe(side.x + 1);
    const noted = buildCameras({ answer: { cameras: [{ name: 'Side', beats: [1, 2], watches: 'Sari', size: 'wide', side: 'left', lens: 35, height: 1.5, move: 'static' }], remove: ['Stop'] }, scene: hand, edit: true });
    expect(noted.scene.elements.filter((e) => e.type === 'camera').map((c) => [c.name, c.beats, c.order])).toEqual([['Side', [1, 2], 1]]);
    expect(noted.scene.elements.find((e) => e.name === 'Side').x).not.toBe(side.x + 1);
  });
  test('a camera put on the board by hand takes the beats it is given, where it stands', () => {
    const scene = { ...moved(), elements: [...moved().elements, { id: 'cam1', type: 'camera', name: 'Mine', x: 5, y: 8, facing: 270, lens: 35, height: 1.5, move: 'static', order: 1 }] };
    const out = buildCameras({ answer: { cameras: [{ name: 'Mine', beats: [1, 2] }] }, scene });
    expect(out.scene.elements.find((e) => e.name === 'Mine')).toMatchObject({ x: 5, y: 8, beats: [1, 2] });
  });
});
