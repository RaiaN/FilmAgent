import { getModel, getRuntime, keyframeImageSize, defaultImageModelKey, imageModelKeyOf, maxShotSeconds } from '../suiteConfig';
import { promptStep, requireSkillLine } from '../skills';
import { blockName, factsText } from '../scene/geometry';
import { PLATED } from '../scene/format';
import { parseJson } from './director';
import { composeShotAction } from './shot';

// PREVIZ — block the scene, then see it move:
//   1. plan      (reasoner) — the set, the actors, who moves where, the cameras, the timing
//   2. schematic (Seedream) — a top-down floor plan of all of it; edited by image edit
//   3. animatic  (Seedance) — the schematic in, a moving blockout out, cut by the cameras
// The SCHEMATIC is the source of truth once drawn: an edit changes the drawing, and the
// animatic follows the drawing. The plan text is the label set it was drawn from.

export const ANIMATIC_MODEL = 'seedance25';
export const ANIMATIC_RATIO = '16:9';

// How the ANIMATIC looks: a hard blockout — each character one rigid colour block that
// slides and turns, the set grey geometry. Blocking only; no performance.
export const ANIMATIC_STYLE = 'blockout';

// Each actor's colour, dealt by CODE in actor order — the binding between a circle on the
// schematic and a figure in the animatic. Same order and names as the Mask tool.
export const BLOCKOUT_COLORS = ['BLUE', 'GREEN', 'YELLOW', 'RED', 'PURPLE', 'ORANGE'];
export const blockoutColorOf = (i) => BLOCKOUT_COLORS[i % BLOCKOUT_COLORS.length];

// What an edit of the schematic must restate, or the frame editor's photoreal default
// turns the diagram into a photograph.
export const SCHEMATIC_STYLE_LOCK = 'clean top-down orthographic technical floor-plan diagram on white, thin black linework, flat coloured circles and arrows, small block-capital labels, no perspective, no shading, no photographic texture';

