// THE EDITOR: the planner calls behind the teaser reel. The first cut answers the whole reel with each
// picture as a line; the pictures' descriptions follow, in two calls at once; a turn answers only
// operations. All get the same teaser skills, and one corrective ask. The words are skills/tools/teaser-reel/SKILL.md.
import { promptStep } from '../skills';
import { defaultImageModelKey, editImageArea, getModel, getRuntime, quickVideoModelKey, sizeForAspect, videoTraits } from '../suiteConfig';
import { fitText } from '../core/limits';
import { parseJson } from '../core/director';
import { animate } from '../core/operations';
import { applyOperations, bannedIn, fitLength, operationProblems, outsideSelection, pad, readReel, reelProblems, totalMs } from './model';

const FILE = 'teaser-reel';
const SCRIPT_LIMIT = 400000;
const TALK_KEPT = 8;

// A step with the director's words, the script or an answer in it: they go in once, after the step
// is read, so nothing in them is ever taken for a placeholder.
const say = async (step, words = {}) => {
  const text = await promptStep(FILE, step, Object.fromEntries(Object.keys(words).map((k) => [k, `@@${k}@@`])));
  return text.replace(/@@(\w+)@@/g, (whole, k) => (k in words ? String(words[k]) : whole));
};
export const bannedWords = async () => (await say('banned')).split(',').map((w) => w.trim()).filter(Boolean);
// TEASER_SKILLS: the one copy both stages carry.
export const teaserSkills = async () => say('teaser-skills', { banned: (await bannedWords()).map((w) => `\`${w}\``).join(', ') });

const bullets = (lines) => lines.map((x) => `- ${x}`).join('\n');

// One ask and at most one corrective ask. `check(raw)` → { broken, off, value }. An answer that still
// breaks a taste rule stands and says so; one that cannot be shown is an error.
const ask = async ({ system, prompt, check, client }) => {
  const call = async (text) => {
    const { content } = await client.reason({ prompt: text, systemPrompt: system, modelId: getModel('reasoner'), reasoningEffort: getRuntime().reasoningEffort });
    const raw = parseJson(content);
    return { content, ...(raw ? check(raw) : { broken: ['the answer is not a JSON object'], off: [], value: null }) };
  };
  const one = await call(prompt);
  if (!one.broken.length && !one.off.length) return one;
  const two = await call(`${prompt}\n\n${await say('retry', { answer: one.content, problems: bullets([...one.broken, ...one.off]) })}`);
  if (!two.broken.length) return !one.broken.length && one.off.length < two.off.length ? one : two;
  if (!one.broken.length) return one;
  throw new Error(`The answer failed the checks twice: ${two.broken.join(' · ')}`);
};

