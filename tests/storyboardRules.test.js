/**
 * @jest-environment node
 */
// THE STORYBOARD'S RULES: every word a model reads comes from a step of a prompt file; what a
// planner promises is checked against names and lists, never against a guess at its wording;
// what the caller did not give is not sent.
const path = require('path');
const { spanDialogueLines, withDialogueGate, boardCoverage, shotBoard, storyboardMoments, storyboardShotBody, storyboardAuthor, castFromIdea, castDraftFromParsed, castPlanFromIdea, maskFrame } = require('../utils/film/core/storyboard');
const { composeKeyframePrompt, composeStoryboardSheetPrompt, shotTemplateCatalog, SHOT_TEMPLATES } = require('../utils/film/recipes');
const { applyDeployModels, MODEL_ENV_VARS, maxShotSeconds, defaultVideoModelKey } = require('../utils/film/suiteConfig');

applyDeployModels(Object.fromEntries(Object.keys(MODEL_ENV_VARS).map((k) => [k, `test-${k}`])));

beforeAll(() => {
  const skills = require('../utils/film/server/skillsDisk').readSkillsFromDisk(path.join(__dirname, '..'));
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ skills }) }));
});

const answers = (...list) => {
  const reason = jest.fn();
  list.forEach((a) => reason.mockResolvedValueOnce({ content: JSON.stringify(a) }));
  return { client: { reason } };
};

describe('the spoken lines of a text', () => {
  test('a cue is found by its format, whatever the name: digits, two letters, a word a transition also uses', () => {
    const span = 'UNIT 7\nHold the line.\n\nAL\nNo.\n\nLATER\nI said hold.\n\nCUT TO:\n\nTHE FACTS:\nNothing moves.\n\nINT. YARD - DAY\nUNIT 7 walks out.';
    expect(spanDialogueLines(span)).toEqual(['Hold the line.', 'No.', 'I said hold.']);
  });
  test('a parenthetical is direction; a capital line straight under a cue is speech; the next cue starts the next speaker', () => {
    expect(spanDialogueLines('ANNA (V.O.)\n(quietly)\nSTOP\nNot here.\nBEN\nWhy?')).toEqual(['STOP Not here.', 'Why?']);
  });
  test('the film\'s people make their names cues in any letters, and a capital line that is nobody stays speech', () => {
    const people = [{ name: 'Anna Lee', aka: ['Anna'] }, { name: '安娜', aka: [] }];
    expect(spanDialogueLines('Anna\nI know.\nNOT YET.\nWait.\n\n安娜\n你好。', people)).toEqual(['I know. NOT YET. Wait.', '你好。']);
    expect(spanDialogueLines('Anna\nI know.')).toEqual([]);
  });
  test('a dropped line gets one corrective ask in the step\'s words, then is reported', async () => {
    const run = jest.fn(async () => ({ action: 'She waits.' }));
    const out = await withDialogueGate('AL\nNo.', 'action', run);
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1][0]).toBe('\n\nRETRY — your previous draft DROPPED these dialogue lines. Every one must appear word-for-word, in curly braces, with its speaker named: "No."');
    expect(out.missingDialogue).toEqual(['No.']);
  });
});

describe('a frame\'s prompt', () => {
  test('nothing given, nothing added: no framing, angle, lens, depth of field or look', async () => {
    expect(await composeKeyframePrompt({ body: 'A man at a door.' })).toBe('A man at a door.\nhigh resolution. Characters never look at the camera; no on-image text, captions or watermarks.');
  });
  test('the camera and the look that were picked ride, in the step\'s words', async () => {
    expect(await composeKeyframePrompt({ body: 'A man at a door.', shotTemplate: 'close-up', style: 'ink  wash', expression: 'calm', ethnicity: 'Korean' }))
      .toBe('Cinematic close-up on the face, 85mm lens, ink  wash aesthetic.\nA man at a door. Facial expression: calm. The people are Korean.\nshallow DOF, high resolution. Characters never look at the camera; no on-image text, captions or watermarks.');
  });
  test('the sheet carries a title only when the film has one, and every panel whole', async () => {
    const long = `${'A very long panel. '.repeat(20)}The end.`;
    const untitled = await composeStoryboardSheetPrompt({ shots: [{ beat: 'Arrival', body: long }, { body: 'Second.' }] });
    expect(untitled).toMatch(/^A single cinematic STORYBOARD SHEET laid out as a clean 1×2 grid of 2 numbered panels/);
    expect(untitled).toContain(`Panel 1 — Arrival: ${long} Panel 2: Second. One cohesive colour grade`);
    expect(await composeStoryboardSheetPrompt({ shots: [{ body: 'x' }], title: 'Night Bus', style: 'ink wash' })).toMatch(/SHEET titled "Night Bus", laid out as a clean 1×1 grid of 1 numbered panels[\s\S]*Panel 1: x ink wash aesthetic, One cohesive/);
  });
  test('the camera library is a step, with a line for every setup the app offers', async () => {
    const lines = (await shotTemplateCatalog()).split('\n');
    expect(lines.map((l) => l.split(' — ')[0])).toEqual(SHOT_TEMPLATES.map((t) => t.id));
    SHOT_TEMPLATES.forEach((t, i) => expect(lines[i].startsWith(`${t.id} — ${t.name} (${t.category}): `)).toBe(true));
  });
});

