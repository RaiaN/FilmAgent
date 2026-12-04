/**
 * @jest-environment node
 */
// THE RUN'S LIMITS: what holds whatever the model decides.
import { STATE_CAPS, agentSkill, createRunRules, filmStateLines } from '../utils/film/agentRules.mjs';

const { method, say } = agentSkill(require('fs').readFileSync(require('path').join(__dirname, '..', 'skills', 'agent', 'film-agent', 'SKILL.md'), 'utf8'));

const limits = { calls: 5, failedRenders: 2, errors: 2, hardStopAfter: 2 };

describe("the agent's skill file", () => {
  test('its method ends where its steps begin, and words put in a slot are never read as slots', () => {
    expect(method).toMatch(/^You make films for a director/);
    expect(method).not.toContain('## step:');
    expect(say('edit-picture', { mention: 'R1', words: 'make {mention} red' })).toBe('Edit @R1: make {mention} red');
    expect(() => say('no-such-step')).toThrow(/no "## step: no-such-step" section/);
  });
});

describe("the film's state with a message", () => {
  const film = {
    name: 'A film',
    script: 'SCRIPTWORD one two three',
    cast_and_world: [{ id: 'e1', name: 'First', kind: 'character', description: 'DESCWORD', plate: 'R3' }, { id: 'e2', name: 'Second', kind: 'location', description: '', plate: null }],
    shots: [
      { shot: '010', title: 'Opening', planned: true, seconds: 8, text: 'SHOTWORD', sheet: true, take: 'T2', picked: true },
      { shot: '020', title: 'Second shot', planned: true, seconds: 10, text: '', sheet: false, take: null, gone_from_cast_and_world: 'This text names @Third.' },
      { shot: '025', title: '', planned: false, sheet: false, take: 'T5', picked: false },
      { shot: 'A12', title: '', planned: false, sheet: false, take: null },
    ],
    results: [
      { name: 'T3', type: 'video', status: 'running', about: 'ABOUTWORD' },
      { name: 'P1', type: 'plan', status: 'review', label: 'a label', shot: '010' },
      { name: 'P2', type: 'plan', status: 'review', label: 'a label' },
      { name: 'T2', type: 'video', status: 'review' },
      { name: 'R4', type: 'image', status: 'failed', error: 'ERRORWORD' },
      { name: 'R3', type: 'image', status: 'review' },
    ],
  };
  test('names, ids, numbers and statuses, and none of the film\'s text', () => {
    const state = filmStateLines(film).join('\n');
    expect(state).toBe([
      'film: A film',
      'script: 4 words',
      'cast_and_world: 2',
      '- First | character | plate R3',
      '- Second | location | plate none',
      'shots: 4',
      '- 010 | Opening | 8 s | sheet yes | take T2 picked',
      '- 020 | Second shot | 10 s | sheet no | take none',
      '- 025 | take T5 newest',
      '- A12 | take none',
      'gone_from_cast_and_world, shot 020: This text names @Third.',
      'results: 6',
      '- image: R3',
      '- video: T2',
      '- plan: P1 (010), P2 (a label)',
      '- running: T3 (video)',
      '- failed: R4 (image)',
    ].join('\n'));
    ['SCRIPTWORD', 'DESCWORD', 'SHOTWORD', 'ABOUTWORD', 'ERRORWORD'].forEach((word) => expect(state).not.toContain(word));
    expect(filmStateLines({ name: 'Empty' })).toEqual(['film: Empty', 'script: none', 'cast_and_world: 0', 'shots: 0', 'results: 0']);
  });
  test('a big film stays bounded: every shot is one short line up to the cap, those with no picked take first, and long lists count the rest', () => {
    const many = (n, make) => Array.from({ length: n }, (x, i) => make(i + 1));
    const big = {
      name: 'Big',
      script: 'word '.repeat(50000),
      cast_and_world: many(200, (i) => ({ id: `e${i}`, name: `Element ${i}`, kind: 'prop', plate: `R${i}` })),
      shots: many(300, (i) => ({ shot: String(i * 10).padStart(3, '0'), title: `Shot title ${i} ${'x'.repeat(400)}`, planned: true, seconds: 8, text: 'y'.repeat(2000), sheet: true, take: `T${i}`, picked: i <= 200, gone_from_cast_and_world: 'z'.repeat(900) })),
      results: [...many(2000, (i) => ({ name: `R${i}`, type: 'image', status: i % 3 ? 'review' : 'failed' })), ...many(900, (i) => ({ name: `T${i}`, type: 'video', status: i % 4 ? 'review' : 'running' })), ...many(100, (i) => ({ name: `P${i}`, type: 'plan', status: 'review', label: 'l'.repeat(300) }))],
    };
    const lines = filmStateLines(big);
    const state = lines.join('\n');
    expect(state.length).toBeLessThan(20000);
    const shotLines = lines.slice(lines.indexOf('shots: 300') + 1, lines.indexOf('shots: 300') + 1 + STATE_CAPS.shots);
    expect(shotLines.every((l) => l.length < 110)).toBe(true);
    expect(shotLines.slice(0, 100).every((l) => l.endsWith('newest'))).toBe(true);
    expect(shotLines[0]).toMatch(/^- 2010 \| /);
    expect(shotLines.slice(100).every((l) => l.endsWith('picked'))).toBe(true);
    const small = filmStateLines({ ...big, shots: big.shots.slice(0, STATE_CAPS.shots) });
    expect(small.filter((l) => / \| take T\d+ (picked|newest)$/.test(l))).toHaveLength(STATE_CAPS.shots);
    expect(small[small.indexOf(`shots: ${STATE_CAPS.shots}`) + 1]).toMatch(/^- 010 \| /);
    expect(lines).toContain('script: 50000 words');
    expect(lines).toContain(`(+${200 - STATE_CAPS.elements})`);
    expect(lines).toContain(`(+${300 - STATE_CAPS.shots})`);
    expect(lines).toContain(`(+${300 - STATE_CAPS.gone})`);
    expect(lines.find((l) => l.startsWith('- image: '))).toMatch(/^- image: R1, R2, .*, \(\+\d+\)$/);
    expect(lines.find((l) => l.startsWith('- running: ')).split(', ')).toHaveLength(STATE_CAPS.unfinished + 1);
    expect(lines.find((l) => l.startsWith('- plan: ')).split(', ')).toHaveLength(STATE_CAPS.layouts + 1);
  });
  test('the words around it are the skill file\'s, and the harness has none of its own', () => {
    expect(say('film-state', { state: 'film: A film' })).toMatch(/^The film as it is now\..*\nfilm: A film$/s);
    expect(method).toContain("The film's state comes with each message");
    const harness = require('fs').readFileSync(require('path').join(__dirname, '..', 'scripts', 'film-agent.mjs'), 'utf8');
    expect(harness).toContain("say('film-state', { state: filmStateLines(out).join('\\n') })");
    expect(harness).not.toContain('The film as it is now');
  });
});

