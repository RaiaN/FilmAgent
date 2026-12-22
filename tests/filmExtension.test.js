/**
 * @jest-environment node
 */
// FILMAGENT AS A PI EXTENSION: tools and commands reach Pi through its own registration calls, and a
// workbench is a request that waits for its answer.
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { FILM_COMMANDS, createWorkbenches, filmAgentExtension, resultToEdit } from '../scripts/film-agent-extension.mjs';
import { agentSkill } from '../utils/film/agentRules.mjs';

const { say } = agentSkill(require('fs').readFileSync(require('path').join(__dirname, '..', 'skills', 'agent', 'film-agent', 'SKILL.md'), 'utf8'));

const fakePi = () => {
  const tools = [];
  const commands = {};
  return { tools, commands, sendUserMessage: jest.fn(async () => {}), registerTool: (t) => tools.push(t), registerCommand: (n, c) => { commands[n] = c; } };
};
const setup = (openEdit = async () => ({ cancelled: true }), execute = async () => []) => {
  const pi = fakePi();
  const onError = jest.fn();
  filmAgentExtension({ tools: [{ name: 'look', description: 'See it', parameters: { type: 'object', properties: {} } }], execute, openEdit, onError, say })(pi);
  return { pi, onError };
};

describe('the extension', () => {
  test('registers the film tools and runs them through the harness', async () => {
    const execute = jest.fn(async () => [{ type: 'text', text: 'ok' }]);
    const { pi } = setup(undefined, execute);
    expect(pi.tools.map((t) => t.name)).toEqual(['look', 'open_edit', 'render_blockout']);
    expect(await pi.tools[0].execute('id', { name: 'T1' })).toEqual({ content: [{ type: 'text', text: 'ok' }], details: undefined });
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ name: 'look' }), { name: 'T1' });
  });
  test('registers the listed command, and /edit for the Edit control', () => {
    expect(Object.keys(setup().pi.commands)).toEqual(['edit', 'reset']);
  });
  test('/edit opens the workbench, then sends what came back, words unchanged', async () => {
    const openEdit = jest.fn(async () => ({ name: 'R1', mention: 'Morwen', words: 'make it red', marked: 'R5' }));
    const { pi } = setup(openEdit);
    await pi.commands.edit.handler('@Morwen make');
    expect(openEdit).toHaveBeenCalledWith('@Morwen', 'make');
    expect(pi.sendUserMessage.mock.calls[0][0]).toBe('Edit @Morwen: make it red\n\nAttached: R5 (the picture with their marks).');
  });
  test('an Edit request carries the film as it is when the director sends it', async () => {
    const send = async (openEdit) => {
      const pi = fakePi();
      const state = jest.fn(async () => 'THE FILM NOW');
      filmAgentExtension({ tools: [], execute: async () => [], openEdit, onError: () => {}, say, state })(pi);
      await pi.commands.edit.handler('@R34');
      expect(state).toHaveBeenCalledTimes(1);
      return pi.sendUserMessage.mock.calls[0][0];
    };
    expect(await send(async () => ({ name: 'R34', mention: 'R34', words: 'she is in a hurry', marked: 'R38' }))).toBe('Edit @R34: she is in a hurry\n\nAttached: R38 (the picture with their marks).\n\nTHE FILM NOW');
    expect(await send(async () => ({ kind: 'video', name: 'T1', mention: 'T1', map: 'R9', marks: [{ color: 'red', note: 'no rain' }] }))).toMatch(/^Edit @T1 [\s\S]*no rain[\s\S]*\n\nTHE FILM NOW$/);
  });
  test('a cancelled workbench sends nothing, and a wrong target says why', async () => {
    const quiet = setup();
    await quiet.pi.commands.edit.handler('@R1');
    expect(quiet.pi.sendUserMessage).not.toHaveBeenCalled();
    const wrong = setup(async () => { throw new Error('T1 is a video.'); });
    await wrong.pi.commands.edit.handler('@T1');
    expect(wrong.onError).toHaveBeenCalledWith('T1 is a video.');
  });
  test('/reset lets go of waiting work, stops the run, then starts a new Pi session', async () => {
    const pi = fakePi();
    const order = [];
    const mark = (name) => jest.fn(async () => { order.push(name); });
    const cancelWork = mark('cancel');
    const onReset = mark('reset');
    filmAgentExtension({ tools: [], execute: async () => [], openEdit: async () => ({}), onError: () => {}, say, cancelWork, onReset })(pi);
    await pi.commands.reset.handler('', { abort: mark('abort'), waitForIdle: mark('idle'), newSession: mark('new') });
    expect(order).toEqual(['cancel', 'abort', 'idle', 'new', 'reset']);
  });
  test('the listed commands are reset only', () => {
    expect(FILM_COMMANDS.map((c) => c.name)).toEqual(['reset']);
  });
  test('a blockout the agent makes opens in FilmBlock; one that failed opens nothing', async () => {
    const pi = fakePi();
    const openBlockout = jest.fn();
    const answers = [{ name: 'P3', shot: '020' }, { error: 'no camera' }];
    filmAgentExtension({ tools: [{ name: 'blockout', description: '', parameters: {} }], execute: async () => [{ type: 'text', text: JSON.stringify(answers.shift()) }], openEdit: async () => ({}), onError: () => {}, say, openBlockout })(pi);
    const tool = pi.tools.find((t) => t.name === 'blockout');
    await tool.execute('id', {});
    await tool.execute('id', {});
    expect(openBlockout.mock.calls).toEqual([['P3']]);
  });
  test('the agent has FilmBlock film a blockout, and gets the clip', async () => {
    const pi = fakePi();
    const renderBlockout = jest.fn(async () => ({ name: 'T4', shot: '020' }));
    filmAgentExtension({ tools: [], execute: async () => [], openEdit: async () => ({}), onError: () => {}, say, renderBlockout })(pi);
    const out = await pi.tools.find((t) => t.name === 'render_blockout').execute('id', { name: 'P3' });
    expect(renderBlockout).toHaveBeenCalledWith('P3', '');
    expect(JSON.parse(out.content[0].text)).toEqual({ name: 'T4', shot: '020' });
  });
  test('the agent can open it too, and waits for the answer', async () => {
    const { pi } = setup(async () => ({ name: 'R1', words: 'red', marked: null }));
    const out = await pi.tools[1].execute('id', { source: 'R1' });
    expect(JSON.parse(out.content[0].text)).toMatchObject({ name: 'R1', words: 'red' });
  });
});