describe('a frame\'s edit', () => {
  const { storyboardKeyframe, enhanceStill } = require('../utils/film/core/storyboard');
  const camera = { framing: 'close-up on the face', angle: '', cinematography: '85mm, shallow DOF' };
  test('the camera change, the drawn marks and the corrective ask are the steps\' words', async () => {
    const reason = jest.fn().mockResolvedValueOnce({ content: 'Change the coat.' }).mockResolvedValueOnce({ content: 'Change the coat to the one in [Image 2].' });
    const generateImage = jest.fn(async () => ({ url: 'u' }));
    const out = await storyboardKeyframe({ body: 'the coat from [Image 2]', refs: ['a', 'b'], frameEdit: true, composeEdit: true, frameEditAnnotated: true, camera }, { client: { reason, generateImage } });
    expect(out.editMissing).toEqual([]);
    expect(reason.mock.calls[0][0].systemPrompt).toMatch(/CAMERA CHANGE — part of this edit: re-shoot this same frame as close-up on the face, 85mm, shallow DOF — the same scene, subjects and moment\. State it as one change clause\.\n\nDRAWN MARKS: \[Image 1\] carries red hand-drawn marks\./);
    expect(reason.mock.calls[1][0].prompt).toMatch(/Write the edit prompt\.\n\nYour last prompt dropped \[Image 2\] — every image citation in the instruction must appear exactly as written\.$/);
    const kept = jest.fn(async () => ({ content: 'x' }));
    await storyboardKeyframe({ body: 'warmer', refs: ['a'], frameEdit: true, composeEdit: true }, { client: { reason: kept, generateImage } });
    expect(kept.mock.calls[0][0].systemPrompt).toMatch(/CAMERA: unchanged — keep the frame's framing, angle and lens exactly\./);
  });
  test('a fixed edit names its reframe; the finishing pass asks in the steps\' words', async () => {
    const generateImage = jest.fn(async () => ({ url: 'u' }));
    const out = await storyboardKeyframe({ body: 'warmer light', refs: ['a'], frameEdit: true, camera }, { client: { generateImage } });
    expect(out.prompt).toBe('EDIT [Image 1], change only: Reframe as close-up on the face, 85mm, shallow DOF: the same scene, subjects and moment. warmer light');
    const reason = jest.fn(async () => ({ content: JSON.stringify({ instruction: 'add haze' }) }));
    await enhanceStill({ imageUrl: 'a', context: 'She  waits.' }, { client: { reason, generateImage } });
    expect(reason.mock.calls[0][0].prompt).toBe('The attached image is the frame. Return the JSON.');
    expect(reason.mock.calls[0][0].systemPrompt).toMatch(/keep the style\.\n\nThe shot's text, for grounding only \(never re-stage it\):\nShe  waits\.\n\nReturn ONLY JSON/);
  });
});

describe('key moments', () => {
  const SCRIPT = 'INT. FLAT - NIGHT\nDaniel enters.';
  const good = { title: 'Enters', quote: 'Daniel enters.', seconds: 6, place: 'Flat' };
  test('a moment runs as long as the film\'s video model can shoot, and the step says so', async () => {
    const max = maxShotSeconds(defaultVideoModelKey());
    const ctx = answers({ moments: [{ ...good, seconds: max }] });
    expect((await storyboardMoments({ script: SCRIPT }, ctx))[0].seconds).toBe(max);
    const { systemPrompt, prompt } = ctx.client.reason.mock.calls[0][0];
    expect(systemPrompt).toContain(`• 4–${max} seconds of screen time;`);
    expect(systemPrompt).toContain(`seconds — an integer 4–${max}:`);
    expect(systemPrompt).not.toMatch(/SEEDANCE 2\.5 GENERATION|\{minSeconds\}|\{maxSeconds\}|\{templates\}/);
    expect(prompt).toBe(`SCRIPT:\n"""\n${SCRIPT}\n"""\nStyle / aesthetic: auto.\n\nPick the key moments and return the JSON.`);
    const over = answers({ moments: [{ ...good, seconds: max + 1 }] }, { moments: [{ ...good, seconds: max + 1 }] });
    await expect(storyboardMoments({ script: SCRIPT }, over)).rejects.toThrow(new RegExp(`seconds must be 4–${max}`));
    expect(over.client.reason).toHaveBeenCalledTimes(2);
  });
  test('a moment with no title is re-asked, never given an invented one', async () => {
    const ctx = answers({ moments: [{ ...good, title: '' }] }, { moments: [good] });
    expect((await storyboardMoments({ script: SCRIPT, labels: ['Daniel'], references: ['u'], places: ['Flat'], note: 'keep {script} short' }, ctx))[0].beat).toBe('Enters');
    expect(ctx.client.reason.mock.calls[1][0].prompt).toBe(`SCRIPT:\n"""\n${SCRIPT}\n"""\nStyle / aesthetic: auto.\nTHE ATTACHED PLATES:\n[Image 1] Daniel\nTHE FILM'S PLACES — a moment set in one of them uses its name EXACTLY:\n- Flat\n\nDIRECTOR'S NOTE — apply it to the selection:\nkeep {script} short\n\nRETRY — your previous answer broke these rules; fix every one:\n• moment 1: no title\n\nPick the key moments and return the JSON.`);
  });
  test('one moment is authored under the steps\' own words for what was not given', async () => {
    const ctx = answers({ body: 'b', motion: 'm' });
    await storyboardAuthor({ script: SCRIPT, span: 'Daniel enters.', beat: 'Enters', settingIndex: 2 }, ctx);
    expect(ctx.client.reason.mock.calls[0][0].prompt).toBe(`FULL SCRIPT (context only):\n"""\n${SCRIPT}\n"""\n\nYOUR MOMENT: "Enters" — camera: director's choice. LENGTH: as long as the situation needs. ITS ONE JOB: unstated — infer the single job from the span and serve it. Previous moment: (none — the first moment). Next moment: (none — the last moment).\n\n[Image 2] IS THE SETTING — the scene's location plate. The shot happens in THAT exact place: cite it for the environment ("the exact location in [Image 2]"), never as a person or a subject, and never describe a different place.\nYOUR SPAN (the source — carry its wording, all dialogue verbatim):\n"""\nDaniel enters.\n"""\n\nReturn the JSON for THIS shot only.`);
  });
  test('a frame\'s description is rewritten under its own system step', async () => {
    const ctx = answers({ body: 'The man in [Image 1] at the door.' });
    expect((await storyboardShotBody({ figures: [1], references: ['u'] }, ctx)).body).toBe('The man in [Image 1] at the door.');
    const { systemPrompt, prompt } = ctx.client.reason.mock.calls[0][0];
    expect(systemPrompt).toMatch(/^You are a cinematographer writing ONE storyboard keyframe's description\. 1 reference images are attached as \[Image 1\] … \[Image 1\]/);
    expect(prompt).toMatch(/"""\n\(none given\)\n"""\nShot: "this shot"\. Style \/ aesthetic: auto\.\nThis shot features reference images \[1\]/);
  });
});

describe("a shot's board", () => {
  const WORDS = 'Dan opens the door. The sea is gone.\nHe steps out.';
  const panel = (quote, figures = []) => ({ quote, action: `doing ${quote}`, figures, body: `the frame of ${quote}` });
  // the second panel holds the first one's frame: the door, further open
  const WHOLE = { carries: '', jump: false, panels: [panel('Dan opens the door.'), { ...panel('The sea is gone.'), holds: true }, panel('He steps out.')] };

  test('the words no panel quotes are found, whatever the layout of the quotes', () => {
    expect(boardCoverage(WORDS, ['DAN opens the door', 'the sea is gone.', 'He steps   out'])).toEqual({ left: [], stray: [] });
    expect(boardCoverage(WORDS, ['Dan opens the door.', 'He steps out.'])).toEqual({ left: ['the sea is gone'], stray: [] });
    expect(boardCoverage(WORDS, ['Dan opens the door.'])).toEqual({ left: ['the sea is gone he steps out'], stray: [] });
  });
  test('a quote out of the script\'s order, or quoted twice, is named by its panel', () => {
    expect(boardCoverage(WORDS, ['The sea is gone.', 'Dan opens the door.', 'He steps out.'])).toEqual({ left: ['dan opens the door'], stray: [2] });
    expect(boardCoverage(WORDS, ['Dan opens the door.', 'Dan opens the door.', 'The sea is gone. He steps out.'])).toEqual({ left: [], stray: [2] });
  });
  test('a board that shows every word in order is taken as it came, in one ask', async () => {
    const ctx = answers(WHOLE);
    const out = await shotBoard({ words: WORDS, heading: 'INT. FLAT - NIGHT' }, ctx);
    expect(out.panels.map((m) => m.quote)).toEqual(WHOLE.panels.map((m) => m.quote));
    expect(out.panels.map((m) => m.holds)).toEqual([false, true, false]);
    expect(ctx.client.reason.mock.calls[0][0].systemPrompt).toContain('at most 12');
    expect(out).toMatchObject({ follows: [], jump: false });
    expect(ctx.client.reason).toHaveBeenCalledTimes(1);
    expect(ctx.client.reason.mock.calls[0][0].prompt).toContain(WORDS);
  });
  test('words left out are asked for once more by name, then the board is an error', async () => {
    const short = { ...WHOLE, panels: WHOLE.panels.slice(0, 2) };
    const fixed = answers(short, WHOLE);
    await expect(shotBoard({ words: WORDS }, fixed)).resolves.toMatchObject({ panels: [{}, {}, {}] });
    expect(fixed.client.reason.mock.calls[1][0].prompt).toContain('"he steps out"');
    const never = answers(short, short);
    await expect(shotBoard({ words: WORDS }, never)).rejects.toThrow(/The board failed the checks: no panel shows these words of the shot: "he steps out"/);
    expect(never.client.reason).toHaveBeenCalledTimes(2);
  });
  test('one panel is no board, a quote that is not the script\'s is no quote, a plate not attached is no plate', async () => {
    await expect(shotBoard({ words: WORDS }, answers({ ...WHOLE, panels: [panel(WORDS)] }, { ...WHOLE, panels: [panel(WORDS)] }))).rejects.toThrow(/1 panels came back/);
    const reworded = { ...WHOLE, panels: [panel('Dan pushes the door open.'), ...WHOLE.panels.slice(1)] };
    await expect(shotBoard({ words: WORDS }, answers(reworded, reworded))).rejects.toThrow(/panel 1: its quote is not word-for-word/);
    const unattached = { ...WHOLE, panels: [panel('Dan opens the door.', [2]), ...WHOLE.panels.slice(1)] };
    await expect(shotBoard({ words: WORDS, references: ['dan.png'], labels: ['Dan'] }, answers(unattached, unattached))).rejects.toThrow(/panel 1: figures 2 are not attached \(1 references\)/);
  });
  test('an action is followed through frames that hold: a board of cuts alone is asked for once more, then an error', async () => {
    const cuts = { ...WHOLE, panels: WHOLE.panels.map((m) => ({ ...m, holds: false })) };
    const fixed = answers(cuts, WHOLE);
    await expect(shotBoard({ words: WORDS }, fixed)).resolves.toMatchObject({ panels: [{ holds: false }, { holds: true }, { holds: false }] });
    expect(fixed.client.reason.mock.calls[1][0].prompt).toMatch(/no panel holds the frame of the one before it/);
    await expect(shotBoard({ words: WORDS }, answers(cuts, cuts))).rejects.toThrow(/no panel holds the frame of the one before it/);
    // the first panel has no panel before it to hold
    const first = { ...WHOLE, panels: [{ ...WHOLE.panels[0], holds: true }, ...WHOLE.panels.slice(1).map((m) => ({ ...m, holds: false }))] };
    await expect(shotBoard({ words: WORDS }, answers(first, first))).rejects.toThrow(/no panel holds the frame/);
  });
  test('a panel that goes on with words already quoted quotes nothing, and the rest still cover the shot in order', async () => {
    const on = { ...WHOLE, panels: [WHOLE.panels[0], { ...panel(''), action: 'the door swings wide', body: 'the door, wide open', holds: true }, { ...panel('The sea is gone.'), holds: false }, WHOLE.panels[2]] };
    await expect(shotBoard({ words: WORDS }, answers(on))).resolves.toMatchObject({ panels: [{ quote: 'Dan opens the door.' }, { quote: '', holds: true }, { quote: 'The sea is gone.' }, { quote: 'He steps out.' }] });
    const twice = { ...on, panels: [on.panels[0], on.panels[1], on.panels[2], { ...panel('The sea is gone.') }] };
    await expect(shotBoard({ words: WORDS }, answers(twice, twice))).rejects.toThrow(/panels 4 quote words out of the script's order, or words another panel already quotes/);
  });
  test('a board is at most the panels one sheet holds', async () => {
    const many = { ...WHOLE, panels: [...WHOLE.panels, ...Array.from({ length: 10 }, () => ({ ...panel(''), holds: true }))] };
    await expect(shotBoard({ words: WORDS }, answers(many, many))).rejects.toThrow(/13 panels came back: a shot's board has at most 12/);
  });
  test('a panel that says nothing is being done is asked for once more, then the board is an error', async () => {
    const posed = { ...WHOLE, panels: [{ ...panel('Dan opens the door.'), action: ' ' }, ...WHOLE.panels.slice(1)] };
    const fixed = answers(posed, WHOLE);
    await expect(shotBoard({ words: WORDS }, fixed)).resolves.toMatchObject({ panels: [{ action: 'doing Dan opens the door.' }, {}, {}] });
    expect(fixed.client.reason.mock.calls[1][0].prompt).toContain('panel 1: no action');
    await expect(shotBoard({ words: WORDS }, answers(posed, posed))).rejects.toThrow(/panel 1: no action/);
  });
  test('a panel\'s action is its caption: short, and in plain words', async () => {
    const long = { ...WHOLE, panels: [{ ...panel('Dan opens the door.'), action: Array(13).fill('word').join(' ') }, ...WHOLE.panels.slice(1)] };
    await expect(shotBoard({ words: WORDS }, answers(long, long))).rejects.toThrow(/panel 1: its action is 13 words; a caption is at most 12/);
    const cited = { ...WHOLE, panels: [{ ...panel('Dan opens the door.', [1]), action: 'The man in [Image 1] opens the door' }, ...WHOLE.panels.slice(1)] };
    await expect(shotBoard({ words: WORDS, references: ['dan.png'], labels: ['Dan'] }, answers(cited, cited))).rejects.toThrow(/panel 1: its action cites a reference; a caption is plain words/);
    const ctx = answers(WHOLE);
    await shotBoard({ words: WORDS }, ctx);
    expect(ctx.client.reason.mock.calls[0][0].systemPrompt).toContain('At most 12 words');
  });
  test('the first frame shows someone the shot before ended on, or the board says the script jumps', async () => {
    const given = { words: WORDS, references: ['dan.png', 'flat.png'], labels: ['Dan', 'Flat'], before: { panel: 'Dan at the door', figures: [1] } };
    const picksUp = { ...WHOLE, carries: 'Dan, hand on the door', jump: true, panels: [panel('Dan opens the door.', [1, 2]), ...WHOLE.panels.slice(1)] };
    await expect(shotBoard(given, answers(picksUp))).resolves.toMatchObject({ follows: [1], jump: false, carries: 'Dan, hand on the door' });
    const without = { ...WHOLE, carries: 'Dan', panels: [panel('Dan opens the door.', [2]), ...WHOLE.panels.slice(1)] };
    await expect(shotBoard(given, answers(without, without))).rejects.toThrow(/the first frame shows none of what the shot before ended on \(\[Image 1\]\)/);
    // whoever enters the frame the first panel opens on is in the shot's first frame
    const enters = { ...WHOLE, carries: 'Dan', panels: [panel('Dan opens the door.', [2]), { ...panel('The sea is gone.', [1]), holds: true }, WHOLE.panels[2]] };
    await expect(shotBoard(given, answers(enters))).resolves.toMatchObject({ follows: [1] });
    await expect(shotBoard(given, answers({ ...without, jump: true }))).resolves.toMatchObject({ follows: [], jump: true, carries: '' });
  });
  test('the film\'s first shot follows nothing, so it cannot jump', async () => {
    await expect(shotBoard({ words: WORDS }, answers({ ...WHOLE, jump: true }))).resolves.toMatchObject({ jump: false });
  });
});

describe('cast', () => {
  const man = { type: 'character', name: 'Daniel', facePrompt: 'a man', bodyPrompt: 'full body' };
  test('an asset with no type, a type outside the cast\'s own, or no name is re-asked once, then an error; nothing is drawn', async () => {
    const bad = { assets: [{ type: 'vehicle', name: 'Van', prompt: 'a van' }, { type: 'prop', prompt: 'a cup' }, { name: 'Yard', prompt: 'a yard' }] };
    const ctx = { client: { ...answers(bad, bad).client, generateImage: jest.fn() } };
    await expect(castFromIdea({ idea: 'x' }, ctx)).rejects.toThrow(/The cast plan failed the checks: asset 1 \("Van"\): its type "vehicle" is not one of character, creature, location, prop · asset 2: no name · asset 3 \("Yard"\): its type is not one of/);
    expect(ctx.client.reason).toHaveBeenCalledTimes(2);
    expect(ctx.client.reason.mock.calls[1][0].prompt).toMatch(/RETRY — your previous answer broke these rules; fix every one:\n• asset 1 \("Van"\): its type "vehicle"/);
    expect(ctx.client.generateImage).not.toHaveBeenCalled();
    await expect(castDraftFromParsed({ arr: bad.assets }, ctx)).rejects.toThrow(/The cast plan cannot be drawn: asset 1/);
  });
  test('a face plate closes with the identity anchor and takes its look from the film\'s style; a plate from reference art opens with its source', async () => {
    const generateImage = jest.fn(async () => ({ url: 'u' }));
    await castDraftFromParsed({ arr: [{ ...man, fromImage: 1 }], style: 'cut-paper animation', references: ['ref'] }, { client: { generateImage } });
    expect(generateImage.mock.calls[0][0].prompt).toBe("[Image 1] depicts Daniel (it may show several subjects or panels — find this one) — preserve that exact design, identity and distinguishing features faithfully, translated into the film's style. a man. cut-paper animation. Subject facing camera directly, frontal, eyes to lens. Plain neutral seamless background, evenly lit — no scene, no environment, no location, no props.");
  });
  test('the plan is asked for in the steps\' words', async () => {
    const ctx = answers({ style: 's', assets: [man] });
    await castPlanFromIdea({ idea: 'A night bus.', existing: [{ name: 'Daniel', kind: 'character', plated: false }, { name: 'Depot', kind: 'location', plated: true }], references: ['a', 'b'], note: 'no rain' }, ctx);
    const { prompt } = ctx.client.reason.mock.calls[0][0];
    expect(prompt).toMatch(/^Film idea: A night bus\.\nCharacter ethnicity \(apply to every HUMAN character's facePrompt\/bodyPrompt unless the idea itself dictates otherwise\): unspecified — pick what fits the story\nThe 2 attached images are this film's reference art[^\n]*\nAlready in the film, still without a plate — plan ONE asset for EACH, with this EXACT name and type:\n- "Daniel" \(character\)\nAlready cast and plated — do NOT plan these again: "Depot"\.\nThe director's note — it overrides anything above: no rain\n\nDerive the shared visual style FROM the idea/);
  });
  test('a mask with nobody named covers everyone, in the step\'s words', async () => {
    const generateImage = jest.fn(async () => ({ url: 'u' }));
    await maskFrame({ url: 'src' }, { client: { generateImage } });
    expect(generateImage.mock.calls[0][0].prompt).toMatch(/replace EVERY person in the frame with FLAT solid-color silhouettes/);
  });
});
