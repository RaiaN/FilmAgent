// THE EDITOR: the planner calls behind the teaser reel. The first cut writes the whole reel, read
// beat by beat while it is written; a turn answers only operations, and a picture it changes in a
// line is described by a call of its own. Other directions of a reel are planned in one call, and each
// then writes its own beats. All get the same teaser skills, and one corrective ask. The words are skills/tools/teaser-reel/SKILL.md.
import { promptStep, requireSkillLine } from '../skills';
import { defaultImageModelKey, editImageArea, getModel, getRuntime, quickEffort, quickVideoModelKey, sizeForAspect, videoTraits } from '../suiteConfig';
import { fitText } from '../core/limits';
import { parseJson } from '../core/director';
import { animate } from '../core/operations';
import { keyBeats, LOOKS, MORE, stripsOf } from './directions';
import { finished, readCut, readLookLines, readPlaces, readPlan, readRows } from './lines';
import { applyOperations, bannedIn, clean, COLOURS, FACTS, fitLength, flatAt, HEX, mediumOf, MOODS, operationProblems, outsideSelection, pad, PLACES, readReel, reelProblems, pictureWords, SCORE_CHARS, SCRIPT_LIMIT, ROW, tidy, totalMs, TOTAL_MS } from './model';

const FILE = 'teaser-reel';
const TALK_KEPT = 8;

// A step with the director's words, the script or an answer in it: they go in once, after the step
// is read, so nothing in them is ever taken for a placeholder.
const say = async (step, words = {}) => {
  const text = await promptStep(FILE, step, { ...FACTS, ...Object.fromEntries(Object.keys(words).map((k) => [k, `@@${k}@@`])) });
  return text.replace(/@@(\w+)@@/g, (whole, k) => (k in words ? String(words[k]) : whole));
};
export const bannedWords = async () => (await say('banned')).split(',').map((w) => w.trim()).filter(Boolean);
// TEASER_SKILLS: the one copy both stages carry.
export const teaserSkills = async () => say('teaser-skills', { banned: (await bannedWords()).map((w) => `\`${w}\``).join(', ') });

// How a still is described: the same words wherever one is, with the image model's own skill in them.
const stills = async () => say('stills', { spec: await requireSkillLine(defaultImageModelKey()) });

const bullets = (lines) => lines.map((x) => `- ${x}`).join('\n');

// One ask and at most one corrective ask. `check(raw)` → { broken, off, value }. An answer that still
// breaks a taste rule stands and says so; one that cannot be shown is an error.
// `onText(all of it so far)` reads the answer while it is written. `parse` turns its text into `raw`.
const ask = async ({ system, prompt, check, client, parse = parseJson, effort = getRuntime().reasoningEffort, onText = null, signal }) => {
  const call = async (text) => {
    const job = { prompt: text, systemPrompt: system, modelId: getModel('reasoner'), reasoningEffort: effort };
    const { content } = onText ? await client.reasonLive({ ...job, signal }, onText) : await client.reason(job);
    const raw = parse(content);
    return { content, ...(raw ? check(raw) : { broken: ['the answer cannot be read'], off: [], value: null }) };
  };
  const one = await call(prompt);
  if (!one.broken.length && !one.off.length) return one;
  const two = await call(`${prompt}\n\n${await say('retry', { answer: one.content, problems: bullets([...one.broken, ...one.off]) })}`);
  if (!two.broken.length) return !one.broken.length && one.off.length < two.off.length ? one : two;
  if (!one.broken.length) return one;
  throw new Error(`The answer failed the checks twice: ${two.broken.join(' · ')}`);
};

