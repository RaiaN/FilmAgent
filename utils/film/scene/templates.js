// SCENE TEMPLATES: six staple setups to start a FilmJam layout from, in the scene format (format.js):
// metres, x to the right, y to the north, facing in compass degrees. People are A, B and C. Every
// camera of a setup stands on one side of the line between the people it covers. A template is staging
// only: it names no place, so the scene's title stays the director's.
import { normalizeScene } from './format';

const cam = (id, name, order, x, y, facing, lens, more = {}) => ({ id, type: 'camera', name, x, y, facing, lens, height: 1.5, move: 'static', order, ...more });
const person = (name, color, x, y, facing, moves = []) => ({ id: name.toLowerCase(), type: 'character', name, color, x, y, facing, moves: moves.map(([mx, my, action], i) => ({ step: i + 1, x: mx, y: my, action })) });
const piece = (id, type, preset, x, y, facing = 0) => ({ id, type, name: preset[0].toUpperCase() + preset.slice(1), preset, color: 'grey', x, y, facing });

const SETUPS = [
  // A and B 1.2 m apart, facing each other; a master square to the line and a 50 mm over each shoulder.
  { key: 'talk', name: 'Two people talking', seconds: 12, elements: [
    cam('cam1', 'Master', 1, 0, -3.5, 0, 35),
    cam('cam2', "Over A's shoulder", 2, -1.5, -0.6, 74, 50, { height: 1.6 }),
    cam('cam3', "Over B's shoulder", 3, 1.5, -0.6, 286, 50, { height: 1.6 }),
    person('A', 'red', -0.6, 0, 90),
    person('B', 'blue', 0.6, 0, 270),
  ] },
  // Side by side for 12 m at walking pace; the camera leads them, 3 m ahead, tracking backward.
  { key: 'walk', name: 'Walk and talk', seconds: 10, elements: [
    cam('cam1', 'Leading', 1, -3, 0, 270, 35, { move: 'track', path: [{ x: 9, y: 0 }] }),
    person('A', 'red', -6, 0.45, 90, [[6, 0.45, 'walks alongside B']]),
    person('B', 'blue', -6, -0.45, 90, [[6, -0.45, 'walks alongside A']]),
  ] },
  // B waits in the room; A comes in through the open door in the far wall and walks up. A wide holds
  // the door and B, then a single on A, both from the same side of the line between them.
  { key: 'entrance', name: 'Entrance', seconds: 10, elements: [
    cam('cam1', 'Wide', 1, -2, -2.5, 30, 28),
    cam('cam2', 'On A', 2, -1.2, 0.2, 60, 50, { height: 1.55 }),
    person('A', 'red', 0, 5.2, 180, [[0, 2.8, 'comes in through the door'], [0.8, 1.3, 'walks up to B']]),
    person('B', 'blue', 0.8, 0, 0),
    piece('wall1', 'set', 'wall', -2.45, 4),
    piece('wall2', 'set', 'wall', 2.45, 4),
    piece('door1', 'set', 'door', 0.45, 3.55, 90),
  ] },
  // A and B at the ends of the table, C at its far side; a wide and a 50 mm single on each, every
  // camera on the near side of the table.
  { key: 'table', name: 'Around a table', seconds: 16, elements: [
    cam('cam1', 'Wide', 1, 0, -3.4, 0, 28),
    cam('cam2', 'On A', 2, 0.7, -1.2, 302, 50),
    cam('cam3', 'On B', 3, -0.7, -1.2, 58, 50),
    cam('cam4', 'On C', 4, 0, -1.6, 0, 50),
    person('A', 'red', -1.2, 0, 90),
    person('B', 'blue', 1.2, 0, 270),
    person('C', 'green', 0, 0.9, 180),
    piece('table1', 'prop', 'table', 0, 0),
  ] },
  // A walks 10 m away; the camera follows 2.5 m behind on a wide lens.
  { key: 'follow', name: 'Follow', seconds: 10, elements: [
    cam('cam1', 'Following', 1, 0, -2.5, 0, 28, { move: 'track', path: [{ x: 0, y: 7.5 }] }),
    person('A', 'red', 0, 0, 0, [[0, 10, 'walks ahead']]),
  ] },
  // A faces the camera; it pushes from a full shot at 5 m to a close-up at 1.8 m.
  { key: 'push', name: 'Push in', seconds: 8, elements: [
    cam('cam1', 'Push in', 1, 0, -5, 0, 50, { move: 'push', push: 3.2 }),
    person('A', 'red', 0, 0, 180),
  ] },
];

export const TEMPLATES = SETUPS.map(({ key, name, seconds, elements }) => ({ key, name, scene: normalizeScene({ title: '', ratio: '16:9', seconds, elements }) }));
