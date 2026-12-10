// THE SCENE FORMAT AND ITS GEOMETRY: a layout is checked before anything uses it, and each camera's
// view is computed with the lens test's maths, so what the prompt says matches the layout exactly.
import { normalizeScene, sceneProblems, camerasOf } from '../utils/film/scene/format';
import { hfovOf, project, pose, seen, moveSeen, shotFacts, lensWords, lensStep, shotSize, blockName, factsText } from '../utils/film/scene/geometry';
import { sceneGaps } from '../utils/film/core/previz';

const scene = (extra = []) => ({
  ratio: '16:9',
  elements: [
    { id: 'cam1', type: 'camera', name: 'Camera 1', x: 0, y: -4, facing: 0, lens: 35, height: 1.5, order: 1, seconds: 6 },
    { id: 'pa', type: 'character', name: 'Person A', x: -1.5, y: 2, moves: [{ step: 1, x: 1.5, y: 2, action: 'walks to the table' }] },
    { id: 'table', type: 'set', name: 'Table', preset: 'table', x: 1.5, y: 3 },
    ...extra,
  ],
});

describe('the scene format', () => {
  test('a good scene has no problems, and gets its defaults', () => {
    expect(sceneProblems(scene())).toEqual([]);
    const s = normalizeScene(scene());
    expect(s.elements.find((e) => e.id === 'pa').color).toBe('red');
    expect(s.elements.find((e) => e.id === 'table')).toMatchObject({ w: 1.6, d: 0.9, h: 0.75, color: 'grey' });
    expect(s.elements.find((e) => e.id === 'cam1')).toMatchObject({ move: 'static' });
  });
  test('each problem is named', () => {
    const bad = scene([
      { id: 'x', type: 'prop', name: 'Thing', preset: 'spaceship', x: 0, y: 0 },
      { id: 'y', type: 'character', name: 'Person B', color: 'teal', x: 0, y: 0 },
      { id: 'cam2', type: 'camera', name: 'Camera 2', x: 0, y: 0, lens: 2, order: 1, seconds: 40 },
    ]);
    const p = sceneProblems(bad).join(' ');
    expect(p).toMatch(/preset spaceship is not one of/);
    expect(p).toMatch(/colour teal is not in the palette/);
    expect(p).toMatch(/lens must be 8–800 mm/);
    expect(p).toMatch(/Two cameras share a place in the cut/);
    expect(p).toMatch(/seconds must be 2–30/);
    expect(() => normalizeScene(bad)).toThrow(/not valid/);
    // a layout stands before it has a camera: it is placed and blocked first
    expect(sceneProblems({ elements: [] })).toEqual([]);
  });
  test('cameras come in cut order', () => {
    const s = normalizeScene(scene([{ id: 'cam0', type: 'camera', name: 'Camera 0', x: 0, y: 8, facing: 180, order: 0, seconds: 4 }]));
    expect(camerasOf(s).map((c) => c.id)).toEqual(['cam0', 'cam1']);
  });
});

