// FILMJAM'S PALETTE: with nothing selected the panel beside the board holds the film's cast, everything
// the board can hold and the templates. A tile adds on a click or where it is dropped.
import fs from 'fs';
import path from 'path';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { SceneBoard } from '../components/film/SceneBoard';
import { PRESETS, normalizeScene, sceneProblems } from '../utils/film/scene/format';
import { TEMPLATES } from '../utils/film/scene/templates';

global.IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => {};
// The board's screen → metres: a pointer at 10 px per metre, the origin at the window's corner.
SVGSVGElement.prototype.createSVGPoint = () => ({ x: 0, y: 0, matrixTransform() { return { x: this.x / 10, y: this.y / 10 }; } });
SVGSVGElement.prototype.getScreenCTM = () => ({ a: 10, inverse: () => ({}) });

const CAST = [
  { name: 'C1', type: 'image', status: 'done', url: 'morwen.png', group: 'cast', lead: true, title: 'Morwen', mention: 'Morwen' },
  { name: 'C2', type: 'image', status: 'done', url: 'old.png', group: 'cast', lead: false, title: 'Morwen', mention: 'C2' },
  { name: 'C3', type: 'image', status: 'done', url: 'harbour.png', group: 'place', lead: true, title: 'The Harbour', mention: 'The-Harbour' },
];
const mount = async (props = {}) => {
  localStorage.clear();
  const box = document.createElement('div');
  document.body.appendChild(box);
  await act(async () => { createRoot(box).render(<SceneBoard project="p1" say={async () => {}} tool={async () => ({})} {...props} />); });
  return box;
};
const click = (el) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const fire = (el, type, more) => act(async () => { el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), more)); });
const tileOf = (box, label) => [...box.querySelectorAll('.fj-tool')].find((t) => t.textContent === label);
const panelOf = (box) => [...box.querySelectorAll('b')].find((b) => b.textContent === 'Add').parentElement;
const board = () => JSON.parse(localStorage.getItem('film-scene-draft:p1')).scene;
const NAMES = ['Character', 'Camera', ...Object.keys(PRESETS).map((p) => p[0].toUpperCase() + p.slice(1))];

describe('scene templates', () => {
  test('six setups, each a valid scene that normalizing leaves as it is, with a camera and a person', () => {
    expect(TEMPLATES.map((t) => t.name)).toEqual(['Two people talking', 'Walk and talk', 'Entrance', 'Around a table', 'Follow', 'Push in']);
    expect(new Set(TEMPLATES.map((t) => t.key)).size).toBe(6);
    TEMPLATES.forEach((t) => {
      expect(sceneProblems(t.scene)).toEqual([]);
      expect(normalizeScene(t.scene)).toEqual(t.scene);
      expect(t.scene.elements.some((e) => e.type === 'camera')).toBe(true);
      expect(t.scene.elements.some((e) => e.type === 'character')).toBe(true);
      expect(t.scene.title).toBe('');
    });
  });
  test('people are A, B and C, and a move says a plain verb phrase', () => {
    const people = TEMPLATES.flatMap((t) => t.scene.elements.filter((e) => e.type === 'character'));
    expect([...new Set(people.map((p) => p.name))].sort()).toEqual(['A', 'B', 'C']);
    people.flatMap((p) => p.moves).forEach((m) => expect(m.action).toMatch(/^(walks|comes) [a-zA-Z ]+$/));
  });
  test('every camera of a dialogue stands on one side of the line between its people', () => {
    ['talk', 'entrance', 'table'].forEach((key) => {
      const els = TEMPLATES.find((t) => t.key === key).scene.elements;
      const end = (p) => p.moves[p.moves.length - 1] || p;
      const [a, b] = ['A', 'B'].map((n) => end(els.find((e) => e.name === n)));
      const sides = els.filter((e) => e.type === 'camera').map((c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)));
      expect(new Set(sides).size).toBe(1);
    });
  });
});

