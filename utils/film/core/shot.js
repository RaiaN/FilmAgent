// SHOT-CARD PROMPT VERBS. Everything a card does to its own prompt text lives here:
// COMPOSE writes the final prompt, DIRECT reshapes it to a note, EDIT writes the
// editing prompt for a card that has a master. All three send the model's bound SKILL
// verbatim and return text that ships to the endpoint unchanged — nothing wraps it
// afterwards, which is why each one carries its own gate.
import { getModel, getRuntime, defaultVideoModelKey, videoTraits } from '../suiteConfig';
import { parseJson } from './director';
import { fitText } from './limits';
import { requireSkillLine, promptStep } from '../skills';
import { normText, spanDialogueLines, stepWords, withDialogueGate } from './storyboard';

// The card's LOCKED camera preset as a hard contract for the prompt verbs: prose
// film-grammar alone is weak, so the camera must live IN the action text — staged,
// not tagged. No preset → the verb commits to one camera of its own choosing.
// The shot's ONE JOB (carved upstream) as an intent contract: every sentence the
// verb writes serves it. Absent → an empty line; the verb owes the shot a job of its own.
// Every line below is a step of the shot-prompt file; the code picks the step and hands it the card's facts.
const S = (step, vars) => promptStep('shot-prompt', step, vars);
const jobLineOf = async (job) => (String(job || '').trim() ? S('job-line', { job: String(job).trim() }) : '');

// The card's LOOK and SOUND. Nothing appends these, so the prompt must carry
// them or they do not reach the model. Empty fields say nothing — never a default look.
const lookLineOf = async ({ style = '', audio = '' } = {}) => {
  const look = String(style || '').trim();
  const snd = String(audio || '').trim();
  if (!look && !snd) return S('no-look-line');
  return [look ? await S('look-line', { look }) : '', snd ? await S('sound-line', { sound: snd }) : ''].filter(Boolean).join('\n');
};

// A camera picked on the card is locked; with none picked, the text's own camera stands, and where
// it names none the verb commits to one — in the text, the only place a camera lives.
const cameraLineOf = (camera) => (camera
  ? S('camera-locked', { camera: [camera.framing, camera.angle, camera.move].filter(Boolean).join(' · ') })
  : S('camera-keep'));

// KEYFRAMES ARE A MODEL CAPABILITY, not a card feature. Seedance 2.0 has no first/last
// frame control at all, so its pinned stills are plain references and the prompt must
// NOT claim the shot opens or lands on them — a promise the endpoint cannot keep.
const imagesOf = (numbers) => numbers.map((n) => `image ${n}`).join(', ');
const kfLineOf = async (kfIndices, modelKey) => {
  if (!kfIndices.length) return S('keyframes-none');
  const count = kfIndices.length === 1 ? 'one' : 'many';
  if (!videoTraits(modelKey).keyframes) return S(`keyframes-plain-${count}`, { images: imagesOf(kfIndices) });
  return S(`keyframes-spine-${count}`, { images: imagesOf(kfIndices), first: kfIndices[0], last: kfIndices[kfIndices.length - 1] });
};

// DIRECT — apply ONE director's note to the card's prompt: the note shapes how the
// shot FEELS and READS (tone, pacing, emphasis, atmosphere, wording); events, order,
// [Image N] tags, dialogue, references and keyframes all stay. The note wins over the
// old text where they disagree.
export const directShotAction = async ({ text = '', note = '', references = [], roster = [], kfIndices = [], modelKey = defaultVideoModelKey(), camera = null, job = '', people = [], config } = {}, ctx) => {
  const material = String(text || '').trim();
  const theNote = String(note || '').trim();
  if (!material) throw new Error('Direct needs the shot prompt — write it or Compose first.');
  if (!theNote) throw new Error('Write the note — what should this shot feel or read like?');
  const T = '@@TEXT@@';
  const N = '@@NOTE@@';
  const run = async (retry) => {
    const { content } = await ctx.client.reason({
      prompt: (await promptStep('shot-prompt', 'direct-user', { refRoster: roster.join('\n') || await S('no-images'), text: T, note: N }))
        .split(T).join(fitText(material, 6000, "The take's prompt")).split(N).join(fitText(theNote, 1500, 'The note')) + retry,
      systemPrompt: await promptStep('shot-prompt', 'direct', { refCount: String(references.length), kfLine: await kfLineOf(kfIndices, modelKey), jobLine: await jobLineOf(job), cameraLine: await cameraLineOf(camera), skill: await requireSkillLine(modelKey) }),
      images: references,
      modelId: getModel('reasoner', config),
      reasoningEffort: getRuntime(config).reasoningEffort,
    });
    const raw = parseJson(content) || {};
    return { action: String(raw.action || '').trim(), audio: String(raw.audio || '').trim() };
  };
  const out = await withDialogueGate(material, 'action', run, people);
  if (!out.action) throw new Error('Direct came back empty.');
  return out;
};

