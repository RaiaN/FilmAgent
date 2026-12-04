import { getModel, getRuntime, keyframeImageSize, defaultImageModelKey, defaultVideoModelKey, imageModelKeyOf, maxShotSeconds, requireDraftMode } from '../suiteConfig';
import { promptStep } from '../skills';
import { blockMark, blockName, blockToken, factsText } from '../scene/geometry';
import { PLATED } from '../scene/format';
import { parseJson } from './director';
import { composeShotAction } from './shot';

// PREVIZ — block the scene, then see it move:
//   1. plan      (reasoner) — the set, the actors, who moves where, the cameras, the timing
//   2. schematic (Seedream) — a top-down floor plan of all of it; edited by image edit
//   3. animatic  (Seedance) — the schematic in, a moving blockout out, cut by the cameras
// The SCHEMATIC is the source of truth once drawn: an edit changes the drawing, and the
// animatic follows the drawing. The plan text is the label set it was drawn from.

// The model an animatic, a previz and its look pass render on: the film's video model.
export const animaticModel = () => defaultVideoModelKey();
// The same model for a render: an animatic and a previz are drafts, so it must have a draft mode.
export const previzRenderModel = () => requireDraftMode(animaticModel());
export const ANIMATIC_RATIO = '16:9';

// How the ANIMATIC looks: a hard blockout — each character one rigid colour block that
// slides and turns, the set grey geometry. Blocking only; no performance.
export const ANIMATIC_STYLE = 'blockout';

// Each actor's colour, dealt by CODE in actor order — the binding between a circle on the
// schematic and a figure in the animatic. Same order and names as the Mask tool.
export const BLOCKOUT_COLORS = ['BLUE', 'GREEN', 'YELLOW', 'RED', 'PURPLE', 'ORANGE'];
export const blockoutColorOf = (i) => BLOCKOUT_COLORS[i % BLOCKOUT_COLORS.length];

// What an edit of the schematic must restate, or the frame editor's photoreal default
// turns the diagram into a photograph: the previz file's schematic-style-lock step.
export const schematicStyleLock = () => promptStep('previz', 'schematic-style-lock');
// The line an edit of a schematic adds to the director's words, so it stays that diagram.
export const schematicStays = async () => promptStep('previz', 'schematic-stays', { style: await schematicStyleLock() });

const P = (step, vars) => promptStep('previz', step, vars);
const each = (list, line) => Promise.all(list.map(line));

const clean = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// ONE reasoner call: the set, the actors, the shots (camera + who moves where + seconds).
// The total running time is clamped by code to the animatic model's ceiling.
export const previzPlan = async ({ brief = '', camera = '', config } = {}, ctx) => {
  const text = String(brief || '').trim();
  if (!text) throw new Error('Previz needs a scene description first.');
  const maxSeconds = maxShotSeconds(animaticModel());
  const B = '@@BRIEF@@';
  const { content } = await ctx.client.reason({
    prompt: (await P('plan-user', { brief: B, camera: String(camera || '').trim() || await P('camera-open') })).split(B).join(text.slice(0, 6000)),
    systemPrompt: await P('plan', { maxSeconds }),
    modelId: getModel('reasoner', config),
    reasoningEffort: getRuntime(config).reasoningEffort,
  });
  return normalizePlan(parseJson(content) || {}, maxSeconds);
};

// Plan JSON from the planner → the card's plan, actors dealt their colours by order.
// Nothing is guessed, trimmed or rescaled: a plan that breaks a rule is an error.
const normalizePlan = (raw, maxSeconds) => {
  const actors = (Array.isArray(raw.actors) ? raw.actors : [])
    .map((a) => ({ name: clean(a?.name, 40), description: clean(a?.description, 200), start: clean(a?.start, 160) }));
  if (actors.some((a) => !a.name)) throw new Error('The plan has an actor without a name — block the scene again.');
  if (actors.length > BLOCKOUT_COLORS.length) throw new Error(`The plan has ${actors.length} actors; the animatic tells at most ${BLOCKOUT_COLORS.length} apart by colour — merge some in the scene text and block again.`);
  const set = (Array.isArray(raw.set) ? raw.set : [])
    .map((s) => ({ name: clean(s?.name, 40), where: clean(s?.where, 160) }));
  if (set.some((s) => !s.name)) throw new Error('The plan has a set piece without a name — block the scene again.');
  const shots = (Array.isArray(raw.shots) ? raw.shots : []).map((s, i) => {
    const shot = {
      camera: { from: clean(s?.camera?.from, 160), framing: clean(s?.camera?.framing, 80), move: clean(s?.camera?.move, 120) },
      action: clean(s?.action, 600),
      seconds: Math.round(Number(s?.seconds)),
    };
    if (!shot.action) throw new Error(`Shot ${i + 1} of the plan has no action — block the scene again.`);
    if (!(shot.seconds >= 1)) throw new Error(`Shot ${i + 1} of the plan has no length — block the scene again.`);
    return shot;
  });
  if (!shots.length) throw new Error('The plan came back with no shots — block the scene again.');
  const total = shots.reduce((n, s) => n + s.seconds, 0);
  if (total > maxSeconds) throw new Error(`The plan runs ${total}s — over the ${maxSeconds}s one animatic can render. Block the scene again.`);
  return { scene: clean(raw.scene, 1200), axis: clean(raw.axis, 300), set, actors: actors.map((a, i) => ({ ...a, color: blockoutColorOf(i) })), shots };
};