const clean = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// ONE reasoner call: the set, the actors, the shots (camera + who moves where + seconds).
// The total running time is clamped by code to the animatic model's ceiling.
export const previzPlan = async ({ brief = '', camera = '', config } = {}, ctx) => {
  const text = String(brief || '').trim();
  if (!text) throw new Error('Previz needs a scene description first.');
  const maxSeconds = maxShotSeconds(ANIMATIC_MODEL);
  const B = '@@BRIEF@@';
  const { content } = await ctx.client.reason({
    prompt: (await promptStep('previz', 'plan-user', { brief: B, camera: String(camera || '').trim() || 'the planner chooses' })).split(B).join(text.slice(0, 6000)),
    systemPrompt: await promptStep('previz', 'plan', { maxSeconds }),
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

// A plan as the director reads it: the set, who starts where, then each shot's camera, action and length.
export const planText = (plan) => [
  plan?.scene ? `Scene: ${plan.scene}` : '',
  (plan?.set || []).length ? `Set: ${plan.set.map((s) => `${s.name}${s.where ? ` (${s.where})` : ''}`).join('; ')}` : '',
  (plan?.actors || []).length ? `People: ${plan.actors.map((a) => `${a.name}${a.color ? `, ${String(a.color).toLowerCase()}` : ''}${a.start ? `, starts ${a.start}` : ''}`).join('; ')}` : '',
  plan?.axis ? `Line of action: ${plan.axis}` : '',
  ...(plan?.shots || []).map((s, i) => `${cameraLine(s, i)}: ${s.action}${s.seconds ? ` (${s.seconds} s)` : ''}`),
].filter(Boolean).join('\n');

// THE SCHEMATIC — every fact of the plan as a mark on a floor plan.
export const previzSchematic = async ({ plan, imageModel = defaultImageModelKey(), config } = {}, ctx) => {
  // Something to draw: the set or the people. Moves and cameras are drawn when there are any.
  if (!(plan?.set || []).length && !(plan?.actors || []).length) throw new Error('Plan the scene first.');
  const shots = plan.shots || [];
  const model = imageModelKeyOf(imageModel);
  const prompt = await promptStep('previz', 'schematic', {
    set: (plan.set || []).length ? `The set: ${plan.set.map((s) => `${s.name.toUpperCase()}${s.where ? ` (${s.where})` : ''}`).join('; ')}.` : (plan.scene ? `The set: ${plan.scene}` : ''),
    actors: (plan.actors || []).length ? `The actors: ${plan.actors.map((a) => `${a.name} — a solid ${colorWord(a)} circle${a.start ? `, starting ${a.start}` : ''}`).join('; ')}.` : '',
    moves: shots.length ? `The movements, numbered in order: ${shots.map((s, i) => `${i + 1}. ${s.action}`).join(' ')}` : 'Nobody moves: no arrows are drawn.',
    cameras: shots.some((s) => s.camera?.from) ? `The cameras: ${shots.map((s, i) => cameraLine(s, i)).join('; ')}.` : 'No cameras are drawn.',
    axis: plan.axis ? `The line of action: ${plan.axis}.` : '',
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
  return (await promptStep('previz', 'animatic', {
    style: await promptStep('previz', `animatic-style-${ANIMATIC_STYLE}`),
    key: (plan?.actors || []).length ? `The colour key: ${plan.actors.map((a) => `the ${colorWord(a)} block is ${a.name}`).join('; ')}.` : '',
    shots: (plan?.shots || []).map((s, i) => `Shot ${i + 1} (${cameraLine(s, i)}): ${s.action}`).join('\n'),
  })).trim();
};

// THE CUT PROMPT — a vision call watches the animatic and writes what happens as the
// REAL scene (named people, the place, who moves where, the cameras and cuts), never its
// blockout look. Code puts the reference-video role first.
export const previzCutPrompt = async ({ videoUrl = '', plan, config } = {}, ctx) => {
  if (!videoUrl) throw new Error('Make an animatic first.');
  const cast = (plan?.actors || []).map((a) => `- the ${colorWord(a)} block = ${a.name}${a.description ? `: ${a.description}` : ''}`).join('\n');
  const { content } = await ctx.client.reason({
    prompt: await promptStep('previz', 'describe-user', {
      scene: plan?.scene || '(not stated)',
      set: (plan?.set || []).map((s) => `${s.name}${s.where ? ` (${s.where})` : ''}`).join('; ') || '(not stated)',
      cast: cast || '(no named figures)',
      seconds: String(totalSecondsOf(plan) || 'unknown'),
    }),
    systemPrompt: await promptStep('previz', 'describe'),
    video: videoUrl,
    modelId: getModel('reasoner', config),
    reasoningEffort: getRuntime(config).reasoningEffort,
  });
  const text = String((parseJson(content) || {}).prompt || '').trim();
  if (!text) throw new Error('The animatic description came back empty — try again.');
  return [await promptStep('previz', 'cut-ref'), text].join('\n');
};

// What a scene's prompt must carry, checked in code: every shot in order, every subject in frame by
// its colour name, and every move by its mover's colour and its own first word ("walks").
export const sceneGaps = (prompt, facts) => {
  const text = String(prompt || '').toLowerCase();
  const gaps = [];
  let at = 0;
  facts.forEach((shot, i) => {
    const head = `shot ${i + 1} (${shot.camera.seconds} s)`;
    const mark = text.indexOf(head, at);
    if (mark < 0) { gaps.push(`the heading "Shot ${i + 1} (${shot.camera.seconds} s)", in its place in the cut`); return; }
    at = mark;
  });
  const seenNames = new Set(facts.flatMap((shot) => [...shot.start, ...shot.end].map((x) => blockName(x))));
  seenNames.forEach((name) => { if (!text.includes(name.replace(/^the /, ''))) gaps.push(name); });
  facts.forEach((shot) => shot.moves.forEach((m) => {
    const verb = String(m.action).trim().split(/\s+/)[0].toLowerCase();
    if (!text.includes(m.color) || !text.includes(verb)) gaps.push(`${blockName({ ...m, type: 'character' })} ${m.action}`);
  }));
  return gaps;
};

// THE LOOK PASS BRIEF: a previz take and the layout it came from → what its edit changes, every shape
// by its colour: one with a plate becomes that picture, cited by name (@C1); one without is named.
// Returns the brief and the plates in citation order.
export const lookPassBrief = async ({ scene, source }) => {
  const shapes = scene.elements.filter((e) => PLATED.includes(e.type));
  const plated = shapes.filter((e) => e.plate);
  const plates = [...new Set(plated.map((e) => String(e.plate).replace(/^@/, '')))];
  const lines = async (step, list, extra) => (await Promise.all(list.map(async (e) => (await promptStep('scene', step, { shape: blockName(e).replace(/^the /, ''), name: e.name, ...extra(e) })).trim()))).join('\n');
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
// prompt. With `blockout`, the blockout video goes with it as @Video1 and the prompt opens with its role.
// One corrective ask for anything left out, then an error naming it.
export const scenePrompt = async ({ facts, blockout = false, config } = {}, ctx) => {
  const SLOT = '@@FACTS@@';
  const reference = await promptStep('scene', blockout ? 'with-blockout' : 'without-blockout', {});
  const brief = (await promptStep('scene', 'brief', { reference, facts: SLOT })).split(SLOT).join(factsText(facts));
  const style = await promptStep('scene', 'look', {});
  const run = async (extra) => {
    const out = await composeShotAction({ text: brief + extra, references: [], roster: [], modelKey: ANIMATIC_MODEL, style, derive: false, config }, ctx);
    return String(out.action || '').trim();
  };
  let prompt = await run('');
  let gaps = sceneGaps(prompt, facts);
  if (!prompt || gaps.length) {
    prompt = await run(`\n\nYour last prompt left out: ${gaps.join('; ') || 'everything'}. Every one of them must appear.`);
    gaps = sceneGaps(prompt, facts);
  }
  if (!prompt) throw new Error('The previz prompt came back empty.');
  if (gaps.length) throw new Error(`The previz prompt left out ${gaps.join('; ')}. Nothing was rendered.`);
  // the blockout's role opens the prompt, word for word from the skill, so the video is always cited
  return blockout ? `${await promptStep('scene', 'blockout-role', {})}\n\n${prompt}` : prompt;
};