describe('a run', () => {
  test('after two failed renders no render starts, and the rest still works', () => {
    const r = createRunRules(say, limits);
    expect(r.before('generate_video')).toBe('');
    r.after('generate_video', { name: 'T1', status: 'failed' });
    expect(r.before('edit_video')).toBe('');
    r.after('wait', { results: [{ name: 'T1', status: 'failed' }, { name: 'T2', status: 'failed' }] });
    expect(r.before('generate_video')).toContain('2 renders failed in this run (T1, T2)');
    expect(r.before('finish')).toContain('Start no more work');
    expect(r.before('look')).toBe('');
  });
  test('a render that finishes does not count', () => {
    const r = createRunRules(say, limits);
    r.after('wait', { results: [{ name: 'T1', status: 'done' }, { name: 'T2', status: 'running' }] });
    expect(r.stats().failed).toEqual([]);
  });
  test('renders that failed before this run, read in the film, do not count', () => {
    const r = createRunRules(say, limits);
    r.after('list_project', { results: [{ name: 'R7', status: 'failed' }, { name: 'R9', status: 'failed' }] });
    expect(r.stats().failed).toEqual([]);
    expect(r.before('previz_video')).toBe('');
  });
  test('the same refusal twice closes that tool, and only that tool', () => {
    const r = createRunRules(say, { ...limits, errors: 9 });
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
    r.error('edit_video', 'T1 is too short');
    r.error('edit_video', 'T1 is too short');
    expect(r.before('edit_video')).toBe('');
    now.mockReturnValue(7000);
    r.error('edit_video', 'T1 is too short');
    expect(r.before('edit_video')).toContain('edit_video is closed for this run: T1 is too short');
    now.mockRestore();
    expect(r.before('look')).toBe('');
  });
  test('a dropped connection is not a refusal: nothing closes and nothing counts', () => {
    const r = createRunRules(say, limits);
    ['fetch failed', 'fetch failed', 'fetch failed', 'manifest fetch failed: Client network socket disconnected before secure TLS connection was established'].forEach((m) => r.error('wait', m, {}));
    expect(r.before('wait')).toBe('');
    expect(r.stats().errors).toBe(0);
  });
  test('a refused source stays refused along any other route', () => {
    const r = createRunRules(say, { ...limits, errors: 9 });
    r.error('edit_video', 'T1 is 3 s. An edit takes 4 to 30 s.', { source: 'T1' });
    expect(r.before('generate_video', { video_refs: ['t1'] })).toContain("T1 was refused: T1 is 3 s");
    expect(r.before('generate_video', { video_refs: ['T2'] })).toBe('');
    expect(r.before('look', { name: 'T1' })).toBe('');
  });
  test('tool errors end the run', () => {
    const r = createRunRules(say, limits);
    r.error('a', 'one');
    r.error('b', 'two');
    expect(r.before('look')).toContain('2 tool errors');
  });
  test('past its call limit everything is refused, then the run is ended from outside', () => {
    const r = createRunRules(say, limits);
    for (let i = 0; i < 5; i += 1) expect(r.before('look')).toBe('');
    expect(r.before('look')).toContain('limit of 5 tool calls');
    expect(r.mustAbort()).toBe(false);
    r.before('look');
    r.before('look');
    expect(r.mustAbort()).toBe(true);
  });
});