export const totalSecondsOf = (plan) => (plan?.shots || []).reduce((n, s) => n + (Number(s.seconds) || 0), 0);
const colorWord = (a) => String(a.color || '').toLowerCase();
const cameraLine = (s, i) => [`CAM ${i + 1}`, s.camera?.from, s.camera?.framing, s.camera?.move].filter(Boolean).join(', ');

// THE SCHEMATIC — every fact of the plan as a mark on a floor plan.
export const previzSchematic = async ({ plan, imageModel = defaultImageModelKey(), config } = {}, ctx) => {
  // Something to draw: the set or the people. Moves and cameras are drawn when there are any.
  if (!(plan?.set || []).length && !(plan?.actors || []).length) throw new Error('Plan the scene first.');
  const shots = plan.shots || [];
  const model = imageModelKeyOf(imageModel);
  const actors = await each(plan.actors || [], (a) => P(a.start ? 'schematic-actor-start' : 'schematic-actor', { name: a.name, color: colorWord(a), start: a.start }));
  const prompt = await P('schematic', {
    set: (plan.set || []).length ? await P('schematic-set', { set: plan.set.map((s) => `${s.name.toUpperCase()}${s.where ? ` (${s.where})` : ''}`).join('; ') }) : (plan.scene ? await P('schematic-set-scene', { scene: plan.scene }) : ''),
    actors: actors.length ? await P('schematic-actors', { actors: actors.join('; ') }) : '',
    moves: shots.length ? await P('schematic-moves', { moves: shots.map((s, i) => `${i + 1}. ${s.action}`).join(' ') }) : await P('schematic-no-moves'),
    cameras: shots.some((s) => s.camera?.from) ? await P('schematic-cameras', { cameras: shots.map((s, i) => cameraLine(s, i)).join('; ') }) : await P('schematic-no-cameras'),
    axis: plan.axis ? await P('schematic-axis', { axis: plan.axis }) : '',
  });
  const { url, cacheUrl } = await ctx.client.generateImage({
    prompt,
    size: keyframeImageSize(model),
    model: getModel(model, config),
    optimizePrompt: false,
  });
  if (!url) throw new Error('the image model returned no schematic');
  return { url, cacheUrl, prompt };
};

// THE ANIMATIC PROMPT — built by code from the plan: the schematic's role (Seedance 2.5
// reference grammar), the colour key, the style, and one line per shot.
export const previzAnimaticPrompt = async ({ plan } = {}) => {
  const key = await each(plan?.actors || [], (a) => P('animatic-key-item', { color: colorWord(a), name: a.name }));
  const shots = await each(plan?.shots || [], (s, i) => P('animatic-shot', { n: i + 1, camera: cameraLine(s, i), action: s.action }));
  return (await P('animatic', {
    style: await P(`animatic-style-${ANIMATIC_STYLE}`),
    key: key.length ? await P('animatic-key', { key: key.join('; ') }) : '',
    shots: shots.join('\n'),
  })).trim();
};

// THE CUT PROMPT — a vision call watches the animatic and writes what happens as the
// REAL scene (named people, the place, who moves where, the cameras and cuts), never its
// blockout look. Code puts the reference-video role first.
export const previzCutPrompt = async ({ videoUrl = '', plan, config } = {}, ctx) => {
  if (!videoUrl) throw new Error('Make an animatic first.');
  const cast = (await each(plan?.actors || [], (a) => P(a.description ? 'describe-cast-described' : 'describe-cast', { color: colorWord(a), name: a.name, description: a.description }))).join('\n');
  const { content } = await ctx.client.reason({
    prompt: await P('describe-user', {
      scene: plan?.scene || await P('not-stated'),
      set: (plan?.set || []).map((s) => `${s.name}${s.where ? ` (${s.where})` : ''}`).join('; ') || await P('not-stated'),
      cast: cast || await P('no-figures'),
      seconds: String(totalSecondsOf(plan) || await P('seconds-unknown')),
    }),
    systemPrompt: await P('describe'),
    video: videoUrl,
    modelId: getModel('reasoner', config),
    reasoningEffort: getRuntime(config).reasoningEffort,
  });
  const text = String((parseJson(content) || {}).prompt || '').trim();
  if (!text) throw new Error('The animatic description came back empty — try again.');
  return [await P('cut-ref'), text].join('\n');
};

// Whether a text carries a mark as whole words, in any letter case: never as part of a longer word.
const carries = (text, mark) => new RegExp(`(?<![\\p{L}\\p{N}])${String(mark).trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}(?![\\p{L}\\p{N}])`, 'iu').test(text);

