// Storyboard core. Canvas's KEY MOMENTS (storyboardMoments → storyboardAuthor: script → key
// moments, body · motion · audio per moment) and storyboardKeyframe (each shot's still); the
// shot list's reading and cover (blockScene); FilmAgent's board frames (boardFrame, boardLabels);
// and the pre-production draft (castFromIdea).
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
  labels.length ? `${await stepWords('canvas-storyboard', 'plates', {}, { plates: labels.map((l, i) => `[Image ${i + 1}] ${l}`).join('\n') })}\n` : '',
  places.length ? `${await stepWords('canvas-storyboard', 'places', {}, { places: places.map((x) => `- ${x}`).join('\n') })}\n` : '',
].join('');
// The instruction of a moments call: the script, the look, the film's plates and places, the
// director's note and the corrective ask, each in its own words.
const momentsAsk = async ({ script, style, world, note, retry }) => stepWords('canvas-storyboard', 'moments-user', {}, {
  script,
  style: String(style || '').trim() || await promptStep('canvas-storyboard', 'style-unset'),
  world,
  note: String(note || '').trim() ? `\n${await stepWords('canvas-storyboard', 'moments-note', {}, { note })}\n` : '',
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
    moments = await ask(await retryAsk('canvas-storyboard', problems));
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
export const normText = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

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

// ---- BLOCK ONE SCENE: the scene read, then covered -------------------------------------
// Two planner calls per scene, from the scene's own words (never the whole script), its place's
// landmarks when an earlier scene there already fixed them, the end frame of the scene before when
// it is in the same place, and the plates of who is in it. The scene is ONE take that may cut
// between its views. Code checks what each call promises — the reading: an objective, an outcome,
// landmarks, a start, 1–5 turns each with its staging, an end; the cover: a length a take can run,
// 1–3 views, 1–8 beats whose seconds add up to the scene's, each on a listed view with a size, a
// move and only the scene's people, eyes on one of the sheet's own targets or people by its exact
// name, every turn shown in order — with ONE corrective re-ask each, then an error naming the scene.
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
    if (names.length) b.who.filter((w) => !names.includes(w)).forEach((w) => out.push(`beat ${k + 1}: "${w}" is not one of the scene's people (${names.join(', ')})`));
    if (!sh.views.some((vw) => vw.name === b.view)) out.push(`beat ${k + 1}: its view "${b.view}" is not one of the scene's views`);
    if (!b.action) out.push(`beat ${k + 1}: no action`);
    if (!b.looksAt) out.push(`beat ${k + 1}: says nothing about what anyone looks at`);
    else if (!eyesOn.some((n) => sameName(n, b.looksAt))) out.push(`beat ${k + 1}: looksAt "${b.looksAt}" is not one of the sheet's targets or people (${eyesOn.join(', ') || 'none listed'})`);
  });
  return out;
};

