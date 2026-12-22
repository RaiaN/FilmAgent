#!/usr/bin/env node
// THE FILM AGENT, no UI: one sentence from the director, Pi as the loop, the film's planner model
// (FILM_AGENT_MODEL, with FILM_AGENT_THINKING as its effort or 'off'), and the film tools as its only
// tools. The session route sets both from Project settings. Against the running dev server.
//   FILM_AGENT_MODEL=<model id> FILM_AGENT_THINKING=high node scripts/film-agent.mjs --new "My film" --attach face.jpg "Make a 10 second video of her"
//   node scripts/film-agent.mjs --project film-x "T4: remove the apples"
//   node scripts/film-agent.mjs --serve --project film-x
// Prints each step as it happens and the agent's report; --log writes the run as JSON. With --serve
// it stays up as one session: JSON lines in ({ type: 'say', text } · { type: 'stop' }), JSON events out.
import fs from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';
import { createAgentSessionFromServices, createAgentSessionRuntime, createAgentSessionServices, ModelRuntime, SessionManager, SettingsManager } from '@earendil-works/pi-coding-agent';
import { FILM_COMMANDS, createWorkbenches, filmAgentExtension, resultToEdit } from './film-agent-extension.mjs';
import { RENDERS, agentSkill, createRunRules, filmStateLines } from '../utils/film/agentRules.mjs';

// A call Pi could not read: its answer to the model quotes the whole call, which says nothing to the director.
const MALFORMED = /^(Invalid arguments|Validation failed) for tool/;
const BASE = process.env.FILM_TOOLS_URL || 'http://localhost:3000';
const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
// Tools the harness uses for the agent: it never picks a project, files arrive as attachments, and the
// script is the director's own.
const HARNESS_ONLY = ['ensure_project', 'read_skill', 'add_media', 'archive', 'forget_media', 'enhance_prompt', 'merge_film', 'settle_renders', 'results', 'read_transcript', 'save_transcript', 'save_blockout', 'save_blockout_video', 'set_plan', 'write_screenplay', 'set_script', 'scene_views'];

// The agent's skill file: its method is the system prompt, its steps are what the harness says to the agent.
const { method, say } = agentSkill(fs.readFileSync(path.join('skills', 'agent', 'film-agent', 'SKILL.md'), 'utf8'));

const argv = process.argv.slice(2);
const option = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const options = (flag) => { const out = []; for (let v = option(flag); v; v = option(flag)) out.push(v); return out; };
const serve = argv.includes('--serve');
if (serve) argv.splice(argv.indexOf('--serve'), 1);
const newName = option('--new');
const logPath = option('--log');
const attachments = options('--attach');
let project = option('--project');
const sentence = argv.join(' ').trim();
const die = (m) => { console.error(m); process.exit(1); };
if ((!serve && !sentence) || !project === !newName) die('Usage: film-agent (--new <name> | --project <id>) [--attach <file>]... [--log <file>] "<what you want>"');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2].replace(/\s+#.*$/, '').trim().replace(/^["']|["']$/g, '')]));
const need = (k) => env[k] || die(`${k} is not set in .env.local.`);
if (!process.env.FILM_AGENT_KEY) die('FILM_AGENT_KEY is not set: the session route sets it to the ModelArk API key.');
const modelId = process.env.FILM_AGENT_MODEL || die('FILM_AGENT_MODEL is not set: the session route sets it from the film\'s planner.');
const thinking = process.env.FILM_AGENT_THINKING || die('FILM_AGENT_THINKING is not set: the planner\'s effort, or off.');

// A tool runs as a job on the server and is asked after until it ends: a storyboard or a cast takes
// minutes, longer than one HTTP answer may take before the connection is dropped. A dropped check
// is only a check: the job goes on, so the next check asks again, up to JOB_CHECK_MISSES in a row.
// Checks come quickly at first, for the tools that end at once, then every 2 s.
// `cut` is asked before each check: when it says yes the asking ends and CUT is the answer. The job
// itself goes on to its end on the server.
const CUT = Symbol('cut');
const JOB_POLLS_MS = [100, 200, 400, 800, 1500];
const JOB_POLL_MS = 2000;
const JOB_CHECK_MISSES = 5;
const call = async (tool, args, cut = () => false) => {
  const res = await fetch(`${BASE}/api/film/tools`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool, args, background: true }) });
  const started = await res.json();
  if (!res.ok) throw new Error(started.error || `${tool} answered ${res.status}`);
  for (let misses = 0, checks = 0; ; checks += 1) {
    // eslint-disable-next-line no-await-in-loop
    await new Promise((r) => { setTimeout(r, JOB_POLLS_MS[checks] ?? JOB_POLL_MS); });
    if (cut()) return CUT;
    let job;
    try {
      // eslint-disable-next-line no-await-in-loop
      const check = await fetch(`${BASE}/api/film/tools?job=${encodeURIComponent(started.job)}`);
      // eslint-disable-next-line no-await-in-loop
      job = await check.json();
      if (!check.ok) throw new Error(job.error || `Checking ${tool} answered ${check.status}`);
      misses = 0;
    } catch (e) {
      misses += 1;
      if (misses >= JOB_CHECK_MISSES || /not known here/.test(e.message)) throw e;
      continue; // eslint-disable-line no-continue
    }
    if (job.done) {
      if (job.error) throw new Error(job.error);
      return job.out;
    }
  }
};
// The film's state rides with each message of the director, an Edit request included: one read of
// the film, answered at once.
// A read that fails is logged and the message goes on without it; the agent can still read the film.
const STATE_READ_MS = 15000;
const filmState = async () => {
  try {
    const res = await fetch(`${BASE}/api/film/tools`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool: 'list_project', args: { project } }), signal: AbortSignal.timeout(STATE_READ_MS) });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || `list_project answered ${res.status}`);
    return say('film-state', { state: filmStateLines(out).join('\n') });
  } catch (e) {
    console.error(`The film's state was not read for this message: ${e.message || String(e)}`);
    return '';
  }
};
// A command is about the session, so it goes as typed. Everything else is the director's words,
// then what came attached, then the film's state.
const toldWith = async (text, list) => [text, list?.length ? say('attached', { list: list.join(', ') }) : '', String(text).startsWith('/') ? '' : await filmState()].filter(Boolean).join('\n\n');