// WHERE EYES GO. A person with nothing to look at looks into the lens — the take turns them toward
// the camera. The compose step gives every pair of eyes a target in the scene, and reports in
// "toCamera" each sentence of its own prompt that sends someone toward the lens unasked; the gate
// below acts on that report. Whether a sentence does so is a reading of its meaning, so the planner
// makes it: no word list here.

// derive = false: the shot's text is the authority on what happens (a scene sheet) — the
// start frame only fixes the opening, nothing is re-read from it.
// authority: what the text is, when it is not the director's own words (e.g. computed scene facts
// to be translated, not carried); it replaces the line that says the text's wording is kept.
// people: the film's people ({ name, aka }), for telling a character cue in the text.
// dialogue = false: the text holds no spoken lines (computed facts), so none are looked for.
export const composeShotAction = async ({ text = '', references = [], roster = [], kfIndices = [], modelKey = defaultVideoModelKey(), job = '', style = '', audio = '', authority = '', derive: deriveEvents = true, people = [], dialogue = true, keep = () => [], config } = {}, ctx) => {
  const material = String(text || '').trim();
  if (!material && !references.length) throw new Error('Compose needs a prompt, keyframes or references to work from.');
  // ---- STEP 1 · DERIVE (keyframes only — deliberately blind to text and refs, so the
  // events come from the approved pictures with no old prompt to anchor on) ----
  let derived = '';
  if (kfIndices.length && deriveEvents) {
    const kfUrls = kfIndices.map((k) => references[k - 1]).filter(Boolean);
    const { content } = await ctx.client.reason({
      prompt: await promptStep('shot-prompt', 'derive-user', { kfCount: String(kfUrls.length) }),
      systemPrompt: await promptStep('shot-prompt', 'derive', { kfCount: String(kfUrls.length) }),
      images: kfUrls,
      modelId: getModel('reasoner', config),
      reasoningEffort: getRuntime(config).reasoningEffort,
    });
    derived = String((parseJson(content) || {}).events || '').trim();
    if (!derived) throw new Error('Deriving from the keyframes came back empty.');
  }
  // ---- STEP 2 · WRITE (all chips + roster + derived events + optional text) ----
  const kfLine = await kfLineOf(kfIndices, modelKey);
  const D = '@@DERIVED@@';
  const authorityLine = authority || (derived ? (await S('authority-derived', { derived: D })).split(D).join(derived) : await S('authority-text'));
  const SLOT = '@@PROMPT@@';
  const run = async (retry) => {
    const { content } = await ctx.client.reason({
      prompt: (await promptStep('shot-prompt', 'compose-user', { refRoster: roster.join('\n') || await S('no-images'), text: SLOT })).split(SLOT).join(fitText(material, 6000, "The shot's text") || await S('no-text')) + retry,
      systemPrompt: await promptStep('shot-prompt', 'compose', { refCount: String(references.length), kfLine, authorityLine, jobLine: await jobLineOf(job), cameraLine: await cameraLineOf(null), lookLine: await lookLineOf({ style, audio }), skill: await requireSkillLine(modelKey) }),
      images: references,
      modelId: getModel('reasoner', config),
      reasoningEffort: getRuntime(config).reasoningEffort,
    });
    const raw = parseJson(content) || {};
    return {
      reply: String(content || ''),
      action: String(raw.action || '').trim(),
      audio: String(raw.audio || '').trim(),
      dropped: (Array.isArray(raw.dropped) ? raw.dropped : []).map((c) => String(c || '').trim()).filter(Boolean),
      toCamera: (Array.isArray(raw.toCamera) ? raw.toCamera : []).map((c) => String(c || '').trim()).filter(Boolean),
    };
  };
  // THE CHECKS, after one call: an answer with a prompt in it; every spoken line of the text, word for
  // word; citations only inside 1..refCount (nothing renumbers the prompt after this, so one outside
  // would attach the wrong picture); nobody sent toward the lens unasked; and what the caller's `keep`
  // names. What fails goes back in ONE small call that edits that prompt, with the list of problems
  // and without the spec or the pictures; still failing is an error. A template that asks is not a guarantee.
  const cited = (t) => [...String(t || '').matchAll(/(?:@\s*Image\s*|\[\s*Image\s+)(\d+)/gi)].map((m) => Number(m[1]));
  const strays = (t) => [...new Set(cited(t).filter((n) => n < 1 || n > references.length))];
  const wanted = dialogue ? spanDialogueLines(material, people) : [];
  const problemsOf = async (o) => {
    const missing = wanted.filter((l) => !normText(o.action).includes(normText(l)));
    const bad = strays(o.action);
    const lost = keep(o);
    return [
      ...(missing.length ? [await stepWords('shot-prompt', 'fix-dialogue', {}, { lines: missing.map((l) => `"${l}"`).join(' · ') })] : []),
      ...(bad.length ? [await S('fix-stray', { images: imagesOf(bad), refCount: String(references.length) })] : []),
      ...(o.toCamera.length ? [await stepWords('shot-prompt', 'fix-to-camera', {}, { sentences: `"${o.toCamera.join('", "')}"` })] : []),
      ...(lost.length ? [await stepWords('shot-prompt', 'fix-keep', {}, { lost: lost.join(', ') })] : []),
    ];
  };
  let out = await run('');
  if (!out.action) out = await run(`\n${await S('retry-no-answer')}`);
  if (!out.action) throw new Error(`Compose came back empty twice. The planner answered: ${out.reply.slice(0, 600) || '(nothing)'}`);
  let problems = await problemsOf(out);
  if (problems.length) {
    console.info(`[compose] one fix for: ${problems.map((p) => p.split(/[:.]/)[0]).join(' | ')}`);
    const P = '@@PROMPT@@';
    const { content } = await ctx.client.reason({
      prompt: (await S('fix-user', { prompt: P, audio: out.audio || await S('no-audio'), refCount: String(references.length), problems: problems.map((p) => `- ${p}`).join('\n') })).split(P).join(out.action),
      systemPrompt: await S('fix'),
      modelId: getModel('reasoner', config),
      reasoningEffort: getRuntime(config).reasoningEffort,
    });
    const raw = parseJson(content) || {};
    const fixed = String(raw.action || '').trim();
    if (!fixed) throw new Error(`Fixing the written prompt came back empty. The planner answered: ${String(content || '').slice(0, 600) || '(nothing)'}`);
    out = { ...out, action: fixed, audio: String(raw.audio ?? out.audio).trim(), toCamera: (Array.isArray(raw.toCamera) ? raw.toCamera : []).map((c) => String(c || '').trim()).filter(Boolean) };
    problems = await problemsOf(out);
    if (problems.length) throw new Error(`The written prompt still fails after one fix — nothing was shot: ${problems.join(' ')}`);
  }
  const { toCamera, ...kept } = out;
  return { ...kept, derived };
};

// EDIT — the FINAL prompt for an editing task. One master governs everything the note
// does not name, so the whole contract is: say what changes, say what stays, and CLOSE
// THE SCOPE. The closure sentence is the spec's, verbatim (the edit-prompt file's scope-closure
// step), and it is not optional: the model is asked for it and the code guarantees it, because an
// edit without a closure lets downstream enhancement reactivate anything it feels like.
const E = (step, vars) => promptStep('edit-prompt', step, vars);
export const scopeClosure = () => E('scope-closure');

// ANALYZE THE MASTER. The source video in, a plain-language description of the shot out —
// the text a person reads and corrects on the card before the edit is written, and the
// facts Compose grounds that edit in. It describes the footage alone.
export const analyzeEditMaster = async ({ videoUrl = '', seconds = 0, config } = {}, ctx) => {
  if (!videoUrl) throw new Error('Analyze needs the master video.');
  const { content } = await ctx.client.reason({
    prompt: await promptStep('edit-prompt', 'analyze-user', {
      length: Number(seconds) > 0 ? await E('clip-length', { seconds: Number(seconds).toFixed(1) }) : await E('clip-length-unknown'),
    }),
    systemPrompt: await promptStep('edit-prompt', 'analyze', {}),
    video: videoUrl,
    modelId: getModel('reasoner', config),
    reasoningEffort: getRuntime(config).reasoningEffort,
  });
  const raw = parseJson(content) || {};
  const text = String(raw.description || '').trim();
  if (!text) throw new Error('The analysis came back without a description.');
  // The things an edit can name, each under the phrase the description uses for it. One
  // chip per distinct name; an entry with no name cannot be inserted, so it is dropped.
  const seen = new Set();
  const subjects = (Array.isArray(raw.subjects) ? raw.subjects : [])
    .map((x) => ({
      name: String(x?.name || '').replace(/\s+/g, ' ').trim(),
      visible: String(x?.visible || '').replace(/\s+/g, ' ').trim(),
    }))
    .filter((x) => x.name && !seen.has(x.name.toLowerCase()) && seen.add(x.name.toLowerCase()));
  return { text, subjects };
};

export const editShotAction = async ({ text = '', master = null, analysis = '', references = [], roster = [], modelKey = defaultVideoModelKey(), config } = {}, ctx) => {
  const material = String(text || '').trim();
  if (!master?.url) throw new Error('An edit needs its master — pick the video this card edits.');
  if (!material) throw new Error('Say what changes — an edit with no note has nothing to do.');
  const secs = Number(master.duration) || 0;
  if (secs && secs < 4) throw new Error(`The master is ${secs.toFixed(1)}s — an editing task needs a 4–30s source.`);
  const masterLine = await E('master-line', { master: [master.label || await E('master-unlabelled'), secs ? `${secs.toFixed(1)}s` : '', master.ratio || ''].filter(Boolean).join(', ') });
  const SLOT = '@@EDIT@@';
  const ASLOT = '@@ANALYSIS@@';
  const { content } = await ctx.client.reason({
    prompt: (await promptStep('edit-prompt', 'edit-user', { analysis: ASLOT, refRoster: roster.join('\n') || await E('no-target-images'), text: SLOT }))
      .split(SLOT).join(fitText(material, 6000, 'The change'))
      .split(ASLOT).join(fitText(String(analysis || '').trim(), 6000, 'The clip analysis') || await E('no-analysis')),
    systemPrompt: await promptStep('edit-prompt', 'edit', { refCount: String(references.length), masterLine, skill: await requireSkillLine(modelKey, 'edit') }),
    images: references,
    modelId: getModel('reasoner', config),
    reasoningEffort: getRuntime(config).reasoningEffort,
  });
  const raw = parseJson(content) || {};
  let action = String(raw.action || '').trim();
  if (!action) throw new Error('The edit came back empty.');
  // THE CLOSURE GATE. Asked for above; guaranteed here. "retain only" phrasing counts
  // as its own closure, so only a prompt with neither gets one appended.
  const closed = /except for the objects explicitly (modified|retained)/i.test(action);
  if (!closed) action = `${action}\n\n${await scopeClosure()}`;
  // Same numbering rule as Compose: nothing renumbers this afterwards.
  const strays = [...new Set([...action.matchAll(/(?:@\s*Image\s*|\[\s*Image\s+|\bimage\s+)(\d+)/gi)]
    .map((m) => Number(m[1])).filter((n) => n < 1 || n > references.length))];
  if (strays.length) throw new Error(`The edit cited image ${strays.join(', image ')}, but only ${references.length} ${references.length === 1 ? 'is' : 'are'} attached — nothing was shot. Ask again.`);
  return { action, audio: String(raw.audio || '').trim(), closureAdded: !closed };
};