describe('the geometry', () => {
  test('the lens maths is the lens test\'s', () => {
    expect(Math.round(hfovOf(18))).toBe(90);
    expect(hfovOf(50)).toBeCloseTo(39.6, 1);
    expect(hfovOf(200)).toBeCloseTo(10.3, 1);
    // the lens-test chapel: 5 m tall, 60 m behind a subject kept 1.1 m of frame height tall
    const chapel = (f) => {
      const d = (f * 1.1) / 20.25;
      const p = { x: 0, y: -d, z: 1.45, facing: 0, lens: f, tilt: 0 };
      const top = project(p, '16:9', { x: 0, y: 60, z: 5 });
      const foot = project(p, '16:9', { x: 0, y: 60, z: 0 });
      return (top.v - foot.v) / 2;
    };
    expect(chapel(18)).toBeCloseTo(0.073, 2);
    expect(chapel(50)).toBeCloseTo(0.197, 2);
    expect(chapel(200)).toBeCloseTo(0.697, 2);
  });
  test('left, right, behind and size are computed from the layout', () => {
    const s = normalizeScene(scene());
    const p = pose(camerasOf(s)[0]);
    expect(seen(s, { type: 'character', x: -1.5, y: 2 }, p)).toMatchObject({ inFrame: true, where: 'left' });
    expect(seen(s, { type: 'character', x: 0, y: 2 }, p)).toMatchObject({ where: 'centre', size: 'full shot' });
    expect(seen(s, { type: 'character', x: 0, y: -6 }, p)).toMatchObject({ inFrame: false, behind: true });
    expect(shotSize(1.6)).toBe('medium shot');
  });
  test('a move reads as crossing, approaching or going away from each camera', () => {
    const s = normalizeScene(scene());
    const p = pose(camerasOf(s)[0]);
    expect(moveSeen(s, { x: -1.5, y: 2 }, { x: 1.5, y: 2 }, p).kinds).toContain('crosses frame');
    expect(moveSeen(s, { x: 0, y: 6 }, { x: 0, y: 0 }, p).kinds).toContain('approaches the camera');
    expect(moveSeen(s, { x: 0, y: 0 }, { x: 0, y: 6 }, p).kinds).toContain('moves away from the camera');
  });
  test('a push ends closer, a track ends at its last point, a pan turns', () => {
    const cam = { x: 0, y: 0, facing: 0, height: 1.5, lens: 35 };
    expect(pose({ ...cam, move: 'push', push: 2 }, 'end').y).toBeCloseTo(2);
    expect(pose({ ...cam, move: 'track', path: [{ x: 5, y: 1 }] }, 'end')).toMatchObject({ x: 5, y: 1 });
    expect(pose({ ...cam, move: 'pan', panTo: 45 }, 'end').facing).toBe(45);
  });
  test('the facts of a shot: what is in frame at its start and end, and how each move reads', () => {
    const [shot] = shotFacts(normalizeScene(scene()));
    expect(shot.camera).toMatchObject({ id: 'cam1', seconds: 6 });
    expect(shot.camera.lensStep).toBe('lens-moderately-wide');
    expect(shot.start.map((x) => x.id)).toEqual(['pa', 'table']);
    expect(shot.start[0]).toMatchObject({ where: 'left' });
    expect(shot.end.find((x) => x.id === 'pa')).toMatchObject({ where: 'right' });
    expect(shot.moves[0]).toMatchObject({ id: 'pa', action: 'walks to the table', kinds: ['crosses frame'] });
  });
  test('a person and a preset thing are called by colour, any other thing by its own name unchanged', () => {
    expect(blockName({ type: 'character', name: 'Person A', color: 'red' })).toBe('the red figure');
    expect(blockName({ type: 'prop', name: 'Thing B', preset: 'box', color: 'blue' })).toBe('the blue box');
    expect(blockName({ type: 'prop', name: 'The Thing A', color: 'purple' })).toBe('The Thing A (purple)');
    const facts = shotFacts(normalizeScene(scene([{ id: 'a', type: 'prop', name: 'The Thing A', color: 'purple', x: 0, y: 3, w: 1, d: 1, h: 1 }])));
    expect(factsText(facts)).toContain('The Thing A (purple): centre of frame');
    const said = (thing) => `Shot 1 (6 s): the red figure walks past the grey table and ${thing}.`;
    expect(sceneGaps(said('the thing a (purple)'), facts)).toEqual([]);
    expect(sceneGaps(said('the thing'), facts)).toEqual(['The Thing A (purple)']);
    expect(sceneGaps(said('the thing ab'), facts)).toEqual(['The Thing A (purple)']);
  });
  test('a mark counts only as whole words, and a mover only inside the shot it moves in', () => {
    const two = normalizeScene(scene([{ id: 'cam2', type: 'camera', name: 'Camera 2', x: 0, y: -4, facing: 0, lens: 35, height: 1.5, order: 2, seconds: 6 }]));
    const facts = shotFacts(two);
    const [a, b] = facts.map((f) => f.camera.seconds);
    expect(sceneGaps(`Shot 1 (${a} s): the red figure walks to the grey table. Cut to Shot 2 (${b} s): the red figure at the grey table.`, facts)).toEqual([]);
    expect(sceneGaps(`Shot 1 (${a} s): the grey table stands alone. Cut to Shot 2 (${b} s): the red figure at the grey table.`, facts)).toEqual(['the red figure walks to the table, in Shot 1']);
    expect(sceneGaps(`Shot 1 (${a} s): the red figure walks to the grey tablecloth. Cut to Shot 2 (${b} s): the red figure waits.`, facts)).toEqual(['the grey table']);
    expect(sceneGaps(`Shot 1 (${a} s): the reddish figures walk to the grey table. Cut to Shot 2 (${b} s): nothing.`, facts)).toEqual(['the red figure', 'the red figure walks to the table, in Shot 1']);
  });
  test('a camera tracking alongside a walker keeps them in the same part of the frame', () => {
    const s = normalizeScene({ elements: [
      { id: 'cam', type: 'camera', name: 'Track', x: -6, y: -3, facing: 0, lens: 50, move: 'track', path: [{ x: 6, y: -3 }], seconds: 10, order: 1 },
      { id: 'pc', type: 'character', name: 'Person C', x: -6, y: 0, moves: [{ step: 1, x: 6, y: 0, action: 'walks' }] },
    ] });
    const [shot] = shotFacts(s);
    expect(shot.moves[0].kinds).toEqual(['stays in place in frame']);
    expect(shot.moves[0].to).toMatchObject({ inFrame: true, where: 'centre' });
  });
  test('a long wall is placed and measured by the part of it in frame', () => {
    const s = normalizeScene(scene());
    const p = { x: 0, y: 0, z: 1.5, facing: 0, lens: 35, tilt: 0 };
    // a 20 m wall running away on the right: its nearest visible stretch, not its middle 10 m off
    const wall = { type: 'set', x: 3, y: 10, w: 0.3, d: 20, h: 3 };
    const out = seen(s, wall, p);
    expect(out).toMatchObject({ inFrame: true, where: 'right' });
    expect(out.distance).toBeLessThan(6);
    // the same wall turned to run beside the camera, entirely outside its view
    expect(seen(s, { ...wall, x: 12, y: 1, w: 20, d: 0.3, facing: 90 }, p).inFrame).toBe(false);
  });
  test('a lens is always described, never only a number', () => {
    expect(lensWords(150)).toMatch(/^a telephoto lens: a narrow view/);
    expect(lensWords(200)).toMatch(/long telephoto/);
    expect(lensWords(200)).not.toMatch(/200/);
    expect([8, 20, 21, 35, 50, 85, 135, 800].map(lensStep)).toEqual(['lens-ultra-wide', 'lens-ultra-wide', 'lens-wide', 'lens-moderately-wide', 'lens-normal', 'lens-short-telephoto', 'lens-telephoto', 'lens-long-telephoto']);
  });
});
