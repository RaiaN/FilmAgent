// Storyboard core. KEY MOMENTS (storyboardMoments → storyboardAuthor) is the one
// storyboard brain: script → key moments (body · motion · audio per moment);
// storyboardKeyframe renders each shot's still. Also home to the pre-production draft
// (castFromIdea).
//
// Pure core — canvas/SDK inject ctx { client, config }.

import { getModel, getRuntime, imageRefCap, keyframeImageSize, editImageArea, clampSizeForModel, defaultImageModelKey, defaultVideoModelKey, imageTraits, maxShotSeconds } from '../suiteConfig';
import { resolveImageSize } from '../imageSizes';
import { composeKeyframePrompt, composeStoryboardSheetPrompt, shotTemplateCatalog, SHOT_TEMPLATE_BY_ID } from '../recipes';
import { parseJson } from './director';
import { fitList, fitText } from './limits';
import { runWithConcurrency } from './parallel';
import { parseScript } from './scriptForm';
import { requireSkillLine, promptStep, promptStepNow } from '../skills';

// Someone's own words inside a step (the director's, the script's, a planner's): they go in
// after the step is filled, so nothing in them is read as a placeholder or respaced. Words
// that are empty leave their slot empty.
const markOf = (k) => `@@${k.toUpperCase()}@@`;
const marksOf = (words, all = false) => Object.fromEntries(Object.keys(words).map((k) => [k, all || String(words[k]) ? markOf(k) : '']));
const putIn = (text, words) => Object.keys(words).reduce((t, k) => t.split(markOf(k)).join(String(words[k])), text);
export const stepWords = async (tool, step, vars = {}, words = {}) => putIn(await promptStep(tool, step, { ...vars, ...marksOf(words) }), words);
// The same where the caller cannot wait: the prompt files must have been read already.
const stepWordsNow = (tool, step, vars = {}, words = {}) => putIn(promptStepNow(tool, step, { ...vars, ...marksOf(words) }), words);
// What failed a check, one line each, for the one corrective ask.
export const bullets = (problems) => problems.map((x) => `• ${x}`).join('\n');

// ---- Mask: scrub identity out of ANY board image into a flat colour plate -------------
export const maskFrame = async ({ url, instruction = '', config } = {}, ctx) => {
  const src = String(url || '').trim();
  if (!src) throw new Error('Mask needs a rendered image first.');
  // WHAT to mask: the user's words VERBATIM, or everyone when left empty.
  const targets = fitText(String(instruction || '').trim(), 1000, 'The mask instruction') || await promptStep('people-mask', 'mask-everyone');
  const { url: out, cacheUrl } = await ctx.client.generateImage({
    prompt: await stepWords('people-mask', 'mask', {}, { targets }),
    referenceImages: [src],
    size: keyframeImageSize(defaultImageModelKey()),
    model: getModel(defaultImageModelKey(), config),
  });
  if (!out) throw new Error('No masked plate URL in response');
  return { url: out, cacheUrl };
};

// ---- KEY MOMENTS (the director's breakdown): script → the moments the story can't do
// without, each ONE video generation. A SELECTION, not a partition: the quote is the
// moment's own words copied from the script, and every promise is checked in code —
// a title, the quote found verbatim, a length the film's video model can shoot, a place named,
// references in range. A failed check gets ONE corrective re-ask naming what failed; whatever
// still fails is an error, never a quiet repair. (An API failure is never re-asked — it is
// the error.)
const MIN_TAKE_SECONDS = 4;
// A moment is one take on the film's video model: its length runs up to that model's longest.
const momentSeconds = (videoModel) => [MIN_TAKE_SECONDS, maxShotSeconds(videoModel)];
// A scene is one take on the film's video model too.
export const sheetSeconds = () => momentSeconds(defaultVideoModelKey());
// A shot's size and camera move, as a shot list writes them.
export const SHOT_SIZES = ['Wide', 'Mid', 'Close', 'Extreme close'];
export const SHOT_MOVES = ['Static', 'Pan', 'Tilt', 'Push in', 'Pull out', 'Track', 'Handheld'];
const MAX_BEATS = 8;
// A scene off the asked length by more than this share of it gets one corrective ask.
export const LENGTH_SLACK = 0.2;
export const lengthOff = (got, asked) => !!asked && Math.abs(got - asked) > asked * LENGTH_SLACK;
// A quote may run across a numbered list (two items quoted as one run of sentences): list
// numbers are layout, not words of the script.
const scriptWords = (script) => normText(String(script || '').replace(/^[ \t]*\d{1,3}[.)][ \t]+/gm, ''));
const momentTag = (m, i) => `moment ${i + 1}${m.beat ? ` ("${m.beat}")` : ''}`;
const momentProblems = (moments, script, refCount, seconds) => {
  const src = scriptWords(script);
  const out = [];
  moments.forEach((m, i) => {
    const tag = momentTag(m, i);
    if (!m.beat) out.push(`${tag}: no title`);
    if (!normText(m.span) || !src.includes(normText(m.span))) out.push(`${tag}: its quote is not word-for-word in the script`);
    if (!(m.seconds >= seconds[0] && m.seconds <= seconds[1])) out.push(`${tag}: seconds must be ${seconds[0]}–${seconds[1]}`);
    if (!m.place) out.push(`${tag}: no place named`);
    if (m.badFigures.length) out.push(`${tag}: figures ${m.badFigures.join(', ')} are not attached (${refCount} references)`);
  });
  return out;
};
// `labels` name the attached plates ([Image N] → who or what); `places` are the film's places
// by their exact names — a moment set in one of them uses that name.
const worldNote = async (labels, places) => [
  labels.length ? `${await stepWords('storyboard', 'plates', {}, { plates: labels.map((l, i) => `[Image ${i + 1}] ${l}`).join('\n') })}\n` : '',
  places.length ? `${await stepWords('storyboard', 'places', {}, { places: places.map((x) => `- ${x}`).join('\n') })}\n` : '',
].join('');
// The instruction of a moments call: the script, the look, the film's plates and places, the
// director's note and the corrective ask, each in its own words.
const momentsAsk = async ({ script, style, world, note, retry }) => stepWords('storyboard', 'moments-user', {}, {
  script,
  style: String(style || '').trim() || await promptStep('storyboard', 'style-unset'),
  world,
  note: String(note || '').trim() ? `\n${await stepWords('storyboard', 'moments-note', {}, { note })}\n` : '',
  retry,
});
const retryAsk = async (tool, problems) => `\n${await stepWords(tool, 'retry', {}, { problems: bullets(problems) })}\n`;
export const storyboardMoments = async ({ script = '', style = '', references = [], labels = [], places = [], note = '', config } = {}, ctx) => {
  const text = String(script || '').trim();
  if (!text) throw new Error('Write the script first.');
  const refs = fitList(references, 10, 'plates for the 1st AD');
  if (labels.length && labels.length !== refs.length) throw new Error(`${refs.length} plates but ${labels.length} names for them.`);
  fitText(text, 12000, 'The script');
  fitText(String(note || ''), 1500, "The director's note");
  const videoModel = defaultVideoModelKey();
  const seconds = momentSeconds(videoModel);
  const system = await promptStep('canvas-storyboard', 'moments', { templates: await shotTemplateCatalog(), refCount: String(refs.length), minSeconds: String(seconds[0]), maxSeconds: String(seconds[1]), skill: await requireSkillLine(videoModel) });
  const world = await worldNote(labels, places);
  const ask = async (retry) => {
    const { content } = await ctx.client.reason({
      prompt: await momentsAsk({ script: text, style, world, note, retry }),
      systemPrompt: system,
      images: refs,
      modelId: getModel('reasoner', config),
      reasoningEffort: getRuntime(config).reasoningEffort,
    });
    const raw = parseJson(content) || {};
    return (Array.isArray(raw.moments) ? raw.moments : []).map((m) => {
      const figs = Array.isArray(m?.figures) ? [...new Set(m.figures.map((x) => Number(x)))] : [];
      return {
        beat: String(m?.title || '').replace(/\s+/g, ' ').trim(),
        job: String(m?.turn || '').replace(/\s+/g, ' ').trim(),
        // An id outside the library stays EMPTY — no camera is ever substituted.
        shotTemplate: SHOT_TEMPLATE_BY_ID[m?.shotTemplate] ? m.shotTemplate : '',
        figures: figs.filter((x) => x >= 1 && x <= refs.length),
        badFigures: figs.filter((x) => !(x >= 1 && x <= refs.length)),
        intExt: /^int/i.test(String(m?.intExt || '')) ? 'INT' : /^ext/i.test(String(m?.intExt || '')) ? 'EXT' : '',
        place: String(m?.place || '').replace(/\s+/g, ' ').trim(),
        seconds: Math.round(Number(m?.seconds)),
        // The quote keeps its line breaks — it IS the script's own text.
        span: String(m?.quote || '').trim(),
      };
    });
  };
  const problemsOf = (moments) => (moments.length ? momentProblems(moments, text, refs.length, seconds) : ['no moments came back']);
  let moments = await ask('');
  let problems = problemsOf(moments);
  if (problems.length) {
    moments = await ask(await retryAsk('storyboard', problems));
    problems = problemsOf(moments);
  }
  if (problems.length) throw new Error(`Key moments failed the checks: ${problems.join(' · ')}`);
  return moments.map(({ badFigures, ...m }) => m);
};