// STAGE 1. → { value: { reel, seq }, off }. `onReel(reel)` gets the reel each time more of it is whole,
// under the ids it keeps. Rules it breaks come back in `off`: the reel plays meanwhile, and a turn
// puts them right (`mendNote`).
const SECOND_ASK = 1000; // a second answer's ids never meet the first's
export const cutReel = async ({ script, note = '', medium = '', look = '', format = '9:16', seq = 0 }, { client, onReel = () => {}, signal }) => {
  const words = String(script || '').trim();
  if (!words) throw new Error('There is no script to cut from.');
  fitText(words, SCRIPT_LIMIT, 'The script');
  const banned = await bannedWords();
  let from = seq;
  // what the director set stands as they said it
  const read = (raw) => { const out = readReel(raw, from); return { ...out, reel: { ...tidy(out.reel, banned), ...(medium ? { medium } : {}), look } }; };
  let had = '';
  let last = '';
  const { value } = await ask({
    client,
    signal,
    effort: quickEffort(),
    parse: readCut,
    onText: (text) => {
      if (!text.startsWith(last)) { from = seq + SECOND_ASK; had = ''; }
      last = text;
      const raw = readCut(finished(text));
      const has = raw ? [Object.keys(raw).length, raw.colorArc?.length, raw.characterAnchors?.length, raw.beats?.length].join() : '';
      if (has && has !== had) { had = has; onReel(read(raw).reel); }
    },
    system: await say('cut', { skills: await teaserSkills(), stills: await stills() }),
    prompt: await say('cut-user', { script: words, format, medium: medium || await say('no-medium'), look: look || await say('no-look'), note: String(note).trim() || await say('no-note') }),
    check: (raw) => {
      const out = read(raw);
      const value = { ...out, reel: fitLength(out.reel) };
      const { broken, off } = reelProblems(value.reel, banned);
      // a picture model that is not told where it is makes a place up
      raw.beats.forEach((row, i) => { if (!row[ROW.indexOf('place')]) off.push(`beat ${i + 1}: imagePrompt does not say where it is`); });
      return { broken: [...broken, ...(value.reel.medium && value.reel.made ? [] : ['the medium line needs its name and how it is made'])], off: [], value: { ...value, off } };
    },
  });
  const { off, ...cut } = value;
  return { value: cut, off };
};
export const mendNote = (off) => say('mend', { problems: bullets(off) });

// The reel as a turn sees it: every word and time of it, none of its media.
const compact = (r) => JSON.stringify({
  format: r.format,
  visualThesis: r.visualThesis,
  hookQuestion: r.hookQuestion,
  directorNote: r.directorNote || undefined,
  medium: mediumOf(r),
  made: r.how?.texture || r.made || undefined,
  look: r.look || undefined,
  direction: r.direction && { name: r.direction.name, ...r.direction.looks },
  totalMs: totalMs(r),
  colorArc: r.colorArc,
  characterAnchors: r.characterAnchors.map(({ imageUrl: _p, from: _f, ...a }) => a),
  beats: r.beats.map(({ twin: _w, imageUrl: _i, drawnFor: _d, videoUrl: _v, videoTask: _t, clipError: _c, audioUrl: _a, status: _s, version: _n, error: _e, ...b }) => b),
  endingCard: r.endingCard,
});