// A scene is read first, then covered, the way a director works: the reading says what the scene is
// about, its turns in order, and the staging in the place (landmarks, the opening, where everyone is
// and moves, the end); the cover chooses the cameras for that staging and the shots in order, each
// showing one of the turns. Each call has its checks and ONE corrective re-ask.
const MAX_TURNS = 5;
const readingProblems = (r) => {
  const out = [];
  if (!r.objective) out.push('no objective: what the person the scene follows wants in it');
  if (!r.outcome) out.push('no outcome: how the scene ends for that want');
  if (!r.landmarks) out.push('no landmarks for the place');
  if (!r.start) out.push('no start frame described');
  if (!r.end) out.push('no end frame described');
  if (!r.turns.length || r.turns.length > MAX_TURNS) out.push(`needs 1–${MAX_TURNS} turns`);
  r.turns.forEach((x, k) => { if (!x.does || !x.staging) out.push(`turn ${k + 1}: needs what someone does and the staging`); });
  return out;
};
// Every turn is shown, in order, by the shots.
const coverProblems = (sh, turns) => {
  const out = [];
  sh.beats.forEach((b, k) => { if (!(Number.isInteger(b.turn) && b.turn >= 1 && b.turn <= turns)) out.push(`beat ${k + 1}: turn must be one of 1–${turns}`); });
  if (sh.beats.some((b, k) => k > 0 && b.turn < sh.beats[k - 1].turn)) out.push('the shots must go through the turns in order');
  const shown = new Set(sh.beats.map((b) => b.turn));
  const missed = Array.from({ length: turns }, (x, i) => i + 1).filter((n) => !shown.has(n));
  if (missed.length) out.push(`no shot shows turn ${missed.join(', ')}`);
  return out;
};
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
  const roster = labels.map((l, i) => `[Image ${i + 1}] ${l}`).join('\n') || await step('sheet-no-plates');
  const nameLine = async (x) => (x.aka?.length ? step('sheet-aka', {}, { name: x.name, aka: x.aka.join(', ') }) : x.name);
  const common = {
    title,
    place: scene.place || await step('sheet-place-unset'),
    people: people.length ? await step('sheet-people', {}, { people: (await Promise.all(people.map(nameLine))).join('; ') }) : '',
    words,
    note: String(note || '').trim() ? await step('sheet-note', {}, { note: String(note).trim() }) : '',
  };
  // A brief is its step's lines; a line with nothing to say is left out, the words in the lines untouched.
  const briefOf = async (name, brief) => {
    const slots = marksOf({ ...brief, retry: '' }, true);
    const frame = await promptStep('shot-list', name, slots);
    return (retry) => {
      const own = { ...brief, retry };
      return putIn(frame.split('\n').filter((line) => !Object.keys(own).some((k) => line.trim() === slots[k] && !String(own[k]).trim())).join('\n'), own);
    };
  };
  const call = async (system, prompt) => parseJson((await ctx.client.reason({ prompt, systemPrompt: system, images: refs, modelId: getModel('reasoner', config), reasoningEffort: effort || getRuntime(config).reasoningEffort })).content) || {};
  const retryLine = async (bad) => (bad.length ? step('retry', {}, { problems: bullets(bad) }) : '');

  // 1. THE READING: what the scene is about, its turns, and the staging in the place.
  const readSystem = await step('reading', { refCount: String(refs.length), maxTurns: String(MAX_TURNS) }, { roster });
  const readBrief = await briefOf('reading-user', {
    ...common,
    landmarks: landmarks ? await step('sheet-landmarks-fixed', {}, { landmarks }) : await step('sheet-landmarks-open'),
    before: before ? await step('sheet-before', {}, { before }) : '',
  });
  const read = async (retry) => {
    const raw = await call(readSystem, readBrief(retry));
    return {
      objective: str(raw.objective),
      obstacle: str(raw.obstacle),
      outcome: str(raw.outcome),
      landmarks: landmarks || str(raw.landmarks),
      start: str(raw.start),
      turns: (Array.isArray(raw.turns) ? raw.turns : []).map((x) => ({ does: str(x?.does), staging: str(x?.staging) })),
      end: str(raw.end),
    };
  };
  let reading = await read('');
  let bad = readingProblems(reading);
  if (bad.length) { reading = await read(await retryLine(bad)); bad = readingProblems(reading); }
  if (bad.length) throw new Error(`${title} failed the checks: ${bad.join(' · ')}`);

  // 2. THE COVER: the cameras for that staging, and the shots in order.
  // A person named in other letter case is that person, under the film's own spelling.
  const spelled = (w) => (people.find((x) => sameName(x.name, w)) || {}).name || w;
  const coverSystem = await step('sheet', { refCount: String(refs.length), minSeconds: String(sheetSeconds()[0]), maxSeconds: String(sheetSeconds()[1]) }, { roster });
  const turnLines = (await Promise.all(reading.turns.map((x, i) => step('sheet-turn', { n: String(i + 1) }, { does: x.does, staging: x.staging })))).join('\n');
  const coverBrief = await briefOf('sheet-user', {
    ...common,
    staging: await step('sheet-staging', {}, { objective: reading.objective, obstacle: reading.obstacle, outcome: reading.outcome, landmarks: reading.landmarks, start: reading.start, turns: turnLines, end: reading.end }),
    length: seconds ? await step('length', { seconds: String(seconds) }) : '',
  });
  const cover = async (retry) => {
    const raw = await call(coverSystem, coverBrief(retry));
    return {
      seconds: Math.round(Number(raw.seconds)),
      landmarks: reading.landmarks,
      views: (Array.isArray(raw.views) ? raw.views : []).map((vw) => ({ name: str(vw?.name), from: str(vw?.from) })),
      targets: (Array.isArray(raw.targets) ? raw.targets : []).map(str).filter(Boolean),
      start: reading.start,
      beats: (Array.isArray(raw.beats) ? raw.beats : []).map((b) => ({ turn: Number(b?.turn), view: str(b?.view), seconds: Number(b?.seconds), who: (Array.isArray(b?.who) ? b.who : []).map(str).filter(Boolean).map(spelled), action: str(b?.action), looksAt: typeof b?.looksAt === 'string' ? str(b.looksAt) : '' })),
      against: reading.obstacle,
      sound: str(raw.sound),
      end: reading.end,
    };
  };
  const problemsOf = (sh) => [...sheetProblems(sh, people), ...coverProblems(sh, reading.turns.length)];
  let out = await cover('');
  bad = problemsOf(out);
  if (bad.length || lengthOff(out.seconds, seconds)) {
    const length = lengthOff(out.seconds, seconds) ? await step('length-retry', { got: String(out.seconds), seconds: String(seconds) }) : '';
    out = await cover([await retryLine(bad), length].filter(Boolean).join('\n'));
    bad = problemsOf(out);
  }
  if (bad.length) throw new Error(`${title} failed the checks: ${bad.join(' · ')}`);
  return { place: scene.place, ...out, story: { objective: reading.objective, outcome: reading.outcome, turns: reading.turns }, motion: sceneMotion(out) };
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
    lines.push([where, b.action, step('motion-eyes', {}, { target: b.looksAt })].filter(Boolean).join(' '));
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
  const images = fitList(refs, imageRefCap(imageModel), 'reference images'); // attach in order → [Image 1..N]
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