// What the director attached comes in before the agent starts, under its short name.
const started = Date.now();
if (newName) {
  project = `film-${Date.now().toString(36)}`;
  await call('ensure_project', { project, name: newName });
}
const attached = [];
for (const file of attachments) {
  const type = TYPES[path.extname(file).toLowerCase()] || die(`Can't tell what ${file} is. Types: ${Object.keys(TYPES).join(' ')}`);
  // eslint-disable-next-line no-await-in-loop
  const r = await call('add_media', { project, data_url: `data:${type};base64,${fs.readFileSync(file).toString('base64')}`, label: path.basename(file, path.extname(file)) });
  attached.push(`${r.name} (${path.basename(file)})`);
}

let rules = createRunRules(say);
const trace = [];
// Every tool answers in words; a picture is seen by the tool that needs it (write_prompt, look).
const toToolResult = (out) => [{ type: 'text', text: JSON.stringify(out) }];

const { tools } = await (await fetch(`${BASE}/api/film/tools`)).json();
const agentTools = tools.filter((t) => !HARNESS_ONLY.includes(t.name)).map((t) => {
  const { project: projectField, ...properties } = t.parameters.properties;
  return { name: t.name, description: t.description, usesProject: !!projectField, parameters: { ...t.parameters, properties, required: (t.parameters.required || []).filter((k) => k !== 'project') } };
});
// A render's prompt is one write_prompt returned this session, unchanged: the model's spec wrote it.
const WRITTEN = ['generate_video', 'edit_video', 'generate_image'];
const written = new Set();
const runTool = async (t, params) => {
  const refused = rules.before(t.name, params) || (WRITTEN.includes(t.name) && !written.has(String(params.prompt || '').trim())
    ? say('written-first', { tool: t.name }) : '');
  if (refused) { trace.push({ tool: t.name, refused }); throw new Error(refused); }
  try {
    // A wait ends the moment the director says something: their words are read next, not after
    // the render. The answer says so, and the agent waits again once it has done what they asked.
    const spoke = t.name === 'wait' ? () => runtime.session.getSteeringMessages().length > 0 : undefined;
    const answer = await call(t.name, t.usesProject ? { ...params, project } : params, spoke);
    const out = answer === CUT ? { director_spoke: true, wait_again: true } : answer;
    rules.after(t.name, out, params);
    if (t.name === 'write_prompt') written.add(String(out.prompt || '').trim());
    trace.push({ tool: t.name, params, out });
    return toToolResult(out);
  } catch (e) {
    rules.error(t.name, e.message, params);
    trace.push({ tool: t.name, params, error: e.message });
    throw e;
  }
};