// STAGE 2. The other directions this reel could go in. `looks` are what the director lets vary.
// `onPlan(plan)` gets the directions that are whole so far, while the others are written.
// → { first, directions: MORE of { name, line, [look]: { line, … } }, made: what it was planned for }
const wordsOf = (x) => String(x || '').trim();
const lightOff = (tag, all, count) => (all.length === count && all.every((p) => p.label && p.lightingQuality && p.paletteHex.length >= COLOURS[0] && p.paletteHex.length <= COLOURS[1] && p.paletteHex.every((h) => HEX.test(h))) ? [] : [`${tag} needs ${count} phase lines, each with a label, ${FACTS.colourCount} colours written #rrggbb and the light`]);
const madeFor = (r, looks) => JSON.stringify([looks, r.colorArc.length, r.characterAnchors.map((a) => a.name)]);
export const planFits = (plan, reel, looks) => plan.made === madeFor(reel, looks);
export const planDirections = async ({ reel, looks }, { client, onPlan = () => {} }) => {
  const on = LOOKS.filter((k) => looks.includes(k));
  const parts = async (kind) => Promise.all(on.map((k) => say(`${kind}-${k}`)));
  const shape = [await say('shape-direction'), ...await parts('shape')].join('\n');
  const phases = reel.colorArc.length;
  const banned = await bannedWords();
  const check = (blocks, count = MORE) => {
    const broken = [];
    const [a, ...others] = blocks;
    const directions = others.slice(0, MORE).map((d, i) => {
      const tag = `direction ${i + 1}`;
      const out = { name: d.name, line: d.line || '' };
      if (!out.name) broken.push(`${tag} has no name`);
      on.forEach((k) => {
        // a look with a list under it may be told by the list alone
        out[k] = { line: clean(d[k] || { light: d.phases.map((p) => p.lightingQuality), character: d.people.filter(Boolean).map((p) => p.castingEnergy) }[k]?.join('; '), banned) };
        if (!out[k].line) broken.push(`${tag}: ${k} has no line`);
      });
      if (out.light) {
        out.light.phases = d.phases;
        broken.push(...lightOff(tag, d.phases, phases));
      }
      if (out.sound) {
        out.sound.moods = d.moods;
        if (d.moods.length !== phases || !d.moods.every((m) => MOODS.includes(m))) broken.push(`${tag}: moods must be ${phases} of ${MOODS.join(', ')}`);
      }
      if (out.character) {
        out.character.people = d.people;
        if (reel.characterAnchors.length && !d.people.some(Boolean)) broken.push(`${tag} has no person line`);
      }
      return out;
    });
    if (directions.length !== count) broken.push(`there are ${directions.length} directions, not ${MORE}`);
    if (!a?.name) broken.push('direction A has no name');
    const first = { name: a?.name || '', looks: Object.fromEntries(LOOKS.map((k) => [k, a?.[k] || '']).filter(([, v]) => v)) };
    return { broken, off: [], value: { first, directions, made: madeFor(reel, looks) } };
  };
  let had = 0;
  const { value } = await ask({
    client,
    effort: quickEffort(),
    parse: readPlan,
    // a direction is whole when the next one begins
    onText: (text) => {
      const whole = readPlan(finished(text)).slice(0, -1);
      if (whole.length - 1 <= had) return;
      const { broken, value } = check(whole, whole.length - 1);
      if (broken.length) return;
      had = whole.length - 1;
      onPlan(value);
    },
    system: await say('vary', { count: MORE, looks: (await parts('vary')).join('\n'), first: await say('shape-first'), shape }),
    prompt: await say('vary-user', { reel: compact(reel), script: reel.sourceScript }),
    check: (blocks) => check(blocks),
  });
  return value;
};