// The span's spoken lines, found by FORMAT alone. A quoted run is one. So is the speech under a
// character cue, as a screenplay lays it out: the cue is a name on a line of its own — letters,
// digits, spaces, full stops, apostrophes and hyphens only, with capital letters and no small
// ones — that is not a slugline, and the speech is the lines straight after it, up to the next
// blank line. A parenthetical after the name, or on a line of its own, is direction. The
// first line of speech under a cue is always speech; a later line shaped like a cue, with a line
// under it, starts the next speaker. `people` (the film's people: { name, aka }) makes a line
// that is exactly one of their names a cue too, whatever its letters, and then a capital line
// inside a speech that is nobody's name stays speech.
const EXTENSION_RE = /\s*\([^()]*\)\s*$/;
const NAME_RE = /^[\p{L}\p{N} .'’-]+$/u;
const cueName = (line) => {
  let t = String(line).trim().replace(/\s*\^$/, '');
  while (EXTENSION_RE.test(t)) t = t.replace(EXTENSION_RE, '');
  return t.trim();
};
export const spanDialogueLines = (span = '', people = []) => {
  const names = (people || []).flatMap((x) => [x?.name, ...(x?.aka || [])]).map((n) => String(n || '').trim().toLowerCase()).filter(Boolean);
  const named = (line) => names.includes(cueName(line).toLowerCase());
  const capitals = (line) => { const t = cueName(line); return NAME_RE.test(t) && t === t.toUpperCase() && t !== t.toLowerCase(); };
  const slug = (line) => parseScript(line).form === 'screenplay';
  const out = [];
  String(span).replace(/[""]([^""]{4,200})[""]|"([^"]{4,200})"/g, (_, a, b) => { out.push((a || b).trim()); return ''; });
  const lines = String(span).replace(/\r\n?/g, '\n').split('\n');
  const under = (i) => !!(lines[i + 1] || '').trim();
  const opens = (i) => !!cueName(lines[i]) && !slug(lines[i]) && under(i) && (named(lines[i]) || capitals(lines[i]));
  const nextSpeaker = (i) => under(i) && !slug(lines[i]) && (names.length ? named(lines[i]) : capitals(lines[i]));
  for (let i = 0; i < lines.length; i += 1) {
    if (!opens(i)) continue; // eslint-disable-line no-continue
    const buf = [];
    let j = i + 1;
    while (j < lines.length && lines[j].trim() && !(buf.length && nextSpeaker(j))) {
      const t = lines[j].trim();
      if (!/^\(.*\)$/.test(t)) buf.push(t);
      j += 1;
    }
    if (buf.length) out.push(buf.join(' ').trim());
    i = j - 1;
  }
  return [...new Set(out.filter(Boolean))];
};
const normText = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// ---- the dialogue gate, shared ---------------------------------------------------
// Every verb that writes a shot's prompt from text promises that each spoken line of the text
// survives. Same gate for all of them: run, diff, ONE corrective re-ask naming the missing
// lines, report whatever still didn't make it. `people` is the film's people ({ name, aka }),
// when the caller has them.
const quotedList = (lines) => lines.map((l) => `"${l}"`).join(' · ');
export const withDialogueGate = async (source, field, run, people = []) => {
  const wanted = spanDialogueLines(source, people);
  let out = await run('');
  const missingIn = (o) => wanted.filter((l) => !normText(o?.[field] || '').includes(normText(l)));
  let missing = missingIn(out);
  if (missing.length && String(out?.[field] || '').trim()) {
    out = await run(`\n\n${await stepWords('shot-prompt', 'dialogue-retry', {}, { lines: quotedList(missing) })}`);
    missing = missingIn(out);
  }
  return { ...out, missingDialogue: missing };
};

