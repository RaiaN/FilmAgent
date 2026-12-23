// WHICH COPY OF THE PROMPT FILES A CALL USES: on a dev server, where the code of an open page is
// replaced as its files change, the wording that is on disk now; elsewhere the one the page came with.
const file = (words) => ({ ok: true, json: async () => ({ skills: [{ id: 'x', text: `## step: ask\n\n${words}\n` }] }) });
const env = process.env.NODE_ENV;
const load = (mode) => { process.env.NODE_ENV = mode; jest.resetModules(); return require('../utils/film/skills'); };
let now;
beforeEach(() => { now = 1e12; jest.spyOn(Date, 'now').mockImplementation(() => now); });
afterEach(() => { process.env.NODE_ENV = env; delete global.fetch; jest.restoreAllMocks(); });

describe('the prompt files a call uses', () => {
  test('on a dev server a changed file is used by the next call; calls made together read once', async () => {
    const { promptStep } = load('development');
    global.fetch = jest.fn(async () => file('Answer in JSON.'));
    expect(await Promise.all([promptStep('x', 'ask'), promptStep('x', 'ask')])).toEqual(['Answer in JSON.', 'Answer in JSON.']);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    global.fetch = jest.fn(async () => file('Answer in lines.'));
    now += 60000;
    expect(await promptStep('x', 'ask')).toBe('Answer in lines.');
    // files that cannot be read are said, and read at the next call
    global.fetch = jest.fn(async () => ({ ok: false, status: 500 }));
    now += 60000;
    await expect(promptStep('x', 'ask')).rejects.toThrow('answered 500');
    global.fetch = jest.fn(async () => file('Answer in rows.'));
    expect(await promptStep('x', 'ask')).toBe('Answer in rows.');
  });
  test('in production the page keeps the wording its own code came with; files handed over are never read again', async () => {
    const page = load('production');
    let reads = 0;
    global.fetch = async () => { reads += 1; return file('One.'); };
    await page.promptStep('x', 'ask');
    now += 60000;
    expect(await page.promptStep('x', 'ask')).toBe('One.');
    expect(reads).toBe(1);
    const server = load('development');
    server.primeSkills([{ id: 'x', text: '## step: ask\n\nFrom disk.\n' }]);
    expect(await server.promptStep('x', 'ask')).toBe('From disk.');
    expect(reads).toBe(1);
  });
});