// STAGE 1. → { value: { reel, seq }, off }. Rules it breaks come back in `off`: the reel plays meanwhile,
// and a turn puts them right (`mendNote`).
export const cutReel = async ({ script, note = '', format = '9:16', seq = 0 }, { client }) => {
  const words = String(script || '').trim();
  if (!words) throw new Error('There is no script to cut from.');
  fitText(words, SCRIPT_LIMIT, 'The script');
  const banned = await bannedWords();
  const { value } = await ask({
    client,
    system: await say('cut', { skills: await teaserSkills() }),
    prompt: await say('cut-user', { script: words, format, note: String(note).trim() || await say('no-note') }),
    check: (raw) => {
      const read = readReel(raw, seq);
      const value = { ...read, reel: fitLength(read.reel) };
      const { broken, off } = reelProblems(value.reel, banned);
      return { broken, off: [], value: { ...value, off } };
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
  totalMs: totalMs(r),
  colorArc: r.colorArc,
  characterAnchors: r.characterAnchors.map(({ imageUrl: _p, ...a }) => a),
  beats: r.beats.map(({ imageUrl: _i, drawnFor: _d, videoUrl: _v, videoTask: _t, clipError: _c, audioUrl: _a, status: _s, version: _n, error: _e, ...b }) => b),
  endingCard: r.endingCard,
});

// The full descriptions of some beats' pictures. → Map id → { imagePrompt, negativeAvoidance, shows }
export const describeBeats = async ({ reel, ids }, { client }) => {
  const banned = await bannedWords();
  const anchors = reel.characterAnchors.map((a) => a.id);
  const { value } = await ask({
    client,
    system: await say('pictures', { skills: await teaserSkills() }),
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

// STAGE 3. One note on the reel as it stands. → { value: { editorNote, operations, followupChips }, off }
export const editTurn = async ({ bay, note, beatIds = [], phaseId = '' }, { client }) => {
  const { reel } = bay;
  const banned = await bannedWords();
  const before = reelProblems(reel, banned);
  const phase = reel.colorArc.find((p) => p.id === phaseId);
  const beats = reel.beats.filter((b) => beatIds.includes(b.id));
  const selected = [...beats.map((b) => `beat ${b.order} (${b.id})`), ...(phase ? [`phase ${phase.order} (${phase.id})`] : [])].join(', ');
  const talk = bay.chat.slice(-TALK_KEPT).filter((m) => m.text).map((m) => `${m.who}: ${m.text}${m.pills?.length ? ` [${m.pills.join('; ')}]` : ''}`).join('\n');
  const outside = await say('outside', { beats: '@@LIST@@' });
  return ask({
    client,
    system: await say('turn', { skills: await teaserSkills() }),
    prompt: await say('turn-user', { reel: compact(reel), script: reel.sourceScript, selected: selected || await say('none-selected'), talk: talk || await say('no-talk'), note }),
    check: (raw) => {
      const operations = Array.isArray(raw.operations) ? raw.operations : [];
      const value = { editorNote: String(raw.editorNote || '').trim(), operations, followupChips: (Array.isArray(raw.followupChips) ? raw.followupChips : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 3), view: ['gallery', 'reel'].includes(raw.view) ? raw.view : '' };
      const broken = operationProblems(reel, operations);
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

// STAGE 2. `keep(url)` puts a file the route could not store into the media store: a model's own link expires.
const picture = async ({ prompt, references = [], ratio: [w, h] }, { client, keep }) => {
  const key = defaultImageModelKey();
  const out = await client.generateImage({ prompt, ...(references.length ? { referenceImages: references } : {}), size: sizeForAspect(w, h, editImageArea(key)), model: getModel(key), optimizePrompt: false });
  return out.cacheUrl || keep(out.url);
};

// A person or a thing the reel comes back to, on its own.
export const drawAnchor = async (anchor, ctx) => picture({ prompt: await say('anchor', { what: anchor.castingEnergy, material: anchor.wardrobeTexture, mark: anchor.keyVisualCue }), ratio: [1, 1] }, ctx);

// One still: its own words, with its phase's light and colours, and a picture of each anchor it shows.
// `from` is its last still, which goes first.
export const drawBeat = async ({ reel, beat, from = null, anchors = [] }, ctx) => {
  const phase = reel.colorArc.find((p) => p.id === beat.phaseId);
  if (!phase) throw new Error('This beat has no phase.');
  const ratio = reel.format.split(':').map(Number);
  const references = [...(from ? [from] : []), ...anchors.map((a) => a.imageUrl)];
  const shown = await Promise.all(anchors.map((a, i) => say('shown', { n: i + (from ? 2 : 1), what: a.castingEnergy })));
  const prompt = await say(from ? 'render-from-previous' : 'render', {
    prompt: beat.imagePrompt,
    shown: shown.join('\n'),
    light: phase.lightingQuality,
    colours: phase.paletteHex.join(', '),
    frame: await say(ratio[0] < ratio[1] ? 'frame-tall' : 'frame-wide'),
    avoid: beat.negativeAvoidance ? await say('avoid', { avoid: beat.negativeAvoidance }) : '',
  });
  return picture({ prompt, references, ratio }, ctx);
};

// A spoken line, by Seed Audio.
export const speakLine = async (line, { client }) => (await client.generateSpeech({ text: await say('voice', { line }) })).url;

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
