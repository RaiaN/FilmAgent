/**
 * @jest-environment node
 */
// SAVING A FILM: a tab that lost its state never overwrites a film that holds work, and the film tools
// can save a first plan or a reset talk.
const mockStore = new Map();
jest.mock('../utils/server/tosUpload', () => ({
  getServerTosConfig: () => ({}),
  hasServerTosConfig: () => true,
  putTosObject: async ({ objectKey, buffer }) => { mockStore.set(objectKey, buffer); },
  headTosObject: async ({ objectKey }) => ({ exists: mockStore.has(objectKey) }),
  downloadTosObject: async ({ objectKey }) => {
    if (!mockStore.has(objectKey)) throw new Error('404');
    if (mockStore.get(objectKey) === 'unreadable') throw new Error('timeout');
    return { buffer: mockStore.get(objectKey) };
  },
}));
const { default: cloud } = require('../pages/api/film/cloud');
const { forgetManifest } = require('../utils/server/filmManifests');
const { emptyStudio } = require('../utils/film/studio/model');

const save = async (project, more = {}) => {
  const out = {};
  const res = { status: (code) => { out.code = code; return res; }, json: (body) => { out.body = body; return res; } };
  await cloud({ method: 'POST', body: { project, writer: 'tools', baseRevision: null, ...more } }, res);
  return out;
};
const PLAN = { id: 'plan-1', at: 1, steps: [{ n: 1, key: 's1', tool: 'cast', args: {}, needs: [], on: true, state: 'waiting' }] };
const film = (id, studio = {}, more = {}) => ({ id, title: 'A film', studio: { ...emptyStudio(), ...studio }, ...more });

test('the first thing kept in a new film can be a plan, and it can be put away again', async () => {
  const made = await save(film('film-new'));
  const planned = await save(film('film-new', { plan: PLAN }), { baseRevision: made.body.revision });
  expect(planned.code).toBe(200);
  expect((await save(film('film-new', { plan: { at: 2, steps: [] } }), { baseRevision: planned.body.revision })).code).toBe(200);
});

test('a talk that is all a film holds can be reset', async () => {
  const made = await save(film('film-talk', {}, { session: [{ type: 'you', text: 'Hello' }] }));
  expect((await save(film('film-talk', {}, { session: [] }), { baseRevision: made.body.revision })).code).toBe(200);
});

test('a tab that lost its state does not overwrite the film, and nothing empty replaces one that could not be read', async () => {
  const made = await save(film('film-full', { script: 'A door opens.' }), { writer: 'tab' });
  const lost = await save(film('film-full'), { writer: 'tab', baseSavedAt: made.body.savedAt });
  expect([lost.code, lost.body.error]).toEqual([409, expect.stringContaining('EMPTY board')]);
  mockStore.set('projects/film-away/project.json', 'unreadable');
  forgetManifest('film-away');
  expect((await save(film('film-away'))).code).toBe(409);
  expect(mockStore.get('projects/film-away/project.json')).toBe('unreadable');
});
