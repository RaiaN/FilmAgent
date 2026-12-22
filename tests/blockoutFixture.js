// A BLOCKOUT FOR THE TESTS: a small scene as the planner answers it, and a file store in memory.
const { emptyScene } = require('../utils/film/filmblock/film');
const { editScene } = require('../utils/film/filmblock/agent-scene');
const { packScene } = require('../utils/film/filmblock/files');
const { bakeCamera, orientCamera } = require('../utils/film/filmblock/camera-motion');

const person = (name, at) => ({ op: 'create', ref: `@${name}`, kind: 'Human figure', name, set: { px: at[0], py: at[1], category: 'People' } });
const camera = (name, at, target) => [
  { op: 'create', ref: `@${name}`, kind: 'Camera', name, set: { px: at[0], py: at[1], pz: 1.5, lens: 28 } },
  { op: 'orientCamera', camera: `@${name}`, aim: { target: `@${target}`, localOffset: [0, 0, 1.2] } },
];
// Dan stands, a crate beside him, one camera on him.
const OPS = [
  person('Dan', [0, 0]),
  { op: 'create', ref: '@crate', kind: 'Cube', name: 'Crate', set: { px: 1.5, pz: 0.5 } },
  ...camera('Wide', [0, -6], 'Dan'),
  { op: 'scene', set: { camera: '@Wide' } },
];
const answer = (ops = OPS, message = 'Dan stands by a crate.') => JSON.stringify({ message, ops });
const sceneOf = (ops = OPS, seconds = 8) => {
  const scene = emptyScene('Harbour', seconds);
  editScene(scene, ops, scene.start, { bakeCamera, orientCamera });
  return scene;
};
const memoryFiles = () => {
  const kept = new Map();
  return {
    kept,
    keep: async (dataUrl) => { const url = `/api/film/media?key=f${kept.size + 1}.json`; kept.set(url, Buffer.from(dataUrl.split(',')[1], 'base64')); return url; },
    read: async (url) => kept.get(url),
  };
};
const formOf = (files, scene = sceneOf()) => packScene(scene, files.keep);

module.exports = { OPS, answer, camera, formOf, memoryFiles, person, sceneOf };