// What a scene's prompt must carry, checked in code: every shot's heading in cut order, every subject
// in frame by its mark (a person's or a preset thing's colour form, any other thing's own name), and
// every mover's mark inside the shot it moves in.
export const sceneGaps = (prompt, facts) => {
  const text = String(prompt || '');
  const low = text.toLowerCase();
  const gaps = [];
  let at = 0;
  const heads = facts.map((shot, i) => {
    const mark = low.indexOf(`shot ${i + 1} (${shot.camera.seconds} s)`, at);
    if (mark < 0) { gaps.push(`the heading "Shot ${i + 1} (${shot.camera.seconds} s)", in its place in the cut`); return -1; }
    at = mark;
    return mark;
  });
  const seen = new Map(facts.flatMap((shot) => [...shot.start, ...shot.end].map((x) => [blockName(x), blockMark(x)])));
  seen.forEach((mark, name) => { if (!carries(text, mark)) gaps.push(name); });
  // a shot's own words run from its heading to the next; with a heading missing, the whole text stands in
  const cut = heads.every((h) => h >= 0);
  facts.forEach((shot, i) => {
    const part = cut ? text.slice(heads[i], i + 1 < heads.length ? heads[i + 1] : undefined) : text;
    shot.moves.forEach((m) => {
      const mover = { ...m, type: 'character' };
      if (!carries(part, blockMark(mover))) gaps.push(`${blockName(mover)} ${m.action}, in Shot ${i + 1}`);
    });
  });
  return [...new Set(gaps)];
};

// THE LOOK PASS BRIEF: a previz take and the layout it came from → what its edit changes, every shape
// by its colour form (a thing that goes by its own name is "<colour> shape"): one with a plate becomes
// that picture, cited by name (@C1); one without is named.
// Returns the brief and the plates in citation order.
export const lookPassBrief = async ({ scene, source }) => {
  const shapes = scene.elements.filter((e) => PLATED.includes(e.type));
  const plated = shapes.filter((e) => e.plate);
  const plates = [...new Set(plated.map((e) => String(e.plate).replace(/^@/, '')))];
  const lines = async (step, list, extra) => (await Promise.all(list.map(async (e) => (await promptStep('scene', step, { shape: blockToken(e) || `${e.color} shape`, name: e.name, ...extra(e) })).trim()))).join('\n');
  const brief = await promptStep('scene', 'look-pass', {
    source: `@${source}`,
    plated: await lines('plated-line', plated, (e) => ({ plate: `@${String(e.plate).replace(/^@/, '')}` })),
    named: await lines('named-line', shapes.filter((e) => !e.plate), () => ({})),
    place: scene.title ? (await promptStep('scene', 'place-line', { title: scene.title })).trim() : '',
  });
  return { brief: brief.replace(/\n{3,}/g, '\n\n').trim(), plates, plated };
};

// THE PREVIZ VIDEO PROMPT: a FilmJam layout's computed facts → the brief (the scene skill) → the
// prompt, written by the shared video writer under the model's own prompt skill, like every video
// prompt. The facts are computed, so the writer is told they rule (the scene file's facts-authority
// step). With `blockout`, the blockout video goes with it as @Video1 and the prompt opens with its role.
// One corrective ask for anything left out, then an error naming it.
export const scenePrompt = async ({ facts, blockout = false, modelKey = animaticModel(), config } = {}, ctx) => {
  const SLOT = '@@FACTS@@';
  const reference = await promptStep('scene', blockout ? 'with-blockout' : 'without-blockout', {});
  const brief = (await promptStep('scene', 'brief', { reference, facts: SLOT })).split(SLOT).join(factsText(facts));
  const style = await promptStep('scene', 'look', {});
  const authority = await promptStep('scene', 'facts-authority', {});
  // the brief is computed facts, not a script: a quoted run in it is a name or a move, never a spoken line
  const run = async (extra) => {
    const out = await composeShotAction({ text: brief + extra, references: [], roster: [], modelKey, style, authority, derive: false, dialogue: false, config }, ctx);
    return String(out.action || '').trim();
  };
  let prompt = await run('');
  let gaps = sceneGaps(prompt, facts);
  if (!prompt || gaps.length) {
    const G = '@@GAPS@@';
    prompt = await run(`\n\n${(await promptStep('scene', 'left-out', { gaps: G })).split(G).join(gaps.join('; ') || await promptStep('scene', 'left-out-all', {}))}`);
    gaps = sceneGaps(prompt, facts);
  }
  if (!prompt) throw new Error('The previz prompt came back empty.');
  if (gaps.length) throw new Error(`The previz prompt left out ${gaps.join('; ')}. Nothing was rendered.`);
  // the blockout's role opens the prompt, word for word from the skill, so the video is always cited
  return blockout ? `${await promptStep('scene', 'blockout-role', {})}\n\n${prompt}` : prompt;
};