const emit = (e) => { if (serve) process.stdout.write(`${JSON.stringify(e)}\n`); };
const workbenches = createWorkbenches({ emit });
const openEdit = async (word, words) => {
  if (!serve) throw new Error('The Edit workbench needs the FilmAgent tab.');
  const r = resultToEdit((await call('results', { project })).results, word);
  const video = r.type === 'video';
  const out = await workbenches.ask({ kind: video ? 'edit_video' : 'edit_image', name: r.name, words });
  if (out.cancelled) return out;
  return video
    ? { kind: 'video', name: r.name, mention: r.mention || r.name, marks: out.marks, map: out.map }
    : { name: r.name, mention: r.mention || r.name, words: out.words, marked: out.marked || null };
};
// FilmBlock in the director's tab films it; the clip comes back as a result of the film.
const renderBlockout = async (name, camera) => {
  if (!serve) throw new Error('Filming a blockout needs the FilmAgent tab.');
  const out = await workbenches.ask({ kind: 'blockout', name: String(name).replace(/^@/, '').toUpperCase(), camera });
  if (out.cancelled) throw new Error(out.reason || 'The director stopped it.');
  if (out.error) throw new Error(out.error);
  return out.made;
};

const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), 'film-agent-'));
fs.writeFileSync(path.join(agentDir, 'models.json'), JSON.stringify({ providers: { ark: { baseUrl: need('MODELARK_API_BASE_URL'), api: 'openai-responses', apiKey: '$FILM_AGENT_KEY', models: [{ id: modelId, reasoning: thinking !== 'off', input: ['text', 'image'], contextWindow: 256000, maxTokens: 32000 }] } } }));
const modelRuntime = await ModelRuntime.create({ authPath: path.join(agentDir, 'auth.json'), modelsPath: path.join(agentDir, 'models.json') });
const model = modelRuntime.getModel('ark', modelId) || die(`Pi did not take the model ${modelId}.`);

// What the agent can offer: the director's commands. The models' prompt specs are write_prompt's.
const offer = say('commands', { commands: FILM_COMMANDS.map((c) => `- /${c.name}: ${c.description}`).join('\n') });
// A model call that goes silent ends after three minutes: a planner thinking hard at high effort can
// stay quiet for over a minute before it writes. It gets one retry, said out loud in the session: nothing has been rendered or spent at that point.
const settingsManager = SettingsManager.inMemory({ retry: { enabled: true, maxRetries: 1, baseDelayMs: 500 }, httpIdleTimeoutMs: 180000 });
// Pi replaces the session through its runtime, building each one here.
const createRuntime = async ({ cwd, sessionManager, sessionStartEvent }) => {
  const services = await createAgentSessionServices({
    cwd, agentDir, modelRuntime, settingsManager,
    resourceLoaderOptions: {
      noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true, systemPrompt: `${method}\n\n${offer}`,
      extensionFactories: [filmAgentExtension({ tools: agentTools, execute: runTool, openEdit, say, state: filmState, openBlockout: (plan) => emit({ type: 'open_view', view: 'filmblock', plan }), renderBlockout, onError: (text) => emit({ type: 'error', text }), cancelWork: () => workbenches.cancelAll(), onReset: () => emit({ type: 'reset' }) })],
    },
  });
  return { ...(await createAgentSessionFromServices({ services, sessionManager, sessionStartEvent, model, thinkingLevel: thinking, noTools: 'builtin' })), services, diagnostics: services.diagnostics };
};
const runtime = await createAgentSessionRuntime(createRuntime, { cwd: agentDir, agentDir, sessionManager: SessionManager.inMemory(agentDir) });
const forbidden = ['read', 'bash', 'powershell', 'edit', 'write', 'grep', 'find', 'ls'];