// One direction's beats written anew, for the looks that need words of their own. `onRows(rows)` gets
// every row that is whole so far, as Map beat id → fields. → the same, complete
export const writeDirection = async ({ reel, looks }, { client, onRows = () => {} }) => {
  const pictures = looks.includes('lens') || looks.includes('character');
  const columns = [...(looks.includes('lens') ? ['framing', 'place'] : []), ...(pictures ? ['imagePrompt', 'shows'] : []), ...(looks.includes('lens') ? ['motion'] : []), ...(looks.includes('sound') ? ['durationMs', 'transitionIn', 'soundCue'] : [])];
  if (!columns.length) return new Map();
  const rules = [...(pictures ? ['words-picture'] : []), ...(looks.includes('lens') ? ['words-lens'] : []), ...(looks.includes('sound') ? ['words-sound'] : [])];
  const orderOf = new Map(reel.beats.map((b) => [b.id, b.order]));
  const idOf = new Map(reel.beats.map((b) => [b.order, b.id]));
  const read = (text) => new Map([...readRows(text, columns)].filter(([n]) => idOf.has(n)).map(([n, x]) => [idOf.get(n), {
    ...x,
    ...(pictures ? { imagePrompt: x.imagePrompt && pictureWords({ ...x, shot: x.framing }) } : {}),
  }]));
  const { direction } = reel;
  // what the beats together may last beside the ending card
  const sum = TOTAL_MS.map((x) => x - (reel.endingCard?.durationMs || 0)).join(' to ');
  // what is written anew is left out of what it starts from, or it comes back as it was
  const beat = (b) => {
    const as = { motion: [b.motion, b.force].filter(Boolean).join(' '), durationMs: b.durationMs, transitionIn: b.transitionIn, soundCue: b.soundCue };
    // a picture's words open with its shot scale and a colon
    const picture = b.imagePrompt || b.idea || '';
    return JSON.stringify({ beat: b.order, role: b.role, subtext: b.subtext, picture: looks.includes('lens') ? picture.replace(/^[^:.]{1,120}:\s*/, '') : picture, shows: b.shows, caption: b.captionText || undefined, ...Object.fromEntries(Object.entries(as).filter(([k]) => !columns.includes(k))) });
  };
  let had = 0;
  const { value } = await ask({
    client,
    effort: quickEffort(),
    parse: read,
    onText: (text) => { const rows = read(finished(text)); if (rows.size > had) { had = rows.size; onRows(rows); } },
    system: await say('words', { columns: columns.join(' | '), stills: pictures ? await stills() : '', rules: (await Promise.all(rules.map((x) => say(x, { sum })))).join('\n') }),
    prompt: await say('words-user', {
      direction: [`${direction.name}. ${direction.line}`, ...looks.map((k) => direction.looks[k] && `${k}: ${direction.looks[k]}`), `format: ${reel.format}`].filter(Boolean).join('\n'),
      anchors: reel.characterAnchors.map((a) => `${a.id}: ${a.castingEnergy}; ${a.wardrobeTexture}; ${a.keyVisualCue}`).join('\n'),
      beats: reel.beats.map(beat).join('\n'),
      first: keyBeats(reel).map((id) => orderOf.get(id)).join(', '),
    }),
    check: (rows) => {
      const lacks = (b) => columns.filter((k) => !rows.get(b.id)?.[k]);
      // without its words or its time a beat is not written; a move, cut or sound off the lists is only off, and stays as it was
      const listed = ['motion', 'transitionIn', 'soundCue'];
      const missing = reel.beats.filter((b) => lacks(b).some((k) => !listed.includes(k)));
      const strange = reel.beats.filter((b) => rows.has(b.id) && lacks(b).some((k) => listed.includes(k)));
      const flat = looks.includes('sound') && !missing.length ? flatAt(reel.beats.map((b) => rows.get(b.id))) : -1;
      return { broken: missing.map((b) => `beat ${b.order} lacks ${lacks(b).join(', ')}`), off: [...strange.map((b) => `beat ${b.order}: ${lacks(b).join(', ')} not from the list`), ...(flat < 0 ? [] : [`beats ${flat - 1} to ${flat + 1} last the same, within ${FACTS.sameMs} ms`])], value: rows };
    },
  });
  onRows(value);
  return value;
};

// The same teaser in another medium or look. → { name, line, texture, light, phases }
export const planRemake = async ({ reel, medium, look }, { client }) => {
  const { value } = await ask({
    client,
    effort: quickEffort(),
    parse: readPlan,
    system: await say('remake', { shape: (await Promise.all(['direction', 'texture', 'light'].map((k) => say(`shape-${k}`)))).join('\n') }),
    prompt: await say('remake-user', { medium, look: look || await say('no-look'), reel: compact(reel) }),
    check: ([d = { phases: [] }]) => ({
      broken: [...['name', 'texture', 'light'].filter((k) => !wordsOf(d[k])).map((k) => `it has no ${k}`), ...lightOff('it', d.phases, reel.colorArc.length)],
      off: [],
      value: { name: d.name, line: d.line || '', texture: d.texture, light: d.light, phases: d.phases },
    }),
  });
  return value;
};

// What the director's own pictures have in common, in words: how they are made, never what is in them.
// → { medium, look }
export const readLook = async (images, { client }) => {
  const { content } = await client.reason({ systemPrompt: await say('read-look'), prompt: await say('read-look-user', { count: images.length }), images, modelId: getModel('reasoner'), reasoningEffort: quickEffort() });
  const { medium = '', look = '' } = readLookLines(content);
  if (!look) throw new Error('The look of these pictures could not be read.');
  return { medium, look };
};