// Each panel's name on a board: its camera's number, and a letter when one camera has more than one
// panel (1, 2A, 2B, 3). `holds[i]` is true when panel i is on the camera of the panel before it.
export const boardLabels = (holds) => {
  const cameras = [];
  holds.forEach((held, i) => { if (i > 0 && held) cameras[cameras.length - 1].push(i); else cameras.push([i]); });
  const out = [];
  cameras.forEach((c, k) => c.forEach((i, j) => { out[i] = c.length > 1 ? `${k + 1}${String.fromCharCode(65 + j)}` : String(k + 1); }));
  return out;
};

// A BOARD FRAME: one frame rendered from a shot's blockout, drawn again as a storyboard frame
// in the director's look (a marker thumbnail when none is named), keeping the frame's camera and staging.
// `references` are the plates; each of `shapes` is { color, figure, name, ref }: its colour, whether it is a
// person's figure or another shape, the number of its plate in `references` from 1, or 0 for none, and for a
// figure the `side` it shows. They are everyone in the frame. `place` is { title, ref } the same way. `action` is the text of
// the frame's beat: the people take its poses.
export const boardFrame = async ({ frame, shapes = [], place = {}, action = '', references = [], style = '', note = '', imageModel = defaultImageModelKey(), config } = {}, ctx) => {
  if (!frame) throw new Error('A board frame needs its rendered frame.');
  const step = async (name, vars, own) => (await stepWords('storyboard', name, vars, own)).trim();
  const image = (ref) => String(ref + 1);
  const shapeLines = await Promise.all(shapes.map(async (x) => {
    const shape = await step(x.figure ? 'frame-figure' : 'frame-thing', { color: x.color }, {});
    const line = await (x.ref ? step('frame-shape-plated', { n: image(x.ref) }, { shape, name: x.name }) : step('frame-shape-named', {}, { shape, name: x.name }));
    return x.figure && x.side ? `${line} ${await step(`frame-side-${x.side}`, {}, { name: x.name })}` : line;
  }));
  const figures = shapes.filter((x) => x.figure).map((x) => x.name);
  // what happens is told of the figures themselves, so nobody is drawn a second time by name
  let doing = String(action || '').trim();
  for (const x of shapes.filter((y) => y.figure)) {
    // eslint-disable-next-line no-await-in-loop
    const it = `the ${await step('frame-figure', { color: x.color }, {})}`;
    doing = doing.replace(new RegExp(`(?<![\\p{L}\\p{N}])${x.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'), it);
  }
  const crowd = figures.length ? await step('frame-people', { count: String(figures.length) }, { names: figures.join(', ') }) : await step('frame-nobody', {}, {});
  const title = String(place.title || '').trim();
  const placeLine = !title ? '' : place.ref ? await step('frame-place-plated', { n: image(place.ref) }, { title }) : await step('frame-place-named', {}, { title });
  const look = String(style || '').trim() ? `${await step('frame-style', {}, { style: String(style).trim() })}.` : await step('frame-pencil', {}, {});
  const instruction = (await step('frame-look', {}, {
    look,
    shapes: [...shapeLines, crowd].filter(Boolean).join(' '),
    place: placeLine,
    action: doing ? await step('frame-action', {}, { action: doing }) : '',
    note: String(note || '').trim() ? await step('frame-note', {}, { note: String(note).trim() }) : '',
  })).replace(/ {2,}/g, ' ');
  return plateEdit({ instruction, refs: fitList([frame, ...references], imageRefCap(imageModel), 'pictures for a board frame'), imageModel, config }, ctx);
};

// A BOARD FRAME FROM THE SHOT'S TEXT: one beat of a shot that has no blockout yet, drawn as a storyboard
// frame from the shot list's words: where its view's camera stands (`from`), who is seen, what they do
// and what their eyes are on. `people` are { name, ref } with ref the number of the person's plate in
// `references` from 1, or 0 for none; `place` is { title, ref } the same way.
export const boardBeat = async ({ from = '', people = [], place = {}, action = '', looksAt = '', references = [], style = '', note = '', imageModel = defaultImageModelKey(), config } = {}, ctx) => {
  const step = async (name, vars, own) => (await stepWords('storyboard', name, vars, own)).trim();
  const lines = await Promise.all(people.filter((x) => x.ref).map((x) => step('beat-person-plated', { n: String(x.ref) }, { name: x.name })));
  const title = String(place.title || '').trim();
  const placeLine = !title ? '' : place.ref ? await step('frame-place-plated', { n: String(place.ref) }, { title }) : await step('frame-place-named', {}, { title });
  const look = String(style || '').trim() ? `${await step('frame-style', {}, { style: String(style).trim() })}.` : await step('frame-pencil', {}, {});
  const said = (name, value) => (String(value || '').trim() ? step(name, {}, { [name.replace('beat-', '')]: String(value).trim() }) : '');
  const prompt = (await step('beat-look', {}, {
    look,
    camera: await said('beat-camera', from),
    people: lines.join(' '),
    place: placeLine,
    action: await said('beat-action', action),
    eyes: await said('beat-eyes', looksAt),
    note: String(note || '').trim() ? await step('frame-note', {}, { note: String(note).trim() }) : '',
  })).replace(/ {2,}/g, ' ');
  const { url, cacheUrl } = await ctx.client.generateImage({
    prompt,
    referenceImages: fitList(references, imageRefCap(imageModel), 'plates for a board frame'),
    size: keyframeImageSize(imageModel),
    model: getModel(imageModel, config),
  });
  if (!url) throw new Error('No board frame URL in response');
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
      style: String(style || '').trim() || await promptStep('canvas-storyboard', 'style-unset'),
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