describe('a workbench', () => {
  test('a new request ends the one before it, and its asker hears why', async () => {
    const events = [];
    const wb = createWorkbenches({ emit: (e) => events.push(e) });
    const first = wb.ask({ kind: 'edit_image', name: 'R1', words: '' });
    const second = wb.ask({ kind: 'edit_image', name: 'R2', words: '' });
    expect(await first).toEqual({ cancelled: true, reason: 'A newer Edit request took its place.' });
    expect(events.map((e) => `${e.type} ${e.id}`)).toEqual(['workbench wb1', 'workbench_done wb1', 'workbench wb2']);
    wb.answer('wb1', { words: 'late' });
    wb.answer('wb2', { words: 'redder' });
    expect(await second).toEqual({ words: 'redder' });
  });
  test('is a request that waits for its answer', async () => {
    const events = [];
    const wb = createWorkbenches({ emit: (e) => events.push(e) });
    const pending = wb.ask({ kind: 'edit_image', name: 'R1' });
    expect(events[0]).toMatchObject({ type: 'workbench', id: 'wb1', name: 'R1' });
    wb.answer('wb1', { words: 'red' });
    expect(await pending).toEqual({ words: 'red' });
    expect(events[1]).toEqual({ type: 'workbench_done', id: 'wb1' });
    wb.answer('wb1', { words: 'again' });
    expect(events).toHaveLength(2);
  });
  test('stopping lets go of what was waiting', async () => {
    const wb = createWorkbenches({ emit: () => {} });
    const pending = wb.ask({ kind: 'edit_image', name: 'R1' });
    wb.cancelAll();
    expect(await pending).toEqual({ cancelled: true });
  });
});

describe('the picture a word means', () => {
  const rs = [{ name: 'R1', type: 'image', status: 'review', mention: 'Morwen' }, { name: 'T1', type: 'video', status: 'review' }];
  test('by short name or @name', () => {
    expect(resultToEdit(rs, '@morwen').name).toBe('R1');
    expect(resultToEdit(rs, 'r1').name).toBe('R1');
  });
  test('or why not', () => {
    expect(() => resultToEdit(rs, '')).toThrow('Say which picture or video');
    expect(resultToEdit(rs, '@T1').name).toBe('T1');
    expect(() => resultToEdit(rs, '@R9')).toThrow('@R9');
  });
});

describe('the agent process', () => {
  // A folder with the agent's skill and no .env.local, the way a platform deployment runs.
  const start = (env) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'film-agent-test-'));
    fs.symlinkSync(path.join(process.cwd(), 'skills'), path.join(cwd, 'skills'));
    const { PATH, HOME } = process.env;
    const out = spawnSync(process.execPath, [path.join(process.cwd(), 'scripts', 'film-agent.mjs'), '--serve', '--project', 'film-none'], {
      cwd, input: '', encoding: 'utf8', timeout: 40000, env: { PATH, HOME, FILM_TOOLS_URL: 'http://127.0.0.1:9', FILM_AGENT_KEY: 'test', FILM_AGENT_MODEL: 'test-model', FILM_AGENT_THINKING: 'off', ...env },
    });
    fs.rmSync(cwd, { recursive: true, force: true });
    return `${out.stdout}${out.stderr}`;
  };
  test("its settings come from the server's variables, no file is needed", () => {
    expect(start({})).toContain('MODELARK_API_BASE_URL is not set.');
    const said = start({ MODELARK_API_BASE_URL: 'http://127.0.0.1:9/api/v3' });
    expect(said).not.toMatch(/is not set|ENOENT|\.env/);
  }, 90000);
});