// The full descriptions of some beats' pictures. → Map id → { imagePrompt, negativeAvoidance, shows }
export const describeBeats = async ({ reel, ids }, { client }) => {
  const banned = await bannedWords();
  const anchors = reel.characterAnchors.map((a) => a.id);
  const { value } = await ask({
    client,
    effort: quickEffort(),
    system: await say('pictures', { skills: await teaserSkills(), stills: await stills() }),
    prompt: await say('pictures-user', { reel: compact(reel), script: reel.sourceScript, beats: ids.join(', ') }),
    check: (raw) => {
      const rows = new Map((Array.isArray(raw.beats) ? raw.beats : []).map((b) => [b?.id, { imagePrompt: String(b?.imagePrompt || '').trim(), negativeAvoidance: String(b?.negativeAvoidance || '').trim(), shows: (Array.isArray(b?.shows) ? b.shows : []).filter((x) => anchors.includes(x)) }]));
      const missing = ids.filter((x) => !rows.get(x)?.imagePrompt);
      const off = ids.filter((x) => rows.has(x)).flatMap((x) => { const used = bannedIn(rows.get(x).imagePrompt, banned); return used.length ? [`${x}: imagePrompt uses ${used.join(', ')}`] : []; });
      return { broken: missing.map((x) => `${x} has no imagePrompt`), off, value: rows };
    },
  });
  return value;
};

// STAGE 4. One note on the reel as it stands. → { value: { editorNote, operations, followupChips }, off }
export const editTurn = async ({ bay, note, beatIds = [], phaseId = '' }, { client }) => {
  const { reel } = bay;
  const banned = await bannedWords();
  const before = reelProblems(reel, banned);
  const phase = reel.colorArc.find((p) => p.id === phaseId);
  const beats = reel.beats.filter((b) => beatIds.includes(b.id));
  const selected = [...beats.map((b) => `beat ${b.order} (${b.id})`), ...(phase ? [`phase ${phase.order} (${phase.id})`] : [])].join(', ');
  const talk = bay.chat.slice(-TALK_KEPT).filter((m) => m.text).map((m) => `${m.who}: ${m.text}${m.pills?.length ? ` [${m.pills.join('; ')}]` : ''}`).join('\n');
  const strips = stripsOf(bay);
  const told = strips.map((s) => `${s.key}, ${s.reel.direction.name}${s.reel === reel ? ' (on screen)' : ''}: ${LOOKS.map((k) => s.reel.direction.looks[k] && `${k}: ${s.reel.direction.looks[k]}`).filter(Boolean).join(' ')}`).join('\n');
  const outside = await say('outside', { beats: '@@LIST@@' });
  return ask({
    client,
    system: await say('turn', { skills: await teaserSkills(), stills: await stills() }),
    prompt: await say('turn-user', { reel: compact(reel), script: reel.sourceScript, directions: strips.length > 1 ? await say('directions', { directions: told }) : await say('no-directions'), selected: selected || await say('none-selected'), talk: talk || await say('no-talk'), note }),
    check: (raw) => {
      const operations = Array.isArray(raw.operations) ? raw.operations : [];
      const value = { editorNote: String(raw.editorNote || '').trim(), operations, followupChips: (Array.isArray(raw.followupChips) ? raw.followupChips : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 3), view: ['gallery', 'reel'].includes(raw.view) ? raw.view : '' };
      const broken = operationProblems(reel, operations);
      if (raw.mix) {
        const picks = Object.fromEntries(LOOKS.filter((k) => raw.mix[k]).map((k) => [k, wordsOf(raw.mix[k]).toUpperCase()]));
        value.mix = { name: wordsOf(raw.mix.name), line: wordsOf(raw.mix.line), picks };
        const keys = strips.map((s) => s.key);
        if (operations.length) broken.push('a mix stands alone, with no operations');
        if (!value.mix.name) broken.push('mix has no name');
        if (!Object.values(picks).length || !Object.values(picks).every((k) => keys.includes(k))) broken.push(`mix must name directions among ${keys.join(', ') || 'none: there is only one'}`);
      }
      if (raw.remake) {
        value.remake = { medium: wordsOf(raw.remake.medium), look: wordsOf(raw.remake.look) };
        if (!value.remake.medium) broken.push('remake has no medium');
        if (operations.length || raw.mix) broken.push('a remake stands alone, with no operations and no mix');
      }
      if (!value.editorNote) broken.push('editorNote is empty');
      if (broken.length) return { broken, off: [], value };
      // Only what this answer makes worse is its problem: the director's own cuts may break a rule.
      const after = reelProblems(applyOperations(bay, operations).bay.reel, banned);
      const fresh = (now, was) => now.filter((x) => !was.includes(x));
      const away = outsideSelection(reel, operations, { beatIds, phaseId }).map((id) => pad(reel.beats.find((b) => b.id === id).order));
      return { broken: fresh(after.broken, before.broken), off: [...fresh(after.off, before.off), ...(away.length ? [outside.replace('@@LIST@@', away.join(', '))] : [])], value };
    },
  });
};