describe('the FilmJam palette', () => {
  test('nothing selected: Cast, Add and Templates tiles, and no other words', async () => {
    const box = await mount({ results: CAST });
    expect(panelOf(box).textContent).toBe(['Cast', 'Morwen', 'Add', ...NAMES, 'Templates', ...TEMPLATES.map((t) => t.name)].join(''));
    expect(tileOf(box, 'Morwen').querySelector('img').getAttribute('src')).toBe('morwen.png');
    NAMES.forEach((n) => expect(tileOf(box, n).querySelector('svg')).toBeTruthy());
    TEMPLATES.forEach((t) => {
      const count = (type) => t.scene.elements.filter((e) => e.type === type).length;
      const drawn = (shape) => tileOf(box, t.name).querySelectorAll(`svg ${shape}`).length;
      expect([drawn('polygon'), drawn('circle') - drawn('polygon'), drawn('rect')]).toEqual([count('camera'), count('character'), count('set') + count('prop')]);
    });
    expect(panelOf(box).querySelectorAll('[title]').length).toBe(0);
  });
  test('a film with no cast has no Cast section', async () => {
    const box = await mount({ results: CAST.slice(2) });
    expect(panelOf(box).textContent.startsWith('Add')).toBe(true);
  });
  test('the board has no floating toolbar: the palette is the one way in', async () => {
    const box = await mount();
    expect(box.textContent).not.toContain('Object ▾');
    expect([...box.querySelector('svg[preserveAspectRatio]').parentElement.querySelectorAll('.fj-tool')].map((t) => t.textContent)).toEqual(['−', '+', 'Fit', 'Hide panel']);
    const src = fs.readFileSync(path.join(__dirname, '..', 'components', 'film', 'SceneBoard.js'), 'utf8');
    ['Dropdown', 'Menu', 'from the toolbar'].forEach((word) => expect(src).not.toContain(word));
  });
  test('a click on an Add tile adds that element at the middle of the view and opens its settings', async () => {
    const box = await mount();
    await click(tileOf(box, 'Table'));
    expect(board().elements[1]).toMatchObject({ id: 'table1', type: 'prop', preset: 'table', name: 'Table', x: 0, y: 2, ...PRESETS.table });
    expect(box.textContent).toContain('Delete');
    expect(box.textContent).not.toContain('Templates');
    const again = await mount();
    await click(tileOf(again, 'Character'));
    expect(board().elements[1]).toMatchObject({ id: 'character1', type: 'character', name: 'Character 1', color: 'red', x: 0, y: 2 });
    const third = await mount();
    await click(tileOf(third, 'Camera'));
    expect(board().elements[1]).toMatchObject({ id: 'camera1', type: 'camera', name: 'Camera 2', order: 2, x: 0, y: -4 });
    await click(tileOf(await mount(), 'Wall'));
    expect(board().elements[1]).toMatchObject({ type: 'set', preset: 'wall' });
  });
  test('a cast tile adds a character under that name, looking like that plate', async () => {
    const box = await mount({ results: CAST });
    await click(tileOf(box, 'Morwen'));
    expect(board().elements[1]).toMatchObject({ type: 'character', name: 'Morwen', plate: 'Morwen', x: 0, y: 2 });
    expect(sceneProblems(board())).toEqual([]);
    expect(box.querySelector('[aria-label="Looks like"]').textContent).toContain('@Morwen');
  });
  test('a tile dragged onto the board lands where it is dropped', async () => {
    const box = await mount({ results: CAST });
    const plan = box.querySelector('svg[preserveAspectRatio]');
    expect(tileOf(box, 'Car').draggable).toBe(true);
    const dataTransfer = { setData: jest.fn() };
    await fire(tileOf(box, 'Car'), 'dragstart', { dataTransfer });
    expect(dataTransfer.setData).toHaveBeenCalledWith('text/plain', 'Car');
    await fire(plan, 'drop', { clientX: 31, clientY: -42 });
    expect(board().elements[1]).toMatchObject({ preset: 'car', x: 3.1, y: 4.2 });
    await fire(plan, 'drop', { clientX: 0, clientY: 0 });
    expect(board().elements.length).toBe(2);
    await fire(document.body, 'keydown', { key: 'Escape' });
    await fire(tileOf(box, 'Morwen'), 'dragstart', { dataTransfer });
    await fire(plan, 'drop', { clientX: -20, clientY: 10 });
    expect(board().elements[2]).toMatchObject({ type: 'character', name: 'Morwen', plate: 'Morwen', x: -2, y: -1 });
    await fire(document.body, 'keydown', { key: 'Escape' });
    await fire(tileOf(box, 'Camera'), 'dragstart', { dataTransfer });
    await fire(plan, 'drop', { clientX: 50, clientY: 50 });
    expect(board().elements[3]).toMatchObject({ type: 'camera', x: 5, y: -5 });
  });
  test('a click on a template puts its staging on the board, the title kept', async () => {
    const box = await mount();
    const talk = TEMPLATES.find((t) => t.key === 'talk');
    const title = box.querySelector('input[aria-label="Shot title"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(title, 'The quarrel');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(tileOf(box, talk.name));
    expect(board().title).toBe('The quarrel');
    expect(board().elements).toEqual(talk.scene.elements);
    expect(board().seconds).toBe(talk.scene.seconds);
    expect(sceneProblems(board())).toEqual([]);
    expect(box.textContent).not.toContain('Back to the board you had');
  });
  test('a board in progress is kept when a template takes its place, while templates are tried', async () => {
    const box = await mount();
    await click(tileOf(box, 'Tree'));
    await fire(document.body, 'keydown', { key: 'Escape' });
    const mine = board();
    await click(tileOf(box, 'Follow'));
    await click(tileOf(box, 'Push in'));
    expect(board().elements).toEqual(TEMPLATES.find((t) => t.key === 'push').scene.elements);
    const back = [...box.querySelectorAll('[role="button"]')].find((b) => b.textContent === 'Back to the board you had');
    expect(back.parentElement.textContent).toBe('Back to the board you had');
    await click(back);
    expect(board()).toEqual(mine);
    expect(box.textContent).not.toContain('Back to the board you had');
  });
});

describe('the FilmJam passes', () => {
  const placed = { title: 'Hill', ratio: '16:9', seconds: 8, elements: [{ id: 'ines', type: 'character', name: 'Ines', color: 'red', x: 0, y: 0, facing: 0, moves: [] }] };
  const plan = (name, scene) => ({ name, type: 'plan', shot: '030', scene: normalizeScene(scene), url: 'p.png' });
  const passOf = (box, p) => box.querySelector(`[data-pass="${p}"]`);
  test('a layout of a shot has the three passes, each ready to run again at any time', async () => {
    const box = await mount({ plans: [plan('P1', placed)], open: { name: 'P1', at: 1 } });
    expect(['place', 'moves', 'cameras'].map((p) => passOf(box, p).textContent)).toEqual(['Place', 'Moves', 'Cameras']);
    expect(['place', 'moves', 'cameras'].some((p) => passOf(box, p).disabled)).toBe(false);
  });
  test('the panel hides and comes back; picking something on the board brings it back', async () => {
    const box = await mount({ plans: [plan('P1', placed)], open: { name: 'P1', at: 1 } });
    await click(box.querySelector('[data-panel-toggle]'));
    expect(box.querySelector('[data-panel]')).toBeNull();
    await click(box.querySelector('[data-panel-toggle]'));
    expect(box.querySelector('[data-panel]')).not.toBeNull();
  });
  test('a pass on an unchanged board asks for it in the chat; a changed board is kept first, so the pass reads the change', async () => {
    const said = []; const tools = [];
    const say = async (t) => { said.push(t); };
    const tool = async (name, args) => { tools.push([name, args.from]); return { name: 'P2', shot: '030' }; };
    const box = await mount({ plans: [plan('P1', placed)], open: { name: 'P1', at: 1 }, say, tool });
    await click(passOf(box, 'moves'));
    expect(said).toEqual(['Moves pass for shot 030']);
    expect(tools).toEqual([]);
    await click(tileOf(box, 'Character'));
    await click(passOf(box, 'moves'));
    expect(tools).toEqual([['save_scene', 'P1']]);
    expect(said[1]).toBe('Moves pass for shot 030');
  });
  test('a board that is no shot\'s layout shows no passes', async () => {
    const box = await mount();
    expect(passOf(box, 'place')).toBeNull();
  });
});

describe('FilmJam follows the film', () => {
  test('a board whose plan is archived empties', async () => {
    const scene = { title: 'Hill', ratio: '16:9', seconds: 8, elements: [{ id: 'ines', type: 'character', name: 'Ines', color: 'red', x: 0, y: 0, facing: 0, moves: [] }] };
    const plan = { name: 'P1', type: 'plan', shot: '030', scene: normalizeScene(scene), url: 'p.png' };
    const box = document.createElement('div');
    document.body.appendChild(box);
    localStorage.clear();
    const root = createRoot(box);
    const draw = (plans) => act(async () => { root.render(<SceneBoard project="p1" say={async () => {}} tool={async () => ({})} plans={plans} open={{ name: 'P1', at: 1 }} />); });
    await draw([plan]);
    expect(board().elements.some((e) => e.name === 'Ines')).toBe(true);
    await draw([]);
    expect(board().elements.some((e) => e.name === 'Ines')).toBe(false);
  });
});