let report = '';
let modelError = '';
let usage = { input: 0, output: 0 };
const madeBy = (text) => {
  try {
    const out = JSON.parse(text);
    return [out, ...(out.results || [])].filter((r) => r.name && r.status).map((r) => r.name);
  } catch { return []; }
};
const onEvent = (e) => {
  if (e.type === 'auto_retry_start') {
    if (!serve) console.log(`The model call failed (${e.errorMessage}). Trying once more.`);
    emit({ type: 'halted', text: `The model call failed (${e.errorMessage}). Trying once more.` });
  }
  if (e.type === 'tool_execution_start') {
    if (!serve) console.log(`· ${e.toolName} ${JSON.stringify(e.args || {}).slice(0, 160)}`);
    emit({ type: 'step', id: e.toolCallId, tool: e.toolName, args: e.args || {} });
  }
  if (e.type === 'tool_execution_end') {
    const text = e.result?.content?.[0]?.text || '';
    if (e.isError && !serve) console.log(`  ✕ ${JSON.stringify(text).slice(0, 240)}`);
    const render = RENDERS.includes(e.toolName);
    emit({ type: 'step_end', id: e.toolCallId, ...(e.isError ? { error: MALFORMED.test(text) ? 'The call was malformed, so nothing ran.' : text } : {}), ...(render && !e.isError ? { made: madeBy(text) } : {}) });
    if (rules.mustAbort()) {
      if (!serve) console.log('The harness ended the run: the model kept calling tools past its limit.');
      emit({ type: 'halted', text: 'The run was ended: the model kept calling tools past its limit.' });
      runtime.session.abort();
    }
  }
  if (e.type === 'message_end' && e.message.role === 'assistant') {
    const said = (e.message.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
    if (said) { report = said; emit({ type: 'text', text: said }); }
    if (e.message.errorMessage && e.message.stopReason !== 'aborted') modelError = e.message.errorMessage;
    usage = { input: usage.input + (e.message.usage?.input || 0), output: usage.output + (e.message.usage?.output || 0) };
  }
};

// Each session Pi starts gets the same listener and the same actions. Pi's own `newSession` does
// nothing until a host binds it to the runtime.
let unsubscribe = () => {};
const bind = async () => {
  unsubscribe();
  const { session } = runtime;
  const active = session.getActiveToolNames();
  if (active.some((n) => forbidden.includes(n))) die(`Pi activated tools outside the film tools: ${active.filter((n) => forbidden.includes(n)).join(', ')}.`);
  await session.bindExtensions({ commandContextActions: {
    waitForIdle: () => runtime.session.waitForIdle(),
    newSession: async (o) => {
      const out = await runtime.newSession(o);
      rules = createRunRules(say);
      await bind();
      return out;
    },
  } });
  unsubscribe = session.subscribe(onEvent);
};
await bind();

if (serve) {
  // What can be typed: the listed commands, as Pi has them registered.
  emit({ type: 'commands', commands: runtime.session.extensionRunner.getRegisteredCommands().filter((c) => FILM_COMMANDS.some((x) => x.name === c.name)).map((c) => ({ name: c.name, description: c.description || '' })) });
  // ONE SESSION: what is said while it works reaches the agent after its current step; a wait ends for it.
  let running = false;
  const run = async (text) => {
    running = true;
    rules = createRunRules(say);
    // A written prompt is for the message it was written for: a new message writes its own.
    written.clear();
    modelError = '';
    try {
      await runtime.session.prompt(text);
      await runtime.session.waitForIdle();
      if (modelError) emit({ type: 'error', text: `The model call failed: ${modelError}. Nothing is lost: say it again to go on.` });
    } catch (e) {
      emit({ type: 'error', text: e.message || String(e) });
    } finally {
      running = false;
      emit({ type: 'idle', usage, ...rules.stats() });
    }
  };
  // Messages reach the agent in the order they were said, each after its film state is read. A stop
  // that arrives during that read ends the message it was read for.
  let order = Promise.resolve();
  let stops = 0;
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const m = JSON.parse(line);
    if (m.type === 'stop') {
      stops += 1;
      if (running) { workbenches.cancelAll(); emit({ type: 'halted', text: 'Stopped. Renders already started keep going and land here.' }); runtime.session.abort(); }
    } else if (m.type === 'answer') {
      workbenches.answer(m.id, m.value);
    } else if (m.type === 'say') {
      const stopsBefore = stops;
      order = order.then(async () => {
        const told = await toldWith(m.text, m.attached);
        if (stops !== stopsBefore) {
          if (!running) { emit({ type: 'halted', text: 'Stopped.' }); emit({ type: 'idle', usage, ...rules.stats() }); }
          return;
        }
        if (running && m.text.startsWith('/')) runtime.session.prompt(told).catch((e) => emit({ type: 'error', text: e.message || String(e) }));
        else if (running) runtime.session.steer(told).catch((e) => emit({ type: 'error', text: e.message || String(e) }));
        else run(told);
      }).catch((e) => emit({ type: 'error', text: e.message || String(e) }));
    }
  });
} else {
  const message = await toldWith(sentence, attached);
  console.log(`project ${project}${attached.length ? ` · attached ${attached.join(', ')}` : ''}`);
  try {
    await runtime.session.prompt(message);
    // a command can hand the agent a message of its own: that turn is part of this run
    await runtime.session.waitForIdle();
  } finally {
    await runtime.dispose();
    fs.rmSync(agentDir, { recursive: true, force: true });
  }
  if (modelError) console.log(`\nThe model call failed: ${modelError}`);
  console.log(`\n${report}`);
  const stats = { project, seconds: Math.round((Date.now() - started) / 1000), tokens: usage, ...rules.stats() };
  console.log(`\n${JSON.stringify(stats)}`);
  if (logPath) fs.writeFileSync(logPath, JSON.stringify({ sentence, attached, report, modelError, stats, trace }, null, 1));
  process.exit(modelError ? 1 : 0);
}
