import { getModel, getRuntime } from '../suiteConfig';
import { promptStep } from '../skills';
import { parseJson } from './director';
import { MOVES, PRESETS, sceneProblems, sizeOf } from '../scene/format';
import { SIDES, SIZES, buildCameras, buildMoves, buildPlace } from '../scene/build';

// LAYOUT — a shot staged on FilmJam in passes, the order a crew works in: place (the set, the people
// and the big things where they start), moves (the shot's text cut into beats, and every walk per
// beat), cameras (one for each run of beats, against the blocking). Every pass reads the shot's text
// word for word and the layout as it stands, hand-made changes included. The board is the truth: a
// pass keeps everything on it and adds what its layer lacks; with the director's note it may also
// change or take off what the note names. Code builds each layer (scene/build) and checks it. One
// corrective ask, then a layout that cannot stand is no layout, and a camera that still misses is
// handed back with the layout, for the director to fix on the board.

export const PASSES = ['place', 'moves', 'cameras'];
// what a check finds that leaves the layout standing: reported, for the director to fix by hand
const CHECKS = ['camera-inside', 'out-of-frame', 'hidden-behind', 'too-small'];
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const r1 = (v) => String(Math.round(v * 10) / 10);

// The layout as the planner reads it: everything placed, every move per beat, the beats, the
// cameras; each line is a step of the file, filled with numbers.
const layoutText = async (scene, step) => {
  if (!scene?.elements?.length) return (await step('layout-empty')).trim();
  const els = scene.elements;
  const byId = new Map(els.map((e) => [e.id, e]));
  const lines = await Promise.all(els.map(async (e) => {
    const at = { x: r1(e.x), y: r1(e.y), facing: r1(e.facing || 0), name: e.name };
    if (e.type === 'character') {
      const moves = await Promise.all((e.moves || []).map((m) => step('layout-move', { beat: String(m.beat ?? ''), x: r1(m.x), y: r1(m.y), action: clean(m.action) })));
      return [(await step('layout-person', at)).trim(), ...moves.map((m) => m.trimEnd())].join('\n');
    }
    if (e.type === 'set' || e.type === 'prop') {
      const z = sizeOf(e);
      const line = (await step(e.type === 'set' ? 'layout-set' : 'layout-prop', { ...at, w: r1(z.w), d: r1(z.d), h: r1(z.h) })).trim();
      return e.with && byId.get(e.with) ? `${line} ${(await step('layout-with', { name: byId.get(e.with).name })).trim()}` : line;
    }
    if (e.type === 'camera') return (await step('layout-camera', { ...at, beats: (e.beats || []).join(', '), lens: String(e.lens), height: r1(e.height), move: e.move })).trim();
    return null;
  }));
  const beats = await Promise.all((scene.beats || []).map((b) => step('beat-line', { n: String(b.n), seconds: r1(b.seconds), text: b.text })));
  return [...lines.filter(Boolean), ...beats.map((b) => b.trim())].join('\n');
};

// One pass over a shot's layout. `text` is the shot's words, verbatim; `scene` the layout as it stands
// (none before the first pass); `cast` the film's people and props that may stand in it, each
// { name, kind, description?, plate? }.
export const layoutPass = async ({ pass, text, scene = null, cast = [], place = '', seconds, title = '', note = '', config } = {}, ctx) => {
  if (!PASSES.includes(pass)) throw new Error(`Say which pass: ${PASSES.join(', ')}.`);
  if (!clean(text)) throw new Error('The shot has no text to lay out.');
  if (pass === 'moves' && !scene?.elements?.some((e) => e.type === 'character')) throw new Error('Nobody is placed yet: run the place pass first.');
  if (pass === 'cameras' && !scene?.beats?.length) throw new Error('The shot has no beats yet: run the moves pass first.');
  const step = (name, vars) => promptStep('filmjam-layout', name, vars);
  const [unstated, notJson] = await Promise.all([step('not-stated'), step('not-json')]);
  const say = async ({ why, ...vars }) => (await step(`build-${why}`, Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, clean(v)])))).trim();
  const castLines = (await Promise.all(cast.map((c) => step(c.kind === 'character' ? 'cast-person' : 'cast-prop', { name: c.name, description: clean(c.description) })))).map((l) => l.trim()).join('\n') || (await step('none')).trim();
  const facts = {
    text: clean(text),
    place: clean(place) || unstated,
    seconds: String(seconds ?? ''),
    cast: castLines,
    layout: await layoutText(scene, step),
    note: clean(note) ? `\n${await step(`note-${pass}`, { note: clean(note) })}` : '',
  };
  const systemPrompt = await step(pass, { presets: Object.keys(PRESETS).join(', '), sizes: Object.keys(SIZES).join(', '), sides: Object.keys(SIDES).join(', '), moves: MOVES.join(', ') });
  const prompt = await step(`${pass}-user`, facts);
  const build = (answer) => {
    const edit = Boolean(clean(note));
    if (pass === 'place') return buildPlace({ steps: answer.steps, cast, scene, title, seconds, edit });
    if (pass === 'moves') return buildMoves({ answer, text, seconds, scene, edit });
    return buildCameras({ answer, scene, edit });
  };
  const ask = async (extra) => {
    const { content } = await ctx.client.reason({ prompt: prompt + extra, systemPrompt, modelId: getModel('reasoner', config), reasoningEffort: getRuntime(config).reasoningEffort });
    const answer = parseJson(content);
    if (!answer || typeof answer !== 'object') return { problems: [{ text: notJson, check: false }] };
    const made = build(answer);
    const worded = await Promise.all(made.problems.map(async (p) => ({ text: await say(p), check: CHECKS.includes(p.why), why: p.why })));
    return { ...made, problems: [...worded, ...sceneProblems(made.scene).map((t) => ({ text: t, check: false }))] };
  };
  let out = await ask('');
  // a thing left off for being held in the hand needs no second ask: code has already left it off
  if (out.problems.some((p) => p.why !== 'too-small')) out = await ask(`\n\n${await step('fix', { problems: out.problems.map((p) => `- ${p.text}`).join('\n') })}`);
  if (!out.scene || out.problems.some((p) => !p.check)) throw new Error(`The ${pass} pass could not be made: ${out.problems.map((p) => p.text).join('; ')}.`);
  return { scene: out.scene, problems: out.problems.map((p) => p.text), ...(out.dropped?.length ? { dropped: out.dropped } : {}) };
};
