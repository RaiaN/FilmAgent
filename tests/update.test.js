const { isNewer } = require('../utils/film/update');
const { version } = require('../package.json');

const ask = async (answer) => {
  jest.resetModules();
  global.fetch = jest.fn(answer);
  const handler = require('../pages/api/film/update').default;
  const call = async () => {
    const out = {};
    const res = { status: (s) => { out.status = s; return res; }, json: (b) => { out.body = b; return res; } };
    await handler({}, res);
    return out;
  };
  return { first: await call(), second: await call(), asked: global.fetch.mock.calls.length };
};
const github = (v) => async () => ({ ok: true, json: async () => ({ version: v }) });

describe('update available', () => {
  const real = global.fetch;
  afterAll(() => { global.fetch = real; });
  test('versions compare as numbers', () => {
    expect([isNewer('2.10.0', '2.9.9'), isNewer('3.0.0', '2.9.9'), isNewer('2.3.0', '2.3.0'), isNewer('2.2.9', '2.3.0')]).toEqual([true, true, false, false]);
    expect(() => isNewer(undefined, '2.3.0')).toThrow(/not a version/);
  });
  test('a higher version on GitHub is an update, asked for once an hour', async () => {
    const { first, asked } = await ask(github('999.0.0'));
    expect(first).toEqual({ status: 200, body: { current: version, latest: '999.0.0', available: true, url: 'https://github.com/RaiaN/FilmAgent' } });
    expect(asked).toBe(1);
  });
  test('the same version is not', async () => {
    expect((await ask(github(version))).first.body.available).toBe(false);
  });
  test('a failed check says so and is asked again', async () => {
    const { first, asked } = await ask(async () => ({ ok: false, status: 503 }));
    expect(first).toEqual({ status: 502, body: { current: version, error: 'Could not check for an update: GitHub answered 503' } });
    expect(asked).toBe(2);
  });
});