// ---- BLOCK ONE SCENE (Studio): the 1st AD's scene sheet --------------------------------
// One planner call per scene: the scene's own words (never the whole script), its place's
// landmarks when an earlier scene there already fixed them, the end frame of the scene before
// when it is in the same place, and the plates of who is in it. The scene is ONE take that may
// cut between its views. Code checks what the call promises — a length a take can run,
// landmarks, 1–3 views, 1–8 beats whose seconds add up to the scene's, each on a listed view
// with a size, a move and only the scene's people, eyes on one of the sheet's own targets or
// people by its exact name, a start and an end — with ONE corrective re-ask naming the
// failures, then an error naming the scene.
const str = (x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim();
const sameName = (a, b) => str(a).toLowerCase() === str(b).toLowerCase();
const sheetProblems = (sh, people = []) => {
  const out = [];
  const [least, most] = sheetSeconds();
  if (!(sh.seconds >= least && sh.seconds <= most)) out.push(`seconds must be ${least}–${most}`);
  if (!sh.landmarks) out.push('no landmarks for the place');
  if (!sh.views.length || sh.views.length > 3) out.push('needs 1–3 views');
  sh.views.forEach((vw) => { if (!vw.name || !vw.from) out.push('every view needs a name and where the camera stands'); });
  if (!sh.start) out.push('no start frame described');
  if (!sh.end) out.push('no end frame described');
  if (!sh.beats.length || sh.beats.length > MAX_BEATS) out.push(`needs 1–${MAX_BEATS} beats`);
  const total = sh.beats.reduce((t, b) => t + (b.seconds || 0), 0);
  if (sh.beats.length && total !== sh.seconds) out.push(`the beats' seconds add up to ${total}, not the scene's ${sh.seconds}`);
  const names = people.map((x) => x.name);
  // What eyes can be on: the sheet's own targets, and the people (the scene's, or whoever its beats show).
  const eyesOn = [...new Set([...sh.targets, ...names, ...sh.beats.flatMap((b) => b.who)])];
  sh.beats.forEach((b, k) => {
    if (!(Number.isInteger(b.seconds) && b.seconds >= 2)) out.push(`beat ${k + 1}: seconds must be a whole number, 2 or more`);
    if (!SHOT_SIZES.includes(b.size)) out.push(`beat ${k + 1}: size must be one of ${SHOT_SIZES.join(', ')}`);
    if (!SHOT_MOVES.includes(b.move)) out.push(`beat ${k + 1}: move must be one of ${SHOT_MOVES.join(', ')}`);
    if (names.length) b.who.filter((w) => !names.includes(w)).forEach((w) => out.push(`beat ${k + 1}: "${w}" is not one of the scene's people (${names.join(', ')})`));
    if (!sh.views.some((vw) => vw.name === b.view)) out.push(`beat ${k + 1}: its view "${b.view}" is not one of the scene's views`);
    if (!b.action) out.push(`beat ${k + 1}: no action`);
    if (!b.looksAt) out.push(`beat ${k + 1}: says nothing about what anyone looks at`);
    else if (!eyesOn.some((n) => sameName(n, b.looksAt))) out.push(`beat ${k + 1}: looksAt "${b.looksAt}" is not one of the sheet's targets or people (${eyesOn.join(', ') || 'none listed'})`);
  });
  return out;
};

// `seconds` is the length the director asked for: a sheet off it by more than LENGTH_SLACK shares the
// one corrective ask, and one still off comes back as it is, for the caller to say so.
export const blockScene = async ({ scene, landmarks = '', before = '', people = [], references = [], labels = [], note = '', seconds = null, effort = null, config } = {}, ctx) => {
  const words = String(scene?.text || '').trim();
  if (!words) throw new Error('This scene has no words to block — it needs its script.');
  const title = String(scene.slug || scene.title || '').trim();
  if (!title) throw new Error('This scene has no slugline or title to block it under.');
  const refs = fitList(references, 10, 'plates for the 1st AD');
  if (labels.length !== refs.length) throw new Error(`${refs.length} plates but ${labels.length} names for them.`);
  fitText(words, 12000, 'The scene');
  fitText(String(note || ''), 1500, "The director's note");
  const step = (name, vars = {}, own = {}) => stepWords('shot-list', name, vars, own);
  const system = await step('sheet', { refCount: String(refs.length), minSeconds: String(sheetSeconds()[0]), maxSeconds: String(sheetSeconds()[1]) }, { roster: labels.map((l, i) => `[Image ${i + 1}] ${l}`).join('\n') || await step('sheet-no-plates') });
  const nameLine = async (x) => (x.aka?.length ? step('sheet-aka', {}, { name: x.name, aka: x.aka.join(', ') }) : x.name);
  const brief = {
    title,
    place: scene.place || await step('sheet-place-unset'),
    landmarks: landmarks ? await step('sheet-landmarks-fixed', {}, { landmarks }) : await step('sheet-landmarks-open'),
    people: people.length ? await step('sheet-people', {}, { people: (await Promise.all(people.map(nameLine))).join('; ') }) : '',
    before: before ? await step('sheet-before', {}, { before }) : '',
    words,
    note: String(note || '').trim() ? await step('sheet-note', {}, { note: String(note).trim() }) : '',
    length: seconds ? await step('length', { seconds: String(seconds) }) : '',
  };
  // A line of the brief with nothing to say is left out; the words that go into the lines are untouched.
  const slots = marksOf({ ...brief, retry: '' }, true);
  const frame = await promptStep('shot-list', 'sheet-user', slots);
  const briefWith = (retry) => {
    const own = { ...brief, retry };
    return putIn(frame.split('\n').filter((line) => !Object.keys(own).some((k) => line.trim() === slots[k] && !String(own[k]).trim())).join('\n'), own);
  };
  // A person named in other letter case is that person, under the film's own spelling.
  const spelled = (w) => (people.find((x) => sameName(x.name, w)) || {}).name || w;
  const ask = async (retry) => {
    const { content } = await ctx.client.reason({ prompt: briefWith(retry), systemPrompt: system, images: refs, modelId: getModel('reasoner', config), reasoningEffort: effort || getRuntime(config).reasoningEffort });
    const raw = parseJson(content) || {};
    return {
      seconds: Math.round(Number(raw.seconds)),
      landmarks: landmarks || str(raw.landmarks),
      views: (Array.isArray(raw.views) ? raw.views : []).map((vw) => ({ name: str(vw?.name), from: str(vw?.from) })),
      targets: (Array.isArray(raw.targets) ? raw.targets : []).map(str).filter(Boolean),
      start: str(raw.start),
      beats: (Array.isArray(raw.beats) ? raw.beats : []).map((b) => ({ view: str(b?.view), seconds: Number(b?.seconds), size: str(b?.size), move: str(b?.move), who: (Array.isArray(b?.who) ? b.who : []).map(str).filter(Boolean).map(spelled), action: str(b?.action), looksAt: typeof b?.looksAt === 'string' ? str(b.looksAt) : '' })),
      against: str(raw.against),
      sound: str(raw.sound),
      end: str(raw.end),
    };
  };
  let out = await ask('');
  let bad = sheetProblems(out, people);
  if (bad.length || lengthOff(out.seconds, seconds)) {
    const length = lengthOff(out.seconds, seconds) ? await step('length-retry', { got: String(out.seconds), seconds: String(seconds) }) : '';
    out = await ask([bad.length ? await step('retry', {}, { problems: bullets(bad) }) : '', length].filter(Boolean).join('\n'));
    bad = sheetProblems(out, people);
  }
  if (bad.length) throw new Error(`${title} failed the checks: ${bad.join(' · ')}`);
  return { place: scene.place, ...out, motion: sceneMotion(out) };
};

// A scene sheet as the shot's text: where the camera is for each beat (a new view is a
// cut), what happens, what everyone's eyes are on, the end. Plain words — Camera writes the
// final prompt from it. A sheet that carries its text gives it back; otherwise it is written
// from the shot-list file's `motion-*` steps, read without waiting: the prompt files must have
// been read already.
export const sceneMotion = (sc) => {
  if (sc.motion) return sc.motion;
  const step = (name, vars = {}, own = {}) => stepWordsNow('shot-list', name, vars, own);
  const fromOf = (name) => (sc.views.find((vw) => vw.name === name) || {}).from || name;
  const lines = [step('motion-landmarks', {}, { landmarks: sc.landmarks }), step('motion-start', {}, { start: sc.start })];
  let shot = 0;
  sc.beats.forEach((b, i) => {
    const cut = i === 0 || b.view !== sc.beats[i - 1].view;
    if (cut) shot += 1;
    const where = cut ? step(i === 0 ? 'motion-first' : 'motion-cut', { n: String(shot) }, { from: fromOf(b.view) }) : '';
    const framing = b.size && b.move ? step(b.move === 'Static' ? 'motion-static' : 'motion-move', { size: b.size, move: b.move.toLowerCase() }) : '';
    lines.push([where, framing, b.action, step('motion-eyes', {}, { target: b.looksAt })].filter(Boolean).join(' '));
  });
  if (sc.against) lines.push(step('motion-against', {}, { against: sc.against }));
  lines.push(step('motion-end', {}, { end: sc.end }));
  return lines.join('\n');
};

// A plate edited into another frame of the same world — a place seen from another camera
// position (Designer), or a scene's first view with its people placed (Stills). [Image 1]
// is the source; its aspect ratio is kept.
export const plateEdit = async ({ instruction = '', refs = [], imageModel = defaultImageModelKey(), config } = {}, ctx) => {
  const images = fitList(refs, imageRefCap(imageModel), 'reference images');
  if (!images.length) throw new Error('An edit needs its source plate.');
  const prompt = fitText(String(instruction || '').trim(), 4000, 'The image instruction');
  const { url, cacheUrl } = await ctx.client.generateImage({ prompt, referenceImages: images, keepAspectArea: editImageArea(imageModel), model: getModel(imageModel, config), optimizePrompt: false });
  if (!url) throw new Error('No image came back');
  return { url, cacheUrl, prompt };
};

// AUTHOR one moment from its verbatim span. ONE corrective re-ask names any span dialogue
// the motion dropped; still missing → `missingDialogue` (the card flags it, never silently).
// `people` is the film's people ({ name, aka }), when the caller has them.
export const storyboardAuthor = async ({ script = '', span = '', beat = '', job = '', shotTemplate = '', seconds = 0, prevBeat = '', nextBeat = '', references = [], note = '', settingIndex = 0, people = [], config } = {}, ctx) => {
  const refs = fitList(references, 10, 'plates for the 1st AD');
  fitText(script, 12000, 'The script');
  fitText(span, 4000, "A moment's quote");
  fitText(String(note || ''), 1000, "The director's note");
  // The motion is a prompt for the film's video model — written under that model's own spec.
  const skill = await requireSkillLine(defaultVideoModelKey());
  const tpl = SHOT_TEMPLATE_BY_ID[shotTemplate] || {}; // no id → the framing is left open, never a substituted camera
  const wanted = spanDialogueLines(span, people);
  const step = (name, vars = {}, own = {}) => stepWords('canvas-storyboard', name, vars, own);
  const own = {
    script: String(script),
    span: String(span),
    beat,
    job: String(job || '').trim() || await step('author-job-unset'),
    framing: [tpl.framing, tpl.angle, tpl.move].filter(Boolean).join(', ') || await step('author-framing-unset'),
    prevBeat: prevBeat || await step('author-first'),
    nextBeat: nextBeat || await step('author-last'),
    seconds: Number(seconds) > 0 ? await step('author-seconds', { seconds: String(Math.round(Number(seconds))) }) : await step('author-seconds-unset'),
    settingLine: Number(settingIndex) > 0 ? `\n${await step('author-setting', { n: String(Number(settingIndex)) })}` : '',
    note: String(note || '').trim() ? `${await step('author-note', {}, { note: String(note) })}\n` : '',
  };
  const run = async (retryNote) => {
    const { content } = await ctx.client.reason({
      prompt: await step('author-user', {}, { ...own, retry: retryNote || '' }),
      systemPrompt: await promptStep('canvas-storyboard', 'author', { refCount: String(refs.length), skill }),
      images: refs,
      modelId: getModel('reasoner', config),
      reasoningEffort: getRuntime(config).reasoningEffort,
    });
    const raw = parseJson(content) || {};
    return {
      body: String(raw.body || '').replace(/\s+/g, ' ').trim(),
      motion: String(raw.motion || '').replace(/\s+/g, ' ').trim(),
      audio: String(raw.audio || '').replace(/\s+/g, ' ').trim(),
      expression: String(raw.expression || '').replace(/\s+/g, ' ').trim(),
    };
  };
  let out = await run('');
  let missing = wanted.filter((l) => !normText(out.motion).includes(normText(l)));
  if (missing.length && out.motion) {
    out = await run(`\n${await step('author-dialogue-retry', {}, { lines: quotedList(missing) })}\n`);
    missing = wanted.filter((l) => !normText(out.motion).includes(normText(l)));
  }
  if (!out.body || !out.motion) throw new Error(`Authoring "${beat}" came back empty.`);
  return { ...out, missingDialogue: missing };
};

// ONE storyboard KEYFRAME: one still per shot. The `body` (written by the reference-aware
// division) addresses each reference as [Image N] with what to keep from it; `refs` are the shot's
// reference plates IN [Image 1..N] ORDER (the caller resolves + renumbers them). NOT a blend — each
// image is a distinct addressed subject. composeKeyframePrompt wraps the body with the camera + finish
// lines. Style/expression/ethnicity are optional overrides. One call per shot; the canvas streams them.
// A camera change under the edit lock, as words: the preset's framing, angle and lens.
const cameraWords = (camera) => [camera.framing, camera.angle, camera.cinematography].filter(Boolean).join(', ');

// EDIT PROMPT under the image model's skill: the planner reads the frame (+ refs) and
// writes the change-only edit from the user's instruction and the camera choice. Every
// [Image N] the instruction cites must survive — checked in code, ONE corrective re-ask,
// and whatever is still missing is returned for the caller to report.
export const composeFrameEdit = async ({ instruction = '', camera = null, annotated = false, refs = [], imageModel = defaultImageModelKey(), config } = {}, ctx) => {
  const text = fitText(String(instruction || '').trim(), 2000, 'The edit instruction');
  const wanted = [...new Set([...text.matchAll(/\[Image \d+\]/g)].map((m) => m[0]))];
  // Drawn marks on the frame are part of the instruction: they say WHERE to change, and the
  // result must carry none of them.
  const systemPrompt = await promptStep('canvas-storyboard', 'edit-compose', {
    refCount: String(refs.length),
    cameraLine: camera ? await promptStep('canvas-storyboard', 'edit-camera-change', { camera: cameraWords(camera) }) : await promptStep('canvas-storyboard', 'edit-camera-keep'),
    marksLine: annotated ? `\n${await promptStep('canvas-storyboard', 'edit-marks')}\n` : '',
    skill: await requireSkillLine(imageModel),
  });
  const run = async (retry) => {
    const { content } = await ctx.client.reason({
      prompt: (await stepWords('canvas-storyboard', 'edit-compose-user', {}, { instruction: text })) + retry,
      systemPrompt,
      images: refs,
      modelId: getModel('reasoner', config),
      reasoningEffort: getRuntime(config).reasoningEffort,
    });
    return String(content || '').replace(/^```\w*\s*|\s*```$/g, '').trim();
  };
  let prompt = await run('');
  let missing = wanted.filter((t) => !prompt.includes(t));
  if (!prompt || missing.length) {
    prompt = await run(`\n\n${missing.length ? await promptStep('canvas-storyboard', 'edit-compose-retry', { missing: missing.join(', ') }) : await promptStep('canvas-storyboard', 'edit-compose-retry-empty')}`);
    missing = wanted.filter((t) => !prompt.includes(t));
  }
  if (!prompt) throw new Error('The edit prompt came back empty.');
  return { prompt, missing };
};

export const storyboardKeyframe = async ({ body = '', shotTemplate = '', style = '', expression = '', ethnicity = '', refs = [], imageModel = defaultImageModelKey(), frameEdit = false, frameEditAnnotated = false, composeEdit = false, camera = null, config } = {}, ctx) => {
  const images = fitList(refs, imageRefCap(imageModel), 'reference images'); // attach in order → [Image 1..N] (Pro: 10, Lite: 6)
  // frameEdit = the Edit-shot editor's structure lock: [Image 1] IS the current frame and
  // the body is the CHANGE. composeEdit (the edit dialogs) has the planner write the edit
  // under the image model's skill — camera and drawn marks included. Internal fixed
  // instructions (no composeEdit) keep the lean EDIT template, text verbatim.
  let prompt;
  let editMissing = [];
  if (frameEdit && composeEdit) {
    ({ prompt, missing: editMissing } = await composeFrameEdit({ instruction: body, camera, annotated: frameEditAnnotated, refs: images, imageModel, config }, ctx));
  } else if (frameEdit) {
    const change = [camera ? await promptStep('image-prompt', 'frame-edit-reframe', { camera: cameraWords(camera) }) : '', String(body || '').trim()].filter(Boolean).join(' ');
    prompt = await stepWords('image-prompt', frameEditAnnotated ? 'frame-edit-drawn' : 'frame-edit', {}, { instruction: fitText(change, 2000, 'The edit') });
  } else {
    prompt = await composeKeyframePrompt({ body, shotTemplate, style, expression, ethnicity });
  }
  const { url, cacheUrl } = await ctx.client.generateImage({
    prompt,
    referenceImages: images,
    // An edit keeps the source frame's aspect ratio ([Image 1] is the frame); a fresh
    // render is a 16:9 keyframe.
    ...(frameEdit ? { keepAspectArea: editImageArea(imageModel) } : { size: keyframeImageSize(imageModel) }),
    model: getModel(imageModel, config),
    // Edit-locked renders take the FAST path — thinking explicitly disabled (the frame
    // carries the structure; chain-of-thought only adds latency). Composed renders keep
    // the model default (no flag sent).
    ...(frameEdit ? { optimizePrompt: false } : {}),
  });
  if (!url) throw new Error('No keyframe URL in response');
  return { url, cacheUrl, prompt, editMissing }; // prompt = the EXACT sent prompt — stashed as promptUsed
};

// An authored moment numbers its references from 1; the sheet numbers them across the whole pool.
export const localToPoolTags = (text, figures) => {
  let t = String(text || '');
  (figures || []).forEach((g, i) => { t = t.split(`[Image ${i + 1}]`).join(`@@P${g}@@`); });
  return t.replace(/@@P(\d+)@@/g, '[Image $1]');
};

// THE PANELS, in one call: the key moments picked and every panel written together, so the model's
// spec rides once and each panel is written knowing the whole board. The film's place plates join
// the pool from the start, so a moment set in a place is written with its setting. Every promise
// is checked in code — the count asked for, a title, each quote verbatim, a length the film's video
// model can shoot, a place, references in range, every spoken line of the quote in the motion —
// with ONE corrective ask naming what failed; whatever still fails is an error. `plateOf(place)`
// gives the film's plate for a place, or nothing. `people` is the film's people ({ name, aka }),
// when the caller has them.
export const storyboardPanels = async ({ script = '', style = '', references = [], labels = [], places = [], plateOf = () => null, note = '', count = 0, people = [], config } = {}, ctx) => {
  const text = String(script || '').trim();
  if (!text) throw new Error('Write the script first.');
  if (labels.length && labels.length !== references.length) throw new Error(`${references.length} plates but ${labels.length} names for them.`);
  const pool = [...references];
  const names = [...labels];
  const settingOf = new Map();
  for (const place of places) { // eslint-disable-line no-restricted-syntax
    const plate = plateOf(place);
    if (!plate) continue; // eslint-disable-line no-continue
    // eslint-disable-next-line no-await-in-loop
    if (!pool.includes(plate)) { pool.push(plate); names.push(await stepWords('storyboard', 'board-place', {}, { place })); }
    settingOf.set(place.toLowerCase(), pool.indexOf(plate) + 1);
  }
  const refs = fitList(pool, 10, 'plates for the storyboard');
  fitText(text, 12000, 'The script');
  fitText(String(note || ''), 1500, "The director's note");
  const videoModel = defaultVideoModelKey();
  const seconds = momentSeconds(videoModel);
  const settings = (await Promise.all([...settingOf].map(([place, n]) => stepWords('storyboard', 'board-setting', { n: String(n) }, { place: places.find((x) => x.toLowerCase() === place) })))).join('; ');
  const system = await stepWords('storyboard', 'board', { refCount: String(refs.length), minSeconds: String(seconds[0]), maxSeconds: String(seconds[1]) }, {
    templates: await shotTemplateCatalog(),
    settings: settings ? await stepWords('storyboard', 'board-settings', {}, { settings }) : '',
    skill: await requireSkillLine(videoModel),
  });
  const userNote = [note, count ? await promptStep('storyboard', 'board-count', { count: String(count) }) : ''].filter(Boolean).join('\n');
  const world = await worldNote(names, places);
  const ask = async (retry) => {
    const { content } = await ctx.client.reason({
      prompt: await momentsAsk({ script: text, style, world, note: userNote, retry }),
      systemPrompt: system,
      images: refs,
      modelId: getModel('reasoner', config),
      reasoningEffort: getRuntime(config).reasoningEffort,
    });
    const raw = parseJson(content) || {};
    return (Array.isArray(raw.moments) ? raw.moments : []).map((m) => {
      const figs = Array.isArray(m?.figures) ? [...new Set(m.figures.map((x) => Number(x)))] : [];
      const place = String(m?.place || '').replace(/\s+/g, ' ').trim();
      const setting = settingOf.get(place.toLowerCase());
      const figures = figs.filter((x) => x >= 1 && x <= refs.length);
      return {
        beat: String(m?.title || '').replace(/\s+/g, ' ').trim(),
        job: String(m?.turn || '').replace(/\s+/g, ' ').trim(),
        // An id outside the library stays EMPTY — no camera is ever substituted.
        shotTemplate: SHOT_TEMPLATE_BY_ID[m?.shotTemplate] ? m.shotTemplate : '',
        figures: setting && !figures.includes(setting) ? [...figures, setting] : figures,
        badFigures: figs.filter((x) => !(x >= 1 && x <= refs.length)),
        intExt: /^int/i.test(String(m?.intExt || '')) ? 'INT' : /^ext/i.test(String(m?.intExt || '')) ? 'EXT' : '',
        place,
        seconds: Math.round(Number(m?.seconds)),
        // The quote keeps its line breaks — it IS the script's own text.
        span: String(m?.quote || '').trim(),
        body: String(m?.body || '').replace(/\s+/g, ' ').trim(),
        motion: String(m?.motion || '').replace(/\s+/g, ' ').trim(),
        audio: String(m?.audio || '').replace(/\s+/g, ' ').trim(),
        expression: String(m?.expression || '').replace(/\s+/g, ' ').trim(),
      };
    });
  };
  const problemsOf = (moments) => {
    if (!moments.length) return ['no moments came back'];
    const out = momentProblems(moments, text, refs.length, seconds);
    if (count && moments.length !== count) out.push(`${moments.length} moments came back, not the ${count} asked for`);
    moments.forEach((m, i) => {
      const tag = momentTag(m, i);
      if (!m.body || !m.motion) out.push(`${tag}: body and motion are both needed`);
      const lost = spanDialogueLines(m.span, people).filter((l) => !normText(m.motion).includes(normText(l)));
      if (lost.length) out.push(`${tag}: its motion lacks these spoken lines of its quote: ${quotedList(lost)}`);
    });
    return out;
  };
  let moments = await ask('');
  let problems = problemsOf(moments);
  if (problems.length) {
    moments = await ask(await retryAsk('storyboard', problems));
    problems = problemsOf(moments);
  }
  if (count && moments.length && moments.length !== count) throw new Error(`The script gave ${moments.length} key moments, not the ${count} asked for.`);
  if (problems.length) throw new Error(`The storyboard failed the checks: ${problems.join(' · ')}`);
  return { panels: moments.map(({ badFigures, ...m }) => ({ ...m, missingDialogue: [] })), references: refs };
};

// ONE SHOT'S BOARD. The shot's own words in the script become panels, from its first frame to its
// last, so the director sees the shot before anything is filmed. `before` and `after` say what the
// shot picks up from and hands on to: { panel } is a neighbour's panel as its board has it,
// { words } its words in the script when it has no board, and none of them the film's first or
// last shot. `before.figures` are the plates that panel shows, by their number here: a first frame
// (the first panel and the panels that hold it) that shows none of them does not follow from it,
// unless the script jumps. The answer's `follows` are the plates the first frame shares with it.
const MIN_BOARD_PANELS = 2;
// The most panels one sheet is drawn with.
export const BOARD_PANELS_MAX = 12;
// The screen a board's panels are frames of.
export const BOARD_FRAME = '16:9';
// A panel's action is lettered under it as its caption: a few plain words.
export const BOARD_CAPTION_WORDS = 12;
const wordsIn = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;
const CITES_A_PLATE = /\[\s*Image\s*\d+\s*\]/i;
// How many plates one board's planner is shown.
export const BOARD_PLATES = 10;
const SAYS_SOMETHING = /[\p{L}\p{N}]/u;
// What of a shot's words no panel quotes (`left`), and which panels quote words that are not there
// after the panel before (`stray`, by number). Words are compared without their layout: case,
// spacing and punctuation.
export const boardCoverage = (words, quotes) => {
  const src = normText(words);
  const left = [];
  const stray = [];
  let at = 0;
  quotes.forEach((q, i) => {
    const n = normText(q);
    const found = n ? src.indexOf(n, at) : -1;
    if (found < 0) { stray.push(i + 1); return; }
    const gap = src.slice(at, found).trim();
    if (SAYS_SOMETHING.test(gap)) left.push(gap);
    at = found + n.length;
  });
  const tail = src.slice(at).trim();
  if (SAYS_SOMETHING.test(tail)) left.push(tail);
  return { left, stray };
};
const neighbourNote = async (given, { panel, words, none }) => {
  if (given?.panel) return stepWords('storyboard', panel, {}, { body: given.panel });
  if (given?.words) return stepWords('storyboard', words, {}, { words: given.words });
  return promptStep('storyboard', none);
};
export const shotBoard = async ({ words = '', script = '', heading = '', landmarks = '', before = null, after = null, references = [], labels = [], note = '', config } = {}, ctx) => {
  const text = String(words || '').trim();
  if (!text) throw new Error('The shot has no words in the script.');
  if (labels.length !== references.length) throw new Error(`${references.length} plates but ${labels.length} names for them.`);
  const refs = fitList(references, BOARD_PLATES, "plates for the shot's board");
  fitText(text, 12000, "The shot's words");
  const film = String(script || '').trim() ? `${await stepWords('storyboard', 'shot-board-film', {}, { script: fitText(String(script).trim(), 12000, 'The script') })}\n` : '';
  fitText(String(note || ''), 1500, "The director's note");
  const system = await stepWords('storyboard', 'shot-board', { refCount: String(refs.length), captionWords: String(BOARD_CAPTION_WORDS), maxPanels: String(BOARD_PANELS_MAX) });
  const place = String(landmarks || '').trim() ? `${await stepWords('storyboard', 'shot-board-place', {}, { landmarks })}\n` : '';
  const beforeNote = await neighbourNote(before, { panel: 'shot-board-before', words: 'shot-board-before-words', none: 'shot-board-first' });
  const afterNote = await neighbourNote(after, { panel: 'shot-board-after-panel', words: 'shot-board-after', none: 'shot-board-last' });
  const world = await worldNote(labels, []);
  const noteLine = String(note || '').trim() ? `\n${await stepWords('storyboard', 'moments-note', {}, { note })}\n` : '';
  const ask = async (retry) => {
    const { content } = await ctx.client.reason({
      prompt: await stepWords('storyboard', 'shot-board-user', {}, { heading, words: text, film, place, before: beforeNote, after: afterNote, world, note: noteLine, retry }),
      systemPrompt: system,
      images: refs,
      modelId: getModel('reasoner', config),
      reasoningEffort: getRuntime(config).reasoningEffort,
    });
    const raw = parseJson(content) || {};
    return {
      carries: String(raw.carries || '').replace(/\s+/g, ' ').trim(),
      // The film's first shot follows nothing, so it cannot jump from it.
      jump: !!(before?.panel || before?.words) && raw.jump === true,
      panels: (Array.isArray(raw.panels) ? raw.panels : []).map((m, i) => {
        const figs = Array.isArray(m?.figures) ? [...new Set(m.figures.map((x) => Number(x)))] : [];
        return {
          // The camera has not moved since the panel before: the same frame, the action further along.
          holds: i > 0 && m?.holds === true,
          // The quote keeps its line breaks: it is the script's own text. A panel that goes on with
          // words already quoted has none.
          quote: String(m?.quote || '').trim(),
          // What is being done in the panel, in one line: a board shows action, never a pose.
          action: String(m?.action || '').replace(/\s+/g, ' ').trim(),
          body: String(m?.body || '').replace(/\s+/g, ' ').trim(),
          figures: figs.filter((x) => x >= 1 && x <= refs.length),
          badFigures: figs.filter((x) => !(x >= 1 && x <= refs.length)),
        };
      }),
    };
  };
  const carried = before?.panel ? (before.figures || []).filter((n) => n >= 1 && n <= refs.length) : [];
  // The shot's first frame: its first panel and the panels that hold it.
  const opening = (board) => { const cut = board.panels.findIndex((m, i) => i > 0 && !m.holds); return board.panels.slice(0, cut < 0 ? board.panels.length : cut); };
  const followsOf = (board) => carried.filter((n) => opening(board).some((m) => m.figures.includes(n)));
  const problemsOf = (board) => {
    if (board.panels.length < MIN_BOARD_PANELS) return [`${board.panels.length} panels came back: a shot's board has at least ${MIN_BOARD_PANELS}, its first frame and its last`];
    if (board.panels.length > BOARD_PANELS_MAX) return [`${board.panels.length} panels came back: a shot's board has at most ${BOARD_PANELS_MAX}`];
    const out = [];
    const src = normText(text);
    board.panels.forEach((m, i) => {
      const tag = `panel ${i + 1}`;
      if (m.quote && (!normText(m.quote) || !src.includes(normText(m.quote)))) out.push(`${tag}: its quote is not word-for-word in the shot's words`);
      if (!m.action) out.push(`${tag}: no action — say who is doing what at this instant`);
      else if (wordsIn(m.action) > BOARD_CAPTION_WORDS) out.push(`${tag}: its action is ${wordsIn(m.action)} words; a caption is at most ${BOARD_CAPTION_WORDS}`);
      else if (CITES_A_PLATE.test(m.action)) out.push(`${tag}: its action cites a reference; a caption is plain words`);
      if (!m.body) out.push(`${tag}: no body`);
      if (m.badFigures.length) out.push(`${tag}: figures ${m.badFigures.join(', ')} are not attached (${refs.length} references)`);
    });
    // A board with no frame held shows moments, not an action happening.
    if (!board.panels.some((m) => m.holds)) out.push('no panel holds the frame of the one before it: follow an action through two or three panels from one camera position');
    const quoting = board.panels.map((m, i) => ({ n: i + 1, quote: m.quote })).filter((x) => x.quote);
    const { left, stray: strayOf } = boardCoverage(text, quoting.map((x) => x.quote));
    const stray = strayOf.map((k) => quoting[k - 1].n);
    if (stray.length) out.push(`panels ${stray.join(', ')} quote words out of the script's order, or words another panel already quotes`);
    left.forEach((gap) => out.push(`no panel shows these words of the shot: ${quotedList([gap])}`));
    if (carried.length && !board.jump && !followsOf(board).length) out.push(`the first frame shows none of what the shot before ended on (${carried.map((n) => `[Image ${n}]`).join(', ')}): it picks up from there, or jump is true when the script jumps`);
    return out;
  };
  let board = await ask('');
  let problems = problemsOf(board);
  if (problems.length) {
    board = await ask(await retryAsk('storyboard', problems));
    problems = problemsOf(board);
  }
  if (problems.length) throw new Error(`The board failed the checks: ${problems.join(' · ')}`);
  const follows = followsOf(board);
  // A shot that picks up what the one before ended on follows it, whatever the planner called it.
  return { follows, jump: board.jump && !follows.length, carries: follows.length ? board.carries : '', panels: board.panels.map(({ badFigures, ...m }) => m), references: refs };
};

// A shot's board as one picture: its panels in order on one sheet, drawn from the shot's plates
// ([Image N] in a panel's body is the Nth of `references`), every panel the screen's own frame,
// each with its action lettered under it and an arrow along its movement; a panel that holds is
// drawn as the frame before it, a moment later. `style` is the director's look; with
// none, the look boards are drawn in.
export const shotBoardSheet = async ({ panels = [], style = '', references = [], imageModel = defaultImageModelKey(), config } = {}, ctx) => {
  const images = fitList(references, imageRefCap(imageModel), 'reference images');
  const count = panels.length;
  // The sheet has the screen's own shape, so its panels keep theirs in a grid as wide as it is tall.
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const lines = (await Promise.all(panels.map((m, i) => stepWords('storyboard', i > 0 && m.holds ? 'shot-sheet-panel-held' : 'shot-sheet-panel', { n: String(i + 1), before: String(i) }, { body: m.body, caption: m.action })))).join(' ');
  const look = String(style || '').trim() ? `${await stepWords('storyboard', 'keyframe-style', {}, { style: String(style).trim() })}.` : await promptStep('storyboard', 'shot-sheet-look');
  const { url, cacheUrl } = await ctx.client.generateImage({
    prompt: await stepWords('storyboard', 'shot-sheet-image', { rows: String(rows), cols: String(cols), count: String(count), ratio: BOARD_FRAME }, { panels: lines, style: look }),
    referenceImages: images,
    size: keyframeImageSize(imageModel),
    model: getModel(imageModel, config),
  });
  if (!url) throw new Error('No storyboard sheet URL in response');
  return { url, cacheUrl };
};

// SINGLE-IMAGE mode: render the WHOLE storyboard as ONE sheet (a grid of numbered panels). Composed
// from the division `shots` + the full reference pool (attached in [Image 1..N] order, so the panel
// bodies' [Image N] map correctly and the cast stays consistent). One image call → one image.
// `title` is the film's own title, when it has one.
export const storyboardSheet = async ({ shots = [], style = '', title = '', references = [], imageModel = defaultImageModelKey(), config } = {}, ctx) => {
  const images = fitList(references, imageRefCap(imageModel), 'reference images');
  const { url, cacheUrl } = await ctx.client.generateImage({
    prompt: await composeStoryboardSheetPrompt({ shots, style, title }),
    referenceImages: images,
    size: keyframeImageSize(imageModel),
    model: getModel(imageModel, config),
  });
  if (!url) throw new Error('No storyboard sheet URL in response');
  return { url, cacheUrl };
};

// Re-derive ONE shot's [Image N] body for a chosen figure set — the Expand editor's "Re-derive from
// references" (run after the director toggles/adds references on a keyframe). Sees the WHOLE pool as
// [Image 1..N] (same numbering as the division) and rewrites just this shot's body to address
// `figures` with roles + keep-identity. Returns { body, expression } in GLOBAL [Image N] numbering.
export const storyboardShotBody = async ({ script = '', beat = '', figures = [], style = '', references = [], config } = {}, ctx) => {
  const refs = fitList(references, 8, 'reference images');
  const { content } = await ctx.client.reason({
    prompt: await stepWords('canvas-storyboard', 'frame-user', { figures: JSON.stringify((figures || []).filter((x) => x >= 1 && x <= refs.length)) }, {
      script: String(script || '').trim() || await promptStep('canvas-storyboard', 'frame-script-unset'),
      beat: beat || await promptStep('canvas-storyboard', 'frame-shot-unset'),
      style: String(style || '').trim() || await promptStep('storyboard', 'style-unset'),
    }),
    systemPrompt: await promptStep('canvas-storyboard', 'frame', { refCount: String(refs.length) }),
    images: refs,
    modelId: getModel('reasoner', config),
    reasoningEffort: getRuntime(config).reasoningEffort,
  });
  const raw = parseJson(content) || {};
  const body = String(raw.body || raw.prompt || '').replace(/\s+/g, ' ').trim();
  if (!body) throw new Error('The shot rewrite came back empty.');
  return { body, expression: String(raw.expression || '').replace(/\s+/g, ' ').trim() };
};


// ENHANCE a rendered still — the agentic finishing pass: ONE tap = a
// VLM look at the frame (writes a tailored change-only instruction: micro-detail,
// light shaping, texture, atmosphere) + ONE structure-locked frameEdit applying it.
// Composition/identity/blocking are hard-locked by both the instruction contract and
// the frameEdit grammar. Returns the new frame + the instruction (surfaced, never silent).
export const enhanceStill = async ({ imageUrl, context = '', imageModel = defaultImageModelKey(), onPhase, config } = {}, ctx) => {
  if (!imageUrl) throw new Error('Enhance needs the rendered still.');
  if (onPhase) onPhase('look'); // step 1 of 2 — the VLM studies the frame
  const { content } = await ctx.client.reason({
    prompt: await promptStep('canvas-storyboard', 'enhance-user'),
    systemPrompt: await stepWords('canvas-storyboard', 'enhance', {}, { context: String(context || '').trim() ? `\n${await stepWords('canvas-storyboard', 'enhance-context', {}, { context: fitText(String(context || ''), 1200, "The shot's text") })}\n` : '' }),
    images: [imageUrl],
    modelId: getModel('reasoner', config),
    reasoningEffort: getRuntime(config).reasoningEffort,
  });
  const instruction = String((parseJson(content) || {}).instruction || '').trim();
  if (!instruction) throw new Error('The finishing pass came back empty.');
  if (onPhase) onPhase('edit'); // step 2 of 2 — the locked edit renders
  const { url, cacheUrl, prompt } = await storyboardKeyframe({ body: instruction, refs: [imageUrl], imageModel, frameEdit: true, config }, ctx);
  return { url, cacheUrl, instruction, prompt };
};

// Take Viewer 📝: ONE extracted still → prompt-ready text (subjects, blocking, setting,
// camera, light) from the planner. One explicit tap = one call; the canvas
// lands the text as an editable NOTE node beside the take. Returns { text }.
export const describeFrame = async ({ imageUrl, config } = {}, ctx) => {
  if (!imageUrl) throw new Error('Describe needs the extracted frame.');
  const { content } = await ctx.client.reason({
    prompt: await promptStep('take-viewer', 'describe-frame', {}),
    images: [imageUrl],
    modelId: getModel('reasoner', config),
    reasoningEffort: getRuntime(config).reasoningEffort,
  });
  const text = String(content || '').trim();
  if (!text) throw new Error('The frame description came back empty.');
  return { text };
};

// ---- the pre-production draft: cast + places, from the idea ----------------------
// ONE read derives everything the film needs to anchor every shot — 1–2 characters
// and 1–2 locations — under a single shared visual style, so the whole draft is
// consistent BY CONSTRUCTION (the style sentence is appended to every plate prompt
// deterministically — no separate "look" frame needed). Each is generated ONCE; those
// plates become the canonical anchors every shot then references. In the UI the results
// land as CANDIDATES with suggested-role chips — the user's tag locks them; headless
// runs (no human) adopt them directly.
export const CAST_ROLE = { character: 'character', creature: 'character', location: 'location', prop: 'prop' };
const castTypeOf = (c) => String(c?.type || c?.role || '').trim().toLowerCase();
// What a cast plan must give for every asset: one of the cast's own types, and a name.
export const castPlanProblems = (arr) => (arr || []).flatMap((c, i) => {
  const tag = `asset ${i + 1}${String(c?.name || '').trim() ? ` ("${String(c.name).trim()}")` : ''}`;
  return [
    CAST_ROLE[castTypeOf(c)] ? '' : `${tag}: its type ${castTypeOf(c) ? `"${castTypeOf(c)}" ` : ''}is not one of ${Object.keys(CAST_ROLE).join(', ')}`,
    String(c?.name || '').trim() ? '' : `${tag}: no name`,
  ].filter(Boolean);
});

// Render a parsed asset array (the cast schema — type + facePrompt/bodyPrompt/presencePrompt/
// prompt) into bible PLATES. Used by castFromIdea (the Cast & World idea read). Each plate carries
// its source asset id + a `primary` flag (the identity anchor: the FACE for a character, the single
// plate otherwise). Streams onPlan/onEntry; the canvas tags/locks the plates.
export const castDraftFromParsed = async ({ arr, style = '', imageModel = defaultImageModelKey(), thinking = false, references = [], max = 8, config } = {}, ctx, hooks = {}) => {
  const onPlan = hooks.onPlan || (() => {});
  const onEntry = hooks.onEntry || (() => {});
  // The shared style rides on EVERY plate — consistency by construction.
  const withStyle = (p) => [String(p || '').trim(), style].filter(Boolean).join('. ');
  // A portrait plate is an IDENTITY ANCHOR, not a scene still: every character FACE plate's
  // prompt closes with the cast file's `portrait-spec` step, whatever the planner wrote.
  const portraitSpec = await promptStep('cast', 'portrait-spec');
  // Cast plates render at 4K, each in the shape that fits it: a head PORTRAIT (3:4)
  // for facial fidelity in close-ups, a LANDSCAPE full-body TURNAROUND sheet (4:3 —
  // frontal + side views side by side) head-to-toe, a LANDSCAPE establishing frame
  // (16:9) for places.
  const FACE_SIZE = resolveImageSize('4K', '3:4');
  const BODY_SIZE = resolveImageSize('4K', '4:3');
  const PLACE_SIZE = resolveImageSize('4K', '16:9');
  const CREATURE_SIZE = resolveImageSize('4K', '16:9'); // an in-world PRESENCE, cinematic — not a portrait
  const PROP_SIZE = resolveImageSize('4K', '4:3');       // a clean object / vehicle reference
  // Flatten the assets into a PLATE LIST, each rendered in the shape its TYPE needs:
  //  • character → frontal FACE portrait (identity anchor) + full-body turnaround sheet
  //    (the body refs the face so the sheet keeps the close-up's identity)
  //  • creature  → ONE in-world "presence" plate (a bible 'character' ref, but obscured /
  //    atmospheric — no portrait spec: a neutral frontal mugshot would kill an obscured antagonist)
  //  • prop      → ONE clean object / vehicle reference (bible 'prop')
  //  • location  → ONE establishing plate
  //  An asset with no name, or a type outside these four, is an error naming it.
  //  `assetId`/`primary` tag each plate to its source asset (the FACE is the primary anchor) so
  //  a caller can wire a SHOT card's refs to the right plate. (`c.role` tolerated alongside `c.type`.)
  const plates = [];
  const assets = fitList(arr, max, 'assets in the cast plan');
  const unusable = castPlanProblems(assets);
  if (unusable.length) throw new Error(`The cast plan cannot be drawn: ${unusable.join(' · ')}`);
  // An asset citing an attached reference image renders WITH it: the source design (a
  // storyboard panel, a sketch, a photo) rides as [Image 1] and the prompt pins the identity
  // to it.
  const fromImage = await promptStep('cast', 'from-image', { name: markOf('name'), prompt: markOf('prompt') });
  assets.forEach((c, ci) => {
    const aid = String(c?.id != null ? c.id : ci);
    const type = castTypeOf(c);
    const role = CAST_ROLE[type];
    const name = String(c.name).trim();
    const face = String(c?.facePrompt || '').trim();
    const body = String(c?.bodyPrompt || '').trim();
    const presence = String(c?.presencePrompt || '').trim();
    const single = String(c?.prompt || '').trim();
    const extRef = references[(Number(c?.fromImage) || 0) - 1] || null;
    const pinned = (prompt) => (extRef ? putIn(fromImage, { name, prompt }) : prompt);
    if (type === 'character' && face) {
      const faceKey = `cast-${ci}-face`;
      plates.push({ key: faceKey, role: 'character', name: `${name} · face`, prompt: `${pinned(withStyle(face))}. ${portraitSpec}`, extRef, size: FACE_SIZE, assetId: aid, primary: true });
      if (body) plates.push({ key: `cast-${ci}-body`, role: 'character', name: `${name} · body`, prompt: withStyle(body), refFrom: faceKey, size: BODY_SIZE, assetId: aid, primary: false });
    } else if (type === 'creature' && (presence || single || face)) {
      plates.push({ key: `cast-${ci}`, role: 'character', name, prompt: pinned(withStyle(presence || single || face)), extRef, size: CREATURE_SIZE, assetId: aid, primary: true });
    } else if (single || face || presence) {
      plates.push({ key: `cast-${ci}`, role, name, prompt: pinned(withStyle(single || face || presence)), extRef, size: role === 'prop' ? PROP_SIZE : PLACE_SIZE, assetId: aid, primary: true });
    }
  });
  if (!plates.length) throw new Error('The production draft returned no usable assets — rephrase the idea.');
  // Announce the PLAN before any image renders (role + name + asset tag) so the UI can
  // place loading cards immediately — no silent minute.
  onPlan(plates.map(({ role, name, assetId, primary }) => ({ role, name, assetId, primary })));

  const entries = [];
  const urlByKey = {};
  // One call per plate, with exactly its prompt: a rejection is that plate's failure,
  // reported with the model's reason — never re-rolled, never reworded.
  const genImage = (prompt, refUrl, size) => ctx.client.generateImage({
    prompt,
    ...(refUrl ? { referenceImages: [refUrl] } : {}),
    // Pro caps the image AREA at 2048² — the 4K plate sizes scale down to fit there.
    size: clampSizeForModel(imageModel, size),
    model: getModel(imageModel, config),
    // Pro "thinking" prompt optimization — applies to the TEXT-TO-IMAGE plates
    // (faces/places/props); the body sheet refs its face, so the transport drops it there.
    optimizePrompt: !!thinking && imageTraits(imageModel).thinkingToggle,
  });
  const renderPlate = (p, idx) => async () => {
    try {
      // A body plate waits on its face's URL so the sheet inherits the exact face — with
      // no face there is no body sheet.
      if (p.refFrom && !urlByKey[p.refFrom]) throw new Error('its face plate did not render');
      const out = await genImage(p.prompt, p.refFrom ? urlByKey[p.refFrom] : (p.extRef || null), p.size);
      urlByKey[p.key] = out.url;
      const entry = { id: p.key, role: p.role, name: p.name, url: out.url, cacheUrl: out.cacheUrl || null, locked: true, assetId: p.assetId, primary: p.primary, prompt: p.prompt };
      entries.push(entry);
      onEntry(entry, idx);
    } catch (err) {
      onEntry({ id: p.key, role: p.role, name: p.name, url: '', failed: true, error: err?.message || 'did not render', assetId: p.assetId, primary: p.primary, prompt: p.prompt }, idx);
    }
  };
  // Phase 1: faces + locations (no dependency). Phase 2: bodies (ref their face).
  const indep = plates.map((p, idx) => (p.refFrom ? null : renderPlate(p, idx))).filter(Boolean);
  const deps = plates.map((p, idx) => (p.refFrom ? renderPlate(p, idx) : null)).filter(Boolean);
  await runWithConcurrency(indep, 3);
  await runWithConcurrency(deps, 3);
  if (!entries.length) throw new Error('The production draft could not generate any anchors.');
  return entries;
};

// Idea → the cast & world PLAN (one read, no images): the asset list + the shared style.
// castFromIdea renders it; a caller that shows the plan before paying calls this alone.
// `existing` = the film's elements that already exist ({ name, kind, plated }): unplated ones
// are planned under their exact names; plated ones are not planned again.
const KIND_TYPE = { character: 'character', location: 'location', prop: 'prop' };
const existingNote = async (existing) => {
  const todo = existing.filter((e) => !e.plated);
  const done = existing.filter((e) => e.plated);
  return [
    todo.length ? await stepWords('cast', 'existing-todo', {}, { list: todo.map((e) => `- "${e.name}" (${KIND_TYPE[e.kind]})`).join('\n') }) : '',
    done.length ? await stepWords('cast', 'existing-done', {}, { list: done.map((e) => `"${e.name}"`).join(', ') }) : '',
  ].filter(Boolean).join('\n');
};
// `problems` is what a check found wrong with the plan before this one: it rides as the one
// corrective ask.
export const castPlanFromIdea = async ({ idea, ethnicity = '', references = [], existing = [], note = '', problems = [], config } = {}, ctx) => {
  const t = String(idea || '').trim();
  if (!t && !references.length) throw new Error('The production draft needs the film idea, or reference art to derive it from.');
  const { content } = await ctx.client.reason({
    // Ethnicity steers the PLANNER (which writes every character description), so all
    // plates inherit it consistently.
    prompt: await stepWords('cast', 'cast-user', {}, {
      idea: t || await promptStep('cast', 'idea-unset'),
      ethnicity: String(ethnicity || '').trim() || await promptStep('cast', 'ethnicity-unset'),
      refNote: references.length ? await promptStep('cast', references.length > 1 ? 'ref-note-many' : 'ref-note-one', { count: String(references.length) }) : '',
      existing: await existingNote(existing),
      note: String(note || '').trim() ? await stepWords('cast', 'director-note', {}, { note: fitText(String(note).trim(), 2000, 'The note to Casting') }) : '',
      retry: problems.length ? await stepWords('cast', 'retry', {}, { problems: bullets(problems) }) : '',
    }),
    systemPrompt: await promptStep('cast', 'cast'),
    images: references,
    modelId: getModel('reasoner', config),
    reasoningEffort: getRuntime(config).reasoningEffort,
  });
  const raw = parseJson(content);
  const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.assets) ? raw.assets : null);
  if (!arr || !arr.length) throw new Error('The production draft returned nothing — provide bible images or rephrase the idea.');
  const style = (raw && !Array.isArray(raw) && String(raw.style || '').trim()) || '';
  return { arr, style };
};

// Idea → cast & world (the original entry): the plan, checked (every asset typed and named —
// ONE corrective ask, then an error), then the shared renderer draws the bible plates.
export const castFromIdea = async ({ idea, ethnicity = '', imageModel = defaultImageModelKey(), thinking = false, references = [], config } = {}, ctx, hooks = {}) => {
  let plan = await castPlanFromIdea({ idea, ethnicity, references, config }, ctx);
  let problems = castPlanProblems(plan.arr);
  if (problems.length) {
    plan = await castPlanFromIdea({ idea, ethnicity, references, problems, config }, ctx);
    problems = castPlanProblems(plan.arr);
  }
  if (problems.length) throw new Error(`The cast plan failed the checks: ${problems.join(' · ')}`);
  return castDraftFromParsed({ arr: plan.arr, style: plan.style, imageModel, thinking, references, config }, ctx, hooks);
};