// STAGE 3. `keep(url)` puts a file the route could not store into the media store: a model's own link expires.
const picture = async ({ prompt, references = [], ratio: [w, h] }, { client, keep }) => {
  const key = defaultImageModelKey();
  const out = await client.generateImage({ prompt, ...(references.length ? { referenceImages: references } : {}), size: sizeForAspect(w, h, editImageArea(key)), model: getModel(key), optimizePrompt: false, later: true });
  return out.cacheUrl || keep(out.url);
};

// How every picture of a reel is made: its medium, and what that means in this film.
const madeOf = (reel) => [mediumOf(reel), reel.how?.texture || reel.made].filter(Boolean).join('. ');

// A person or a thing the reel comes back to, on its own; one from another medium is made from its picture there.
export const drawAnchor = async ({ anchor, reel }, ctx) => picture({ prompt: await say(anchor.from ? 'anchor-remade' : anchor.kind === 'person' ? 'anchor-person' : 'anchor-thing', { made: madeOf(reel), what: anchor.castingEnergy, material: anchor.wardrobeTexture, mark: anchor.keyVisualCue }), references: anchor.from ? [anchor.from] : [], ratio: [1, 1] }, ctx);

// One still: its own words, with its phase's light and colours, and a picture of each anchor it shows.
// `from` is its last still, which goes first. With `twin`, the same moment in another direction, only
// the light, the colours and the texture are new.
export const drawBeat = async ({ reel, beat, from = null, twin = null, anchors = [] }, ctx) => {
  const phase = reel.colorArc.find((p) => p.id === beat.phaseId);
  if (!phase) throw new Error('This beat has no phase.');
  const ratio = reel.format.split(':').map(Number);
  const first = twin || from;
  const shown = await Promise.all(anchors.map((a, i) => say('shown', { n: i + (first ? 2 : 1), what: a.castingEnergy })));
  const words = {
    prompt: beat.imagePrompt,
    shown: shown.join('\n'),
    made: madeOf(reel),
    medium: mediumOf(reel),
    light: phase.lightingQuality,
    colours: phase.paletteHex.join(', '),
    how: reel.how?.lens ? await say('how', { how: reel.how.lens }) : '',
    frame: await say(ratio[0] < ratio[1] ? 'frame-tall' : 'frame-wide'),
    avoid: beat.negativeAvoidance ? await say('avoid', { avoid: beat.negativeAvoidance }) : '',
  };
  const step = twin ? 'render-relit' : from ? 'render-from-previous' : 'render';
  return picture({ prompt: await say(step, words), references: [...(first ? [first] : []), ...anchors.map((a) => a.imageUrl)], ratio }, ctx);
};

// ---- the reel taken into the film ----------------------------------------------------------------
// The places the reel goes to, each with the still that shows most of it. `known` are the film's own.
// → [{ name, beat, words }]
export const planPlaces = async ({ reel, known = [] }, { client }) => {
  const drawn = reel.beats.filter((b) => b.imageUrl);
  const { value } = await ask({
    client,
    effort: quickEffort(),
    parse: readPlaces,
    system: await say('places', { stills: await stills(), known: known.join(', ') || '-' }),
    prompt: await say('places-user', { anchors: reel.characterAnchors.map((a) => a.name).join(', ') || '-', stills_told: drawn.map((b) => `${b.order} | ${b.sceneRef} | ${b.imagePrompt}`).join('\n') }),
    check: (raw) => {
      const all = raw.map((p) => ({ name: p.name, words: p.words, beat: drawn.find((b) => b.order === p.beat) }));
      const twice = all.filter((p, i) => all.findIndex((x) => x.name.toLowerCase() === p.name.toLowerCase()) < i);
      return {
        broken: [...(all.length ? [] : ['there is no place line']), ...all.filter((p) => !p.name || !p.words).map((p) => `place ${p.name}: a name, a still and words, with | between them`), ...all.filter((p) => !p.beat).map((p) => `${p.name}: its still must be one of ${drawn.map((b) => b.order).join(', ')}`), ...twice.map((p) => `${p.name} is there twice`)],
        off: all.length > PLACES ? [`at most ${PLACES} places`] : [],
        value: all,
      };
    },
  });
  return value;
};
// A place on its own, with nobody in it, from the still that shows it.
export const drawPlace = async ({ reel, beat, words }, ctx) => picture({ prompt: await say('place', { made: madeOf(reel), words }), references: [beat.imageUrl], ratio: [16, 9] }, ctx);

