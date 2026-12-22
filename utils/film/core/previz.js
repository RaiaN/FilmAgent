import { getModel, getRuntime, keyframeImageSize, defaultImageModelKey, defaultVideoModelKey, imageModelKeyOf, maxShotSeconds, requireDraftMode } from '../suiteConfig';
import { promptStep } from '../skills';
import { parseJson } from './director';

// PREVIZ — block the scene, then see it move:
//   1. plan      (reasoner) — the set, the actors, who moves where, the cameras, the timing
//   2. schematic (Seedream) — a top-down floor plan of all of it; edited by image edit
//   3. animatic  (Seedance) — the schematic in, a moving blockout out, cut by the cameras
// The SCHEMATIC is the source of truth once drawn: an edit changes the drawing, and the
// animatic follows the drawing. The plan text is the label set it was drawn from.

// The model an animatic and a previz render on: the film's video model.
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