// A beat's spoken line, by Seed Audio.
export const speakLine = async (beat, { client }) => (await client.generateSpeech({ text: await say('voice', { line: beat.voiceLine, moment: [beat.imagePrompt, beat.subtext].filter(Boolean).join(' ') }) })).url;

// The soundtrack of one reel: its words written from its beats and their times, then performed by Seed
// Audio in one take. `used` are the words of the film's other soundtracks, which it must not sound like.
const seconds = (t) => (t / 1000).toFixed(1);
const SEEN_CHARS = 180; // of a beat's picture: enough to hear it by
export const writeScore = async ({ reel, used = [] }, { client }) => {
  let at = 0;
  const beats = reel.beats.map((b) => { const from = at; at += b.durationMs; return `${seconds(from)} to ${seconds(at)} s | ${reel.colorArc.find((p) => p.id === b.phaseId)?.label || ''} | ${b.soundCue} | ${b.subtext} | ${(b.imagePrompt || b.idea || '').slice(0, SEEN_CHARS)}`; });
  if (reel.endingCard) beats.push(`${seconds(at)} to ${seconds(totalMs(reel))} s | ${await say('score-ending')}`);
  const { value } = await ask({
    client,
    effort: quickEffort(),
    parse: (text) => ({ words: String(text || '').trim() }),
    system: await say('score'),
    prompt: await say('score-user', { medium: mediumOf(reel), thesis: reel.visualThesis, sound: reel.direction?.looks?.sound || reel.directorNote || '-', seconds: Math.ceil(totalMs(reel) / 1000), beats: beats.join('\n'), used: used.length ? bullets(used) : '-' }),
    check: ({ words }) => ({ broken: [...(words ? [] : ['there is no prompt']), ...(words.length > SCORE_CHARS ? [`it is ${words.split(/\s+/).length} words, ${words.length} characters: at most 200 words and ${SCORE_CHARS} characters`] : [])], off: [], value: words }),
  });
  return value;
};
export const performScore = async (words, { client }) => ({ words, url: (await client.generateSpeech({ text: words })).url });

// A still brought to life by Seedance: started here, followed by its task id, so a page that reloads
// can go on waiting for it. The still goes as an Asset Library picture, which takes people.
const CLIP = { resolution: '720p', duration: 5 };
export const startClip = async ({ reel, beat }, { client, preserve }) => {
  const kept = await preserve({ url: beat.imageUrl, name: `teaser-${beat.id}` });
  if (!kept.assetId) throw new Error(`The still could not go to the Asset Library${kept.assetError ? `: ${kept.assetError}` : ''}. Nothing was rendered.`);
  const modelKey = quickVideoModelKey();
  const prefix = videoTraits(modelKey).refPrefix;
  const still = prefix ? `${prefix}Image1` : 'Image 1';
  const { taskId } = await animate({ refUrls: [beat.imageUrl], refAssetIds: [kept.assetId], motion: await say('animate', { still, prompt: beat.imagePrompt }), ...CLIP, modelKey, ratio: reel.format, generateAudio: false }, { client });
  return taskId;
};
export const waitClip = async (taskId, { client, keep }) => { const out = await client.pollVideo({ taskId }); return out.videoCacheUrl || keep(out.videoUrl); };
