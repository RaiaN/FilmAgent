// THE TEASER REEL: the cut and its checks, targeted changes, media that lands only where it belongs,
// takes that come back whole, the clock, the sound and the edit bay.
import { createRoot } from 'react-dom/client';
import React, { act } from 'react';
import { readFileSync } from 'fs';
import path from 'path';
import { applyDeployModels, defaultImageModelKey, MODEL_ENV_VARS } from '../utils/film/suiteConfig';
import { primeSkills, requireSkillLine } from '../utils/film/skills';
import { readSkillsFromDisk } from '../utils/film/server/skillsDisk';
import { createSound, voiceIn } from '../utils/film/teaser/sound';
import { seated } from '../components/film/teaser/Directions';
import { wallOf } from '../utils/film/teaser/wall';
import { GenerateBar } from '../components/studio/GenerateBar';
import { emptyBar } from '../utils/film/studio/bar';
import { LookFields } from '../components/studio/LookFields';
import { MEDIA } from '../utils/film/medium';
import { finished, readCut, readPlan, readRows } from '../utils/film/teaser/lines';
import { cutReel, editTurn, readLook, teaserSkills } from '../utils/film/teaser/editor';
import { addBeside, addTake, applyOperations, emptyBay, FACTS, MOODS, MOTIONS, ROLES as ROLES_ALL, landMedia, landScore, landVoice, mediumOf, moveIn, operationProblems, outsideSelection, packBay, readReel, reelProblems, restoreTake, ROW, scoreKey, scoreOf, totalMs, unpackBay } from '../utils/film/teaser/model';
import { asFirst, keyBeats, LOOKS, mixedReel, remadeReel, stripsOf, twinOf } from '../utils/film/teaser/directions';
import { advance, arrivalAt, ENDING, galleryOf, keepPlace, moveAt, motionOf, segmentAt, timelineOf, TRANSITION } from '../utils/film/teaser/timeline';
import { sizeOf, wavOf, wrapped } from '../utils/film/teaser/video';
import { itemsOf } from '../utils/film/teaser/carry';
import { useTeaser } from '../components/film/teaser/useTeaser';
import { TeaserView } from '../components/film/teaser/TeaserView';
import { ScriptPage } from '../components/film/teaser/ScriptPage';
import { AgentRail } from '../components/film/teaser/AgentRail';
import { mergeStudio } from '../utils/film/studio/sync';
import { emptyStudio } from '../utils/film/studio/model';

global.IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => {};

const FILE = readFileSync(path.join(__dirname, '../skills/tools/teaser-reel/SKILL.md'), 'utf8');
applyDeployModels(Object.fromEntries(Object.keys(MODEL_ENV_VARS).map((k) => [k, `test-${k}`])));
primeSkills(readSkillsFromDisk(path.join(__dirname, '..')));

const MS = [1600, 1800, 1300, 900, 700, 550, 2200, 600, 1700, 2400, 1000, 2000];
const MOVES = ['snap_zoom', 'slow_push_in', 'pan_left', 'static_hold'];
const ROLES = ['hook', 'open_loop', 'hero_concept', 'escalation', 'hero_concept', 'escalation', 'silence_hold', 'contrast_hit', 'hero_concept', 'open_loop', 'escalation', 'cliffhanger'];
const PALETTES = [['#f2c57c', '#d98e3a', '#7a3b12'], ['#cfe3e8', '#8fb3bd', '#3e5a63'], ['#ff3b1f', '#ffd9c2', '#2b0a05']];
const raw = (over = {}) => ({
  visualThesis: 'A kite is the only thing the storm cannot take.',
  hookQuestion: 'Who is holding the string?',
  targetDurationMs: 18550,
  medium: 'Live action',
  made: '16mm, fine grain',
  colorArc: PALETTES.map((paletteHex, i) => ({ id: `x${i}`, label: `Phase ${i + 1}`, paletteHex, lightingQuality: 'low side sun', audioMood: ['warm_pulse', 'sterile_hum', 'raw_impact'][i] })),
  characterAnchors: [{ id: 'a', kind: 'person', name: 'Mia', castingEnergy: 'nine, all elbows', wardrobeTexture: 'oversized yellow raincoat', keyVisualCue: 'a missing button' }],
  beats: MS.map((durationMs, i) => ({ phaseId: `x${Math.floor(i / 4)}`, role: ROLES[i], durationMs, motion: MOVES[i % 4], transitionIn: 'hard_cut', soundCue: i ? 'none' : 'sub_hit', sceneRef: 'EXT. FARM', subtext: `why ${i + 1}`, captionText: i === 1 ? 'Hold on.' : '', voiceLine: i === 1 ? 'Hold on.' : '', imagePrompt: `Wide: a farm yard at noon. Shot number ${i + 1} of a girl in a yellow raincoat`, negativeAvoidance: '', idea: `Wide: idea ${i + 1}` })),
  endingCard: { text: 'Let go?', durationMs: 1800 },
  ...over,
});
// The same reel as the planner writes it.
const inParts = (text) => { const [, shot, place, imagePrompt] = /^(\w+): ([^.]+)\. (.*)$/.exec(text) || [null, '', 'a farm yard', text]; return { shot, place, imagePrompt }; };
const inLines = (r) => [
  `thesis: ${r.visualThesis}`, `question: ${r.hookQuestion}`, `length: ${r.targetDurationMs}`, `medium: ${r.medium} | ${r.made}`,
  ...r.colorArc.map((p) => `phase: ${[p.id, p.label, p.paletteHex.join(' '), p.lightingQuality, p.audioMood].join(' | ')}`),
  ...r.characterAnchors.map((a) => `anchor: ${[a.id, a.kind, a.name, a.castingEnergy, a.wardrobeTexture, a.keyVisualCue].join(' | ')}`),
  ...r.beats.map((x) => ({ ...x, ...inParts(x.imagePrompt) })).map((b) => `beat: ${ROW.map((k) => (k === 'shows' ? (b.shows || []).join(' ') : b[k]) || '-').join(' | ')}`),
  `ending: ${r.endingCard.text} | ${r.endingCard.durationMs}`,
].join('\n');
const written = (x) => (typeof x === 'string' ? x : x.colorArc ? inLines(x) : JSON.stringify(x));
const bayOf = (over) => { const { reel, seq } = readReel(raw(over)); return addTake({ ...emptyBay(), seq, reel: { id: 'r', sourceScript: 'EXT. FARM\nMia runs.', format: '9:16', ...reel } }, 'First cut', { at: 1 }); };
const drawn = (bay) => bay.reel.beats.reduce((b, x) => landMedia(b, x, { status: 'ready', imageUrl: `${x.id}.png`, drawnFor: '9:16' }), bay);
const patch = (bay, n, fields, more = {}) => applyOperations(bay, [{ type: 'update_beat', beatId: bay.reel.beats[n - 1].id, patch: fields, ...more }]);

describe('the cut', () => {
  test('a cut that keeps the rules has no problems; its beats and phases get ids of their own', () => {
    const { reel } = bayOf();
    expect(reelProblems(reel, ['cinematic'])).toEqual({ broken: [], off: [] });
    expect(new Set([...reel.beats, ...reel.colorArc].map((x) => x.id)).size).toBe(15);
    expect(reel.beats.map((b) => b.order)).toEqual(MS.map((_, i) => i + 1));
  });
  test('each rule is checked', () => {
    const off = (over) => reelProblems(bayOf(over).reel, ['cinematic', 'epic']).off.join('\n');
    const beats = (fn) => ({ beats: raw().beats.map((b, i) => ({ ...b, ...fn(i) })) });
    expect(off(beats((i) => (i === 0 ? { durationMs: 2600, soundCue: 'none', role: 'open_loop' } : {})))).toMatch(/role hook[\s\S]*must hit[\s\S]*at most 2000/);
    expect(off(beats((i) => (i > 2 && i < 6 ? { durationMs: 900 + i * 10 } : {})))).toContain('beats 4 to 6 last the same');
    expect(off(beats((i) => (i < 3 ? { motion: 'pan_left' } : {})))).toContain('beats 1 to 3 share the motion pan_left');
    expect(off(beats((i) => (i === 2 ? { imagePrompt: 'An EPIC, cinematic view' } : {})))).toContain('beat 3: imagePrompt uses cinematic, epic');
    expect(off(beats((i) => (i === 2 ? { imagePrompt: 'An epicentre map on a table' } : {})))).toBe('');
    expect(off(beats((i) => (i === 2 ? { captionText: 'one two three four five six seven eight nine' } : {})))).toContain('captionText is 9 words');
    expect(off(beats(() => ({ role: 'hook' })))).toContain('0 hero_concept');
    expect(off(beats(() => ({ durationMs: 2700 })))).toContain('not 15000 to 30000');
    expect(off({ colorArc: raw().colorArc.map((p, i) => (i === 1 ? { ...p, paletteHex: PALETTES[0] } : p)) })).toContain('phases 1 and 2 have palettes that look the same');
    expect(reelProblems(bayOf({ beats: raw().beats.slice(0, 5) }).reel).broken.join()).toContain('5 beats, not 10 to 16');
  });
  const answers = (list) => {
    const calls = [];
    const reason = async (x) => { calls.push(x); return { content: written(list.shift()) }; };
    // written a piece at a time
    const reasonLive = async (x, onText) => { const out = await reason(x); for (let i = 40; i < out.content.length; i += 40) onText(out.content.slice(0, i)); onText(out.content); return out; };
    return { calls, client: { reason, reasonLive } };
  };
  test('both stages carry the same teaser skills, and nothing in a script is read as a placeholder', async () => {
    const skills = await teaserSkills();
    expect(skills).toContain('`cinematic`');
    const one = answers([raw()]);
    await cutReel({ script: 'INT. HALL\nShe reads {note} aloud. @@format@@', format: '9:16' }, one);
    expect(one.calls[0].systemPrompt).toContain(skills);
    expect(one.calls[0].prompt).toContain('She reads {note} aloud. @@format@@');
    const two = answers([{ editorNote: 'Done.', operations: [], followupChips: ['a', 'b'] }]);
    await editTurn({ bay: bayOf(), note: 'hi' }, two);
    expect(two.calls[0].systemPrompt).toContain(skills);
    // and the image model's own skill, whole
    const spec = await requireSkillLine(defaultImageModelKey());
    [one, two].forEach((x) => expect(x.calls[0].systemPrompt).toContain(spec));
  });
  test('the lists and limits a prompt names are the ones the checks use, written in one place', async () => {
    const one = answers([raw()]);
    await cutReel({ script: 'x' }, one);
    [FACTS.roles, FACTS.motions, FACTS.transitions, FACTS.cues, FACTS.moods, `${FACTS.beatCount} beats`, `${FACTS.reelMs} ms`].forEach((x) => expect(one.calls[0].systemPrompt).toContain(x));
    expect(one.calls[0].systemPrompt).not.toMatch(/\{\w+\}/);
    // a value of its own is what the file may name, never a list
    [ROLES_ALL, MOTIONS, MOODS].forEach((all) => all.forEach((v, i) => expect(FILE).not.toContain(`${v}, ${all[(i + 1) % all.length]}`)));
    expect(FILE).not.toMatch(/\d+ to \d+ ms|\d{4,}/);
  });
  test('an ending card with no time is named as a problem, and the notes to try next are the planner\'s own', () => {
    expect(reelProblems(readReel(raw({ endingCard: { text: 'Let go?' } })).reel).broken).toEqual(['endingCard has no durationMs']);
    expect(readReel(readCut(`${inLines(raw())}\nnext: Hold the string longer | Lose the sky`)).reel.nextMoves).toEqual(['Hold the string longer', 'Lose the sky']);
    expect(readReel(raw()).reel.nextMoves).toEqual([]);
  });
  test('a cut that breaks only a taste rule is not asked for again: it plays, with what is off beside it; one too long is scaled to fit', async () => {
    const slow = { ...raw(), beats: raw().beats.map((b, i) => ({ ...b, durationMs: 2700 - (i % 3) * 150 })) };
    const { calls, client } = answers([slow]);
    const { value, off } = await cutReel({ script: 'x' }, { client });
    expect(calls).toHaveLength(1);
    expect(totalMs(value.reel)).toBeLessThanOrEqual(30000);
    expect(totalMs(value.reel)).toBeGreaterThan(29700);
    expect(value.reel.beats[0].durationMs).toBeLessThanOrEqual(2000);
    expect(off).toEqual([]);
  });
  test('a cut written in lines reads the same as the reel it is; a wrong motion is mended, not asked for again', async () => {
    const bare = raw().beats.map(({ idea: _i, negativeAvoidance: _n, ...b }) => b);
    expect(readReel(readCut(inLines(raw()))).reel).toEqual(readReel(raw({ beats: bare })).reel);
    // however the colours are parted, and with no ending
    const loose = readCut('phase: p1 | Dawn | #111111 | #777777, #eeeeee | fog | hollow_air\nending: -');
    expect(loose.colorArc[0]).toEqual({ id: 'p1', label: 'Dawn', paletteHex: ['#111111', '#777777', '#eeeeee'], lightingQuality: 'fog', audioMood: 'hollow_air' });
    expect(loose.endingCard).toBeNull();
    // one empty part too many: the picture's words and who is in it still end the row
    expect(readReel(readCut('anchor: a | person | Mia | girl | coat | plaits\nbeat: p1 | hook | 900 | static_hold | hard_cut | sub_hit | EXT. A | why | words | | | a | Wide shot: | A field at dawn. | A girl runs.')).reel.beats[0]).toMatchObject({ captionText: 'words', voiceLine: '', shows: ['c1'], imagePrompt: 'Wide shot: A field at dawn. A girl runs' });
    // a thing its words call by its whole name goes with the picture, listed or not; a person is listed
    const named = (words) => { const { characterAnchors: [a], beats: [b] } = readReel(readCut(inLines(raw({ characterAnchors: [{ ...raw().characterAnchors[0], kind: 'thing', name: 'Red kite' }] })).replace('Shot number 1 ', `${words} `))).reel; return b.shows.includes(a.id); };
    expect([named('A red kite,'), named('A kite,')]).toEqual([true, false]);
    // a picture that does not say where it is is put right by the turn that mends the cut
    const { client: lost } = answers([inLines(raw()).replaceAll('a farm yard at noon', '-')]);
    expect((await cutReel({ script: 'x' }, { client: lost })).off.join()).toContain('beat 1: imagePrompt does not say where it is');
    const beats = raw().beats.map((b, i) => (i === 4 ? { ...b, motion: 'whip_blur' } : b));
    const { calls, client } = answers([raw({ beats })]);
    expect((await cutReel({ script: 'x' }, { client })).off.join()).toContain('beat 5: motion must be one of');
    expect(calls).toHaveLength(1);
  });
  test('the reel is read while it is written: each beat comes whole, under the id it keeps, before the answer ends', async () => {
    const seen = [];
    const { client } = answers([raw({ beats: raw().beats.map((b, i) => ({ ...b, shows: [i % 2 ? 'a' : 'MIA'] })) })]);
    const { value } = await cutReel({ script: 'x', seq: 50 }, { client, onReel: (r) => seen.push(r) });
    const counts = seen.map((r) => r.beats.length);
    expect(counts.filter((n) => n)).toEqual([...counts.filter((n) => n)].sort((a, b) => a - b));
    expect(new Set(counts).size).toBe(13);
    seen.forEach((r) => r.beats.forEach((b, i) => expect([b.id, b.imagePrompt, b.shows]).toEqual([value.reel.beats[i].id, value.reel.beats[i].imagePrompt, value.reel.beats[i].shows])));
    // named by id or by name, the cast of a beat is the same
    expect(value.reel.beats.every((b) => b.shows.join() === value.reel.characterAnchors[0].id)).toBe(true);
    expect(finished('thesis: x\nquestion: half')).toBe('thesis: x\n');
    expect(readCut('no')).toBeNull();
  });
  test('code puts right what it can: times out of reach, banned words, quotation marks', async () => {
    const { client } = answers([raw({ beats: raw().beats.map((b, i) => ({ ...b, ...(i === 2 ? { durationMs: 3300, imagePrompt: 'Cinematic, wide shot of an epic, empty field', captionText: '“Too high.”' } : {}) })) })]);
    const { value, off } = await cutReel({ script: 'x' }, { client });
    expect(value.reel.beats[2]).toMatchObject({ durationMs: 2800, imagePrompt: 'a farm yard. wide shot of an empty field', captionText: 'Too high.' });
    expect(off).toEqual([]);
  });
  test('one corrective ask, then the reason', async () => {
    const good = answers(['not json', raw()]);
    expect((await cutReel({ script: 'x' }, good)).value.reel.beats).toHaveLength(12);
    expect(good.calls).toHaveLength(2);
    const bad = answers(['no', 'no', raw()]);
    await expect(cutReel({ script: 'x' }, bad)).rejects.toThrow('failed the checks twice');
    expect(bad.calls).toHaveLength(2);
  });
  test('a turn that reaches outside the selection is asked once to stay inside it', async () => {
    const bay = bayOf();
    const at = (n) => bay.reel.beats[n - 1].id;
    const wrong = { editorNote: 'x', operations: [{ type: 'update_beat', beatId: at(5), patch: { motion: 'pan_right' } }], followupChips: [] };
    const { calls, client } = answers([wrong, { ...wrong, operations: [{ type: 'update_beat', beatId: at(2), patch: { motion: 'pan_right' } }] }]);
    const { value } = await editTurn({ bay, note: 'x', beatIds: [at(2)] }, { client });
    expect(calls[1].prompt).toContain('These beats are not selected: 05');
    expect(value.operations[0].beatId).toBe(at(2));
    expect(calls[0].prompt).toContain(`beat 2 (${at(2)})`);
  });
});

describe('the operations', () => {
  test('time, move, cut, sound, caption and order draw nothing and leave the other beats the same objects', () => {
    const bay = drawn(bayOf());
    [{ durationMs: 700 }, { motion: 'pan_right' }, { transitionIn: 'flash_white' }, { soundCue: 'riser' }, { captionText: 'Run.' }].forEach((fields) => {
      const out = patch(bay, 3, fields);
      expect(out.renders).toEqual([]);
      out.bay.reel.beats.forEach((b, i) => { if (i !== 2) expect(b).toBe(bay.reel.beats[i]); });
    });
    const ids = bay.reel.beats.map((b) => b.id).reverse();
    const turned = applyOperations(bay, [{ type: 'reorder_beats', orderedIds: ids }]);
    expect(turned.renders).toEqual([]);
    expect(turned.bay.reel.beats.map((b) => [b.id, b.order])).toEqual(ids.map((id, i) => [id, i + 1]));
  });
  test('tempo: a multiplier scales the beats not named, a named beat takes its own time', () => {
    const bay = bayOf();
    const out = applyOperations(bay, [{ type: 'update_tempo', multiplier: 0.5, beatDurations: { [bay.reel.beats[0].id]: 1500 } }]);
    expect(out.bay.reel.beats.map((b) => b.durationMs).slice(0, 6)).toEqual([1500, 900, 650, 450, 350, 300]);
    expect(out.pills).toEqual(['Tempo 0.5×']);
    expect(out.renders).toEqual([]);
  });
  test('a new prompt draws that beat alone, from its last still; the same prompt again starts from nothing', () => {
    const bay = drawn(bayOf());
    const { id } = bay.reel.beats[4];
    const out = patch(bay, 5, { imagePrompt: 'Close on a hand' });
    expect(out.renders).toEqual([{ id, version: bay.seq + 1, from: `${id}.png` }]);
    expect(out.bay.reel.beats[4]).toMatchObject({ status: 'queued', imageUrl: `${id}.png`, version: bay.seq + 1 });
    expect(patch(bay, 5, { imagePrompt: bay.reel.beats[4].imagePrompt }).pills).toEqual([]);
    expect(patch(bay, 5, {}, { regenerate: true }).renders[0].from).toBeNull();
  });
  test('a new idea alone is a new picture: its old description goes', () => {
    const out = patch(drawn(bayOf()), 5, { idea: 'Close: a wet button' });
    expect(out.renders).toHaveLength(1);
    expect(out.bay.reel.beats[4]).toMatchObject({ idea: 'Close: a wet button', imagePrompt: '', status: 'queued' });
  });
  test('a phase draws its beats only when asked to', () => {
    const bay = drawn(bayOf());
    const op = { type: 'update_phase', phaseId: bay.reel.colorArc[1].id, patch: { audioMood: 'hollow_air' } };
    expect(applyOperations(bay, [op]).renders).toEqual([]);
    expect(applyOperations(bay, [{ ...op, regeneratePhaseBeats: true }]).renders.map((r) => r.id)).toEqual(bay.reel.beats.slice(4, 8).map((b) => b.id));
  });
  test('beats added and removed in one answer land where the reel showed them', () => {
    const bay = bayOf();
    const beat = { ...raw().beats[3], phaseId: bay.reel.colorArc[0].id };
    const out = applyOperations(bay, [{ type: 'remove_beat', beatId: bay.reel.beats[1].id }, { type: 'add_beat', afterOrder: 2, beat: { ...beat, subtext: 'one' } }, { type: 'add_beat', afterOrder: 2, beat: { ...beat, subtext: 'two' } }]);
    expect(out.bay.reel.beats.slice(0, 4).map((b) => b.subtext)).toEqual(['why 1', 'one', 'two', 'why 3']);
    expect(out.renders).toHaveLength(2);
  });
  test('ids that are not there and fields that are not its own are refused', () => {
    const { reel } = bayOf();
    const id = reel.beats[0].id;
    expect(operationProblems(reel, [{ type: 'update_beat', beatId: 'nope', patch: {} }, { type: 'update_beat', beatId: id, patch: { imageUrl: 'x' } }, { type: 'dance' }]).length).toBe(3);
    expect(outsideSelection(reel, [{ type: 'update_tempo', multiplier: 0.8 }], { beatIds: [id] })).toHaveLength(11);
  });
  test('another format keeps the stills until they are drawn again for it', () => {
    const bay = drawn(bayOf());
    const wide = applyOperations(bay, [{ type: 'set_format', format: '16:9' }]);
    expect(wide.renders).toEqual([]);
    expect(applyOperations(wide.bay, [{ type: 'redraw_format' }]).renders).toHaveLength(12);
  });
});

describe('media and takes', () => {
  test('a late picture never lands on a newer version, and still reaches the take that asked for it', () => {
    const bay = bayOf();
    const beat = bay.reel.beats[0];
    const out = patch(bay, 1, { imagePrompt: 'Another picture' });
    const newer = addTake(out.bay, 'x');
    const late = landMedia(newer, beat, { status: 'ready', imageUrl: 'old.png' });
    expect(late.reel.beats[0].imageUrl).toBeUndefined();
    expect(late.takes[0].reel.beats[0].imageUrl).toBe('old.png');
    expect(landMedia(newer, out.renders[0], { status: 'ready', imageUrl: 'new.png' }).reel.beats[0].imageUrl).toBe('new.png');
  });
  test('a restored take has its structure, times, moods and media; versions never repeat after it', () => {
    const bay = landVoice(drawn(bayOf()), { id: bayOf().reel.beats[1].id, line: 'Hold on.' }, 'line.mp3');
    const moved = addTake(applyOperations(bay, [{ type: 'update_tempo', multiplier: 0.7 }, { type: 'remove_beat', beatId: bay.reel.beats[3].id }]).bay, 'faster');
    const back = restoreTake(moved, 't1');
    expect(back.reel).toEqual(bay.reel);
    expect(back.reel.beats[1].audioUrl).toBe('line.mp3');
    const again = patch(back, 1, { imagePrompt: 'third' });
    expect(again.renders[0].version).toBeGreaterThan(moved.seq);
  });
  test('hand edits to one beat in a row are one take', () => {
    let bay = bayOf();
    [700, 800, 900].forEach((durationMs) => { bay = addTake(patch(bay, 3, { durationMs }).bay, 'x', { merge: 'b' }); });
    expect(bay.takes).toHaveLength(2);
    expect(bay.takes[1].reel.beats[2].durationMs).toBe(900);
  });
  test('saved and read back it is the same, each script and beat written once', () => {
    let bay = drawn(bayOf());
    for (let i = 0; i < 5; i += 1) bay = addTake(patch(bay, 1, { durationMs: 1000 + i * 100 }).bay, 'x');
    const saved = JSON.parse(JSON.stringify(packBay(bay)));
    expect(saved.scripts).toHaveLength(1);
    expect(saved.beats).toHaveLength(12 + 5);
    expect(unpackBay(saved)).toEqual({ ...bay });
  });
  test('the later of two copies of a film keeps its teaser', () => {
    const a = { ...emptyStudio(), teaser: { at: 2 } };
    const b = { ...emptyStudio(), teaser: { at: 5 } };
    expect(mergeStudio(a, b).teaser.at).toBe(5);
    expect(mergeStudio(b, a).teaser.at).toBe(5);
    expect(mergeStudio(a, emptyStudio()).teaser.at).toBe(2);
  });
});

describe('the clock', () => {
  const line = timelineOf(bayOf().reel);
  test('beats follow each other to the ms, the ending card last, then the loop', () => {
    expect(line.total).toBe(totalMs(bayOf().reel));
    let at = { index: 0, offset: 0 };
    const entered = [0];
    for (let t = 0; t < line.total - 10; t += 10) { const n = advance(line, at, 10, true); if (n.cuts) entered.push(t + 10 - n.offset); at = n; }
    expect(entered).toEqual(line.segments.map((s) => s.start));
    expect(line.segments[at.index].id).toBe(ENDING);
    expect(advance(line, at, 10, true)).toMatchObject({ index: 0, offset: 0, ended: false });
    expect(advance(line, at, 10, false)).toMatchObject({ index: 12, ended: true });
  });
  test('an edit keeps the place: same beat, as far into it', () => {
    const bay = bayOf();
    const faster = timelineOf(patch(bay, 3, { durationMs: 650 }).bay.reel);
    expect(keepPlace(line, faster, { index: 2, offset: 650 })).toEqual({ index: 2, offset: 325 });
    const without = timelineOf(applyOperations(bay, [{ type: 'remove_beat', beatId: bay.reel.beats[0].id }]).bay.reel);
    expect(keepPlace(line, without, { index: 2, offset: 100 })).toEqual({ index: 1, offset: 100 });
  });
  test('the gallery holds every beat once, in order, fast neighbours side by side', () => {
    const { reel } = bayOf();
    const rows = galleryOf(reel).flatMap((x) => x.rows);
    expect(rows.flatMap((r) => r.beats.map((b) => b.order))).toEqual(reel.beats.map((b) => b.order));
    expect(rows.filter((r) => r.size === 'pair').map((r) => r.beats.map((b) => b.order))).toEqual([[5, 6]]);
    expect(rows.find((r) => r.beats[0].role === 'silence_hold').size).toBe('small');
  });
});

// Just enough of Web Audio to count what is started and what is stopped.
const fakeAudio = () => {
  const made = [];
  const param = () => ({ value: 0, cancelScheduledValues() {}, setTargetAtTime(v) { this.target = v; }, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} });
  const node = () => ({ gain: param(), frequency: param(), Q: param(), detune: param(), connect() {}, disconnect() {} });
  const source = () => { const s = { ...node(), start() { s.on = true; }, stop(at) { s.ends = at ?? 0; } }; made.push(s); return s; };
  class Context {
    constructor() { this.currentTime = 0; this.sampleRate = 100; this.state = 'running'; Context.last = this; }
    createGain() { return node(); } createBiquadFilter() { return node(); } createDynamicsCompressor() { return node(); } createOscillator() { return source(); } createBufferSource() { return source(); }
    createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
    resume() { this.state = 'running'; } suspend() { this.state = 'suspended'; } close() { this.state = 'closed'; }
  }
  // time passes: what was told to stop by now ends
  const pass = (t) => { Context.last.currentTime = t; made.filter((s) => s.on && s.ends !== undefined && s.ends <= t).forEach((s) => { s.on = false; s.onended?.(); }); };
  return { Context, made, pass };
};
describe('the sound', () => {
  test('a spoken line is brought to speaking level, without the silence around it', () => {
    const line = (level) => Float32Array.from({ length: 4000 }, (_, i) => (i >= 1000 && i < 3000 ? Math.sin(i) * level : 0));
    const [faint, loud] = [voiceIn(line(0.02), 1000), voiceIn(line(0.9), 1000)];
    [faint, loud].forEach((v) => { expect(v.from).toBeCloseTo(0.96); expect(v.until).toBeCloseTo(3.04); });
    expect(faint.gain * 0.02).toBeCloseTo(loud.gain * 0.9, 1);
    expect(faint.gain).toBeGreaterThan(10);
    expect(voiceIn(new Float32Array(100), 1000)).toEqual({ from: 0, until: 0, gain: 1 });
  });
  test('nothing is made before a gesture; one bed runs under a phase; cues end by themselves', () => {
    const { Context, made, pass } = fakeAudio();
    const s = createSound(Context);
    s.enter({ mood: 'warm_pulse', cue: 'sub_hit', ms: 1000 });
    expect(made).toHaveLength(0);
    s.unlock(); s.play();
    s.enter({ mood: 'warm_pulse', cue: 'sub_hit', ms: 1000 });
    const bed = 4;
    expect(s.sounding()).toBeGreaterThan(bed);
    pass(3);
    expect(s.sounding()).toBe(bed);
    ['riser', 'heartbeat', 'sharp_tick', 'drone_shift', 'silence_drop', 'none'].forEach((cue, i) => { s.enter({ mood: 'warm_pulse', cue, ms: 1500 }); pass(10 + i * 5); expect(s.sounding()).toBe(bed); });
    s.enter({ mood: 'raw_impact', cue: 'none', ms: 500 });
    pass(100);
    expect(s.sounding()).toBe(5);
    s.enter({ mood: '', cue: 'none', ms: 500 });
    pass(200);
    expect(s.sounding()).toBe(0);
  });
  test('a soundtrack stands for bed and cues, goes on through the cuts, and starts again where a seek lands', async () => {
    const { Context, made, pass } = fakeAudio();
    const real = global.fetch;
    global.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
    try {
      const s = createSound(Context);
      s.unlock(); s.play();
      const data = Float32Array.from({ length: 2000 }, () => 0.01);
      Context.last.decodeAudioData = async () => ({ duration: 20, sampleRate: 100, numberOfChannels: 1, getChannelData: () => data });
      const started = [];
      const make = Context.last.createBufferSource.bind(Context.last);
      Context.last.createBufferSource = () => { const x = make(); const start = x.start.bind(x); x.start = (when, from) => { started.push(from); start(); }; return x; };
      await s.enter({ mood: 'warm_pulse', cue: 'sub_hit', ms: 1000, score: 'a.mp3', at: 0 });
      pass(1);
      await s.enter({ mood: 'warm_pulse', cue: 'riser', ms: 1000, score: 'a.mp3', at: 1000 });
      expect(started).toEqual([0]);
      expect(made).toHaveLength(1);
      s.flush();
      await s.enter({ cue: 'sub_hit', ms: 1000, score: 'a.mp3', at: 5000 });
      expect(started).toEqual([0, 5]);
    } finally { global.fetch = real; }
  });
  test('a seek drops the cues in flight, a pause stops the clock, and closing leaves nothing', () => {
    jest.useFakeTimers();
    const { Context, pass } = fakeAudio();
    const s = createSound(Context);
    s.unlock(); s.play();
    s.enter({ mood: 'hollow_air', cue: 'riser', ms: 2800 });
    const all = s.sounding();
    s.flush();
    pass(0.5);
    expect(s.sounding()).toBe(all - 2);
    s.pause();
    jest.advanceTimersByTime(100);
    expect(Context.last.state).toBe('suspended');
    s.dispose();
    expect(s.sounding()).toBe(0);
    expect(Context.last.state).toBe('closed');
    jest.useRealTimers();
  });
});

const mount = async (el) => {
  const box = document.createElement('div');
  document.body.appendChild(box);
  const root = createRoot(box);
  await act(async () => { root.render(el); });
  return { box, root };
};
const write = async (area, text) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(area), 'value').set.call(area, text);
  area.dispatchEvent(new Event('input', { bubbles: true }));
});
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('into the film', () => {
  test('a plate the film has is not offered; one that would take the place of another waits to be switched on', () => {
    const { reel } = drawn(bayOf());
    reel.characterAnchors[0].imageUrl = 'mia.png';
    const mia = (plates) => itemsOf(reel, plates).find((x) => x.kind === 'character');
    expect(mia({})).toMatchObject({ name: 'Mia', url: 'mia.png', on: true, status: 'ready' });
    expect(mia({ mia: 'mia.png' })).toBeUndefined();
    expect(mia({ MIA: 'older.png' })).toMatchObject({ on: false, replaces: 'older.png' });
  });
});

describe('how a beat moves', () => {
  const shaken = (more) => ({ id: 'b1', motion: 'handheld_drift', durationMs: 1500, ...more });
  const reach = (beat) => Math.max(...Array.from({ length: 76 }, (_, i) => Math.abs(moveAt(beat, i / 75).x)));
  test('every beat has a path of its own, the same each time, as hard as the planner says', () => {
    const all = Array.from({ length: 40 }, (_, i) => JSON.stringify(motionOf(shaken({ id: `b${i}` }))));
    expect(new Set(all).size).toBe(40);
    expect(motionOf(shaken({}))).toEqual(motionOf(shaken({})));
    ['b1', 'b2', 'b3'].forEach((id) => { expect(reach(shaken({ id, force: 5 }))).toBeGreaterThan(2 * reach(shaken({ id, force: 3 }))); expect(reach(shaken({ id, force: 3 }))).toBeGreaterThan(reach(shaken({ id, force: 1 }))); });
    // a longer beat is held longer, not shaken slower
    expect(motionOf(shaken({ durationMs: 3000 })).frames.length).toBeGreaterThan(1.9 * motionOf(shaken({})).frames.length);
  });
  test('the force is read from the move, and kept within reach', () => {
    expect(moveIn('handheld_drift 4')).toEqual({ motion: 'handheld_drift', force: 4 });
    expect(moveIn('pan_left 9')).toEqual({ motion: 'pan_left', force: 5 });
    expect(moveIn('pan_left')).toEqual({ motion: 'pan_left' });
    const { bay } = patch(bayOf(), 3, { motion: 'handheld_drift 5' });
    expect(bay.reel.beats[2]).toMatchObject({ motion: 'handheld_drift', force: 5 });
    expect(readRows('beat: 1 | snap_zoom 2 | 900', ['motion', 'durationMs']).get(1).motion).toBe('snap_zoom 2');
  });
});

describe('the soundtrack of a reel', () => {
  test('it stands while the beats are timed as it was made for, in every take that is timed so', () => {
    const bay = addTake(bayOf(), 'one');
    const key = scoreKey(bay.reel);
    const scored = landScore(bay, key, { url: 'a.mp3', words: 'oud' });
    expect([scoreOf(scored.reel).url, scoreOf(scored.takes[0].reel).url]).toEqual(['a.mp3', 'a.mp3']);
    expect(scoreOf(patch(scored, 3, { captionText: 'Run.' }).bay.reel).url).toBe('a.mp3');
    expect(scoreOf(patch(scored, 3, { durationMs: 650 }).bay.reel)).toBeNull();
    expect(scoreOf(unpackBay(JSON.parse(JSON.stringify(packBay(scored)))).reel).url).toBe('a.mp3');
  });
});

describe('the teaser as a video', () => {
  test('a frame of the file stands where the stage has it at that moment', () => {
    MOTIONS.forEach((motion) => [1, 3, 5].forEach((force) => ['b1', 'b27'].forEach((id) => {
      const beat = { id, motion, force, durationMs: 1400 };
      const { frames } = motionOf(beat);
      [[0, frames[0]], [1, frames[frames.length - 1]]].forEach(([p, f]) => { const { scale, x, y, turn } = moveAt(beat, p); expect(f.transform).toBe(`translate3d(${x}%, ${y}%, 0) scale(${scale}) rotate(${turn}deg)`); });
      // no edge of the picture ever shows, in either format
      for (let p = 0; p <= 1; p += 0.02) [[16, 9], [9, 16]].forEach(([w, h]) => {
        const { scale, x, y, turn } = moveAt(beat, p);
        const a = (Math.abs(turn) * Math.PI) / 180;
        [[w, h, x], [h, w, y]].forEach(([side, other, by]) => expect(side * scale + 1e-6).toBeGreaterThanOrEqual(side * Math.cos(a) + other * Math.sin(a) + (2 * Math.abs(by) * side) / 100));
      });
    })));
    expect(arrivalAt('hard_cut', 0)).toEqual({ x: 0, blur: 0, opacity: 1, veil: null });
    expect(arrivalAt('cut_to_black', 100).veil).toEqual({ color: '#000', opacity: 1 });
    expect(arrivalAt('cross_dissolve', 0).opacity).toBe(0);
    expect(arrivalAt('whip_blur', 120).x).toBeLessThan(11);
    Object.entries(TRANSITION).filter(([, a]) => a).forEach(([k, a]) => expect(arrivalAt(k, a.ms)).toEqual({ x: 0, blur: 0, opacity: 1, veil: null }));
    const line = timelineOf(bayOf().reel);
    expect(segmentAt(line, 0)).toMatchObject({ before: null, offset: 0 });
    const third = line.segments[2];
    expect(segmentAt(line, third.start + 10)).toEqual({ segment: third, before: line.segments[1], offset: 10 });
    expect([sizeOf('9:16'), sizeOf('16:9')]).toEqual([[1080, 1920], [1920, 1080]]);
  });
  test('words break into even lines, in any script, and the sound is a stereo WAV', () => {
    const wide = (t) => t.length * 10;
    expect(wrapped('Let go?', 200, wide)).toEqual(['Let go?']);
    const lines = wrapped('the only thing the storm cannot take', 200, wide);
    expect(lines.join(' ')).toBe('the only thing the storm cannot take');
    expect(lines).toHaveLength(2);
    expect(Math.abs(lines[0].length - lines[1].length)).toBeLessThan(6);
    expect(wrapped('风筝是风暴带不走的东西', 60, wide)).toEqual(['风筝是风暴带', '不走的东西']);
    const wav = wavOf({ length: 2, sampleRate: 48000, numberOfChannels: 2, getChannelData: (c) => (c ? [0, -2] : [1, 0]) });
    expect(wav).toHaveLength(52);
    expect([...new Int16Array(wav.buffer, 44)]).toEqual([32767, 0, 0, -32767]);
  });
});

describe('the edit bay', () => {
  const bays = [];
  afterEach(async () => { await act(async () => { bays.splice(0).forEach((r) => r.unmount()); }); document.body.innerHTML = ''; });
  // A film with its own planner and picture model, whose pictures land when told to.
  const open = async ({ saved = null, answers = [], narrow = false, plates = {}, places = [] } = {}) => {
    const pictures = [];
    const anchors = [];
    const spoken = [];
    const scored = [];
    const asks = [];
    const described = [];
    const saves = [];
    const used = [];
    const placed = [];
    const empty = [];
    const downloads = [];
    const client = {
      reason: async (x) => {
        if (/^You compose the sound of one film teaser/.test(x.systemPrompt)) { scored.push(x); return { content: `score ${scored.length}` }; }
        const beats = /only these: (.*)$/.exec(x.prompt)?.[1].split(', ');
        if (beats) { described.push(beats); return { content: JSON.stringify({ beats: beats.map((id) => ({ id, imagePrompt: `full ${id}`, shows: ['c4', 'nobody'] })) }) }; }
        if (/^place: NAME \| NUMBER \| WORDS$/m.test(x.systemPrompt)) { placed.push(x); const n = /^(\d+) \| /m.exec(x.prompt)[1]; return { content: `place: Farm yard | ${n} | Wide shot: a farm yard at noon\nplace: Hill | ${n} | Wide shot: a bare hill` }; }
        asks.push(x); const a = answers.shift(); if (a instanceof Error) throw a; return { content: typeof a === 'string' ? a : JSON.stringify(typeof a === 'function' ? a(hold.t) : a) }; },
      // an answer given as a function of `piece` is written as the test says
      reasonLive: async (x, onText) => {
        asks.push(x);
        const next = answers.shift();
        if (next instanceof Error) throw next;
        if (typeof next === 'string') { for (let i = 30; i < next.length; i += 30) onText(next.slice(0, i)); onText(next); return { content: next }; }
        if (typeof next !== 'function') { onText(written(next)); return { content: written(next) }; }
        return next({ onText, signal: x.signal });
      },
      generateImage: async (x) => (/(A plain reference picture)/.test(x.prompt) ? (anchors.push(x), { cacheUrl: 'mia.png' }) : /^Image 1 is a still from this film/.test(x.prompt) ? (empty.push(x), { cacheUrl: `empty${empty.length}.png` }) : new Promise((res, rej) => pictures.push({ ...x, land: (url) => act(async () => { res({ cacheUrl: url }); }), fail: (m) => act(async () => { rej(new Error(m)); }) }))),
      generateSpeech: async (x) => { if (/^score /.test(x.text)) return { url: `${x.text.replace(' ', '')}.mp3` }; spoken.push(x); return { url: 'line.mp3' }; },
    };
    const hold = {};
    const Bay = () => {
      const [script, setScript] = React.useState('EXT. FARM\nMia runs.');
      const [look, setLook] = React.useState({});
      hold.t = useTeaser({ id: 'film-1', saved, loaded: true, client, plates, places, save: async (id, b) => { saves.push(b); }, saveScript: async (s) => setScript(s), use: async (x) => { used.push(x); if (x.style) setLook({ medium: x.medium, style: x.style }); }, render: async (x) => { x.onProgress(0.5); return { url: 'teaser.mp4', seconds: 18.6, width: 1080, height: 1920 }; }, download: async (url, name) => { downloads.push([url, name]); } });
      return <div className="studio"><TeaserView teaser={hold.t} film={look} onLook={async (x) => setLook(x)} kept={script} onSave={async (s) => setScript(s)} narrow={narrow} />{hold.t.bay.reel && !narrow && <AgentRail teaser={hold.t} />}</div>;
    };
    const { box, root } = await mount(<Bay />);
    bays.push(root);
    const button = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent === text || b.getAttribute('aria-label') === text);
    const cutIt = () => act(async () => { document.querySelector('[data-cut]').click(); });
    const press = (text) => act(async () => { button(text).click(); });
    return { box, hold, cutIt, scored, anchors, pictures, spoken, asks, described, saves, used, downloads, placed, empty, press, button };
  };
  const saved = () => ({ ...JSON.parse(JSON.stringify(packBay(drawn(bayOf())))), at: 5 });

  test('every teaser gets a soundtrack written for its own beats, told the ones before it; retimed, it gets another', async () => {
    const { hold, scored, button } = await open({ saved: saved() });
    const { reel } = hold.t.bay;
    expect(scored).toHaveLength(0);
    await act(async () => { await hold.t.newScore(); });
    expect(scoreOf(hold.t.bay.reel)).toMatchObject({ words: 'score 1', url: 'score1.mp3' });
    expect(scored[0].prompt).toContain(`${reel.beats[1].subtext} | ${reel.beats[1].imagePrompt}`);
    expect(scored[0].prompt).toMatch(/other soundtracks:\n-\s*$/);
    expect(button('New soundtrack')).toBeTruthy();
    jest.useFakeTimers();
    await act(async () => { hold.t.change([{ type: 'update_beat', beatId: reel.beats[2].id, patch: { captionText: 'Go.' } }]); jest.advanceTimersByTime(4000); });
    expect(scored).toHaveLength(1);
    await act(async () => { hold.t.change([{ type: 'update_beat', beatId: reel.beats[2].id, patch: { durationMs: 700 } }]); });
    expect(scoreOf(hold.t.bay.reel)).toBeNull();
    await act(async () => { jest.advanceTimersByTime(4000); });
    jest.useRealTimers();
    await tick();
    expect(scored).toHaveLength(2);
    expect(scored[1].prompt).toContain('- score 1');
    expect(scoreOf(hold.t.bay.reel).words).toBe('score 2');
  });
  test('a script becomes a reel while it is written: the edit bay opens at once, each beat is drawn as it comes, and it plays from the third picture', async () => {
    const text = inLines(raw({ beats: raw().beats.map((b) => ({ ...b, shows: ['a'] })) }));
    const upTo = (words) => text.slice(0, text.indexOf(words));
    let write;
    let end;
    const { box, cutIt, anchors, pictures, described, saves, press, hold } = await open({ answers: [({ onText }) => { write = (t) => act(async () => { onText(t); }); return new Promise((r) => { end = () => act(async () => { onText(text); r({ content: text }); }); }); }] });
    await cutIt();
    const row = (label) => box.querySelector(`[data-making="${label}"]`)?.dataset.state;
    expect([row('Read the script'), row('Cut the beats'), row('Draw the pictures')]).toEqual(['now', 'next', 'next']);
    await write(upTo('anchor:'));
    expect(box.querySelector('[data-thesis]').textContent).toBe('A kite is the only thing the storm cannot take.');
    expect([row('Read the script'), row('Choose the colours')]).toEqual(['done', 'now']);
    await write(upTo('why 3'));
    expect(box.querySelectorAll('[data-beat]')).toHaveLength(2);
    // who comes back is drawn once, and goes with every beat that shows them
    expect(anchors).toHaveLength(1);
    expect(pictures).toHaveLength(2);
    expect(pictures[0].referenceImages).toEqual(['mia.png']);
    expect(pictures[0].prompt).toContain('Image 1 is what this looks like: nine, all elbows');
    expect(pictures[0].later).toBe(true);
    await pictures[0].land('p0.png');
    await pictures[1].land('p1.png');
    expect(box.querySelector('[data-stage]')).toBeNull();
    // nothing half made is kept
    expect(hold.t.bay.takes).toHaveLength(0);
    await end();
    expect(pictures).toHaveLength(12);
    await pictures[3].land('p3.png');
    // it plays what can be seen
    expect(box.querySelector('[data-stage]').dataset.stage).toBe(hold.t.bay.reel.beats[0].id);
    expect(box.querySelectorAll('[data-bar]')).toHaveLength(3);
    expect(box.querySelector('[data-left]').textContent).toBe('Pictures: 3 of 12');
    await pictures[2].fail('The picture was refused. Request id: 0217abc');
    expect(box.querySelectorAll('[data-strip] [data-retry]')).toHaveLength(1);
    await act(async () => { box.querySelector(`[data-bar="${hold.t.bay.reel.beats[2].id}"]`).click(); });
    expect(box.querySelector('[data-unmade] span').textContent).toBe('Beat 3: The picture was refused.');
    await act(async () => { box.querySelector('[data-stage] [data-retry]').click(); });
    expect(box.querySelector('[data-retry]')).toBeNull();
    for (let i = 4; i < 13; i += 1) await pictures[i].land(`p${i}.png`);
    expect(hold.t.bay.reel.beats.every((b) => b.status === 'ready')).toBe(true);
    expect([pictures.length, anchors.length, described.length]).toEqual([13, 1, 0]);
    expect(hold.t.bay.takes.map((k) => k.label)).toEqual(['Take 1']);
    expect(box.querySelectorAll('[data-bar]')).toHaveLength(13);
    expect(saves).toHaveLength(0);
  });
  test('a cut that is stopped or fails halfway leaves the reel that was there', async () => {
    const text = inLines(raw());
    const half = ({ onText, signal }) => new Promise((_, no) => { onText(text.slice(0, text.indexOf('why 4'))); signal.addEventListener('abort', () => no(Object.assign(new Error('stopped'), { name: 'AbortError' }))); });
    const { box, press, hold } = await open({ saved: saved(), answers: [half, async ({ onText }) => { onText(text.slice(0, text.indexOf('why 4'))); throw new Error('The answer stopped before its end.'); }] });
    const { reel } = hold.t.bay;
    const cut = () => act(async () => { hold.t.generate({ script: 'EXT. SEA', format: '16:9' }); });
    await cut();
    expect(hold.t.bay.reel.beats).toHaveLength(3);
    await press('Stop');
    expect(hold.t.bay.reel).toBe(reel);
    expect(hold.t.problem).toBe('');
    await cut();
    await tick();
    expect(hold.t.bay.reel).toBe(reel);
    expect(box.textContent).toContain('No new teaser: The answer stopped before its end.');
  });
  // Three directions as the planner writes them, and the beats one of them writes.
  const HUES = [['#0a1f3a', '#1a4fa8', '#c2d9f0'], ['#111111', '#777777', '#eeeeee'], ['#3c0d52', '#a03cc8', '#f0c8ff']];
  const planned = (looks) => ['direction: Late sun\nlight: low side sun\nlens: normal lens\ntexture: clean\nsound: fast', ...['Cold water', 'Ash', 'Violet hour'].map((name, d) => [
    `direction: ${name}`, `line: line ${d}`,
    ...(looks.includes('character') ? [`character: cast ${d}`, `person: girl ${d} | red coat | plaits`] : []),
    ...(looks.includes('light') ? [`light: light ${d}.`, ...PALETTES.map((_, i) => `phase: L${d}${i} | ${[...HUES[d].slice(i), ...HUES[d].slice(0, i)].join(' ')} | lamp ${d}${i}`)] : []),
    ...(looks.includes('lens') ? [`lens: lens ${d}.`] : []),
    ...(looks.includes('texture') ? [`texture: grain ${d}.`] : []),
    ...(looks.includes('sound') ? [`sound: sound ${d}`, 'moods: hollow_air, raw_impact, warm_pulse'] : []),
  ].join('\n'))].join('\n\n');
  const rows = (fn) => MS.map((_, i) => `beat: ${[i + 1, ...fn(i)].map((x) => (Array.isArray(x) ? x.join(' ') : x) || '-').join(' | ')}`).join('\n');
  // the same with Mia's picture made
  const cast2 = () => { const b = unpackBay(cast()); const on = (r) => ({ ...r, characterAnchors: r.characterAnchors.map((a) => ({ ...a, imageUrl: 'mia.png' })) }); return { ...b, reel: on(b.reel), takes: b.takes.map((k) => ({ ...k, reel: on(k.reel) })) }; };
  const byKey = (hold, key) => stripsOf(hold.t.bay).find((x) => x.key === key).reel;
  const cast = () => { const b = drawn(bayOf({ beats: raw().beats.map((x) => ({ ...x, shows: ['a'] })) })); return { ...JSON.parse(JSON.stringify(packBay(b))), at: 5 }; };

  test('three directions beside the first: the same beats, key pictures only, the rest when one is opened, at the same moment', async () => {
    const looks = ['light', 'lens', 'texture', 'sound'];
    const words = rows((i) => ['Far off', 'a field', `Long lens ${i + 1}`, i ? [] : ['c4'], 'static_hold', 1000 + i * 70, 'hard_cut', i ? 'heartbeat' : 'sub_hit']);
    const { box, hold, pictures, asks, used, placed, empty, press } = await open({ saved: cast(), plates: { Hill: 'hill.png' }, places: ['Hill'], answers: [planned(looks), words, words, words] });
    const first = hold.t.bay.reel;
    await act(async () => { await hold.t.vary(looks); });
    await tick();
    expect(asks).toHaveLength(4);
    expect(asks[0].systemPrompt).toContain('- lens:');
    expect(asks[0].systemPrompt).not.toContain('- character:');
    expect(stripsOf(hold.t.bay).map((x) => [x.key, x.reel.direction.name])).toEqual([['A', 'Late sun'], ['B', 'Cold water'], ['C', 'Ash'], ['D', 'Violet hour']]);
    expect(hold.t.bay.reel.beats).toBe(first.beats);
    const b = byKey(hold, 'B');
    expect(b.beats.map(twinOf)).toEqual(first.beats.map((x) => x.id));
    expect(b.beats.map((x) => x.captionText)).toEqual(first.beats.map((x) => x.captionText));
    expect([b.beats[1].durationMs, b.beats[1].soundCue, b.colorArc[0].audioMood, b.colorArc[0].label]).toEqual([1070, 'heartbeat', 'hollow_air', 'L00']);
    expect(pictures).toHaveLength(12);
    expect(pictures.filter((p) => p.prompt.includes('Far off: a field. Long lens 1\n') && p.prompt.includes('named above: lens 0.') && p.prompt.startsWith('Live action. grain 0.'))).toHaveLength(1);
    expect([...box.querySelectorAll('[data-direction]')].map((x) => x.dataset.direction)).toEqual(['B', 'C', 'D']);
    for (const p of pictures.slice(0, 12)) await p.land(`${p.prompt.length}-${Math.random()}.png`);
    // each stands beside the stage at its moment, or at the last one before it that is drawn
    await act(async () => { box.querySelectorAll('[data-beat]')[5].click(); });
    const drawnB = byKey(hold, 'B').beats.filter((x) => x.imageUrl);
    expect(box.querySelector('[data-direction="B"]').dataset.twin).toBe(drawnB.filter((x) => x.order <= 6).pop().id);
    expect(drawnB).toHaveLength(4);
    // it opens where the first one was
    await act(async () => { box.querySelectorAll('[data-beat]')[5].click(); });
    await act(async () => { box.querySelector('[data-direction="B"]').click(); });
    expect(hold.t.bay.reel.direction.key).toBe('B');
    expect(pictures).toHaveLength(12 + 12 - 4);
    expect(box.querySelectorAll('[data-beat]')).toHaveLength(12);
    // back again: nothing is drawn twice
    await act(async () => { box.querySelector('[data-direction="A"]').click(); });
    await act(async () => { box.querySelector('[data-direction="B"]').click(); });
    expect(pictures).toHaveLength(20);
    // two directions swap seats: the ones that stay beside show the same moment all along, never another
    const still = [...box.querySelectorAll('[data-direction]')].slice(1).map((x) => x.dataset.direction);
    const flashes = [];
    const watch = new MutationObserver((all) => all.forEach((m) => flashes.push(m.target.dataset.twin)));
    [...box.querySelectorAll('[data-direction]')].slice(1).forEach((x) => watch.observe(x, { attributes: true, attributeFilter: ['data-twin'] }));
    const onStage = hold.t.bay.takeId;
    await act(async () => { box.querySelector('[data-direction]').click(); });
    watch.takeRecords().forEach((m) => flashes.push(m.target.dataset.twin));
    expect(flashes).toEqual([]);
    expect([...box.querySelectorAll('[data-direction]')].slice(1).map((x) => x.dataset.direction)).toEqual(still);
    await act(async () => { hold.t.open(onStage); });
    watch.disconnect();
    // what it brings into the film is seen first: who and what comes back, each place empty, its key pictures
    await press('Use B in the film');
    await tick();
    const item = (name) => [...document.querySelectorAll('[data-item] button')].find((x) => x.getAttribute('aria-label') === name);
    expect(placed[0].systemPrompt).toContain('A place the film has already keeps the name it has there: Hill');
    expect(placed[0].systemPrompt).not.toMatch(/\{\w+\}/);
    expect(empty.map((x) => [x.referenceImages, /a farm yard at noon/.test(x.prompt)])).toEqual([[[hold.t.bay.reel.beats.find((b) => b.imageUrl).imageUrl], true]]);
    expect(item('Hill')).toBeUndefined();
    expect(hold.t.carry.items.filter((x) => x.kind === 'picture' && x.on)).toHaveLength(4);
    await act(async () => { item('B · Beat 1').click(); });
    await press('Use in the film');
    expect(used).toHaveLength(1);
    expect(used[0].style).toBe(hold.t.carry.style);
    expect(used[0].items.map((x) => x.kind).sort()).toEqual(['character', 'location', 'picture', 'picture', 'picture']);
    expect(used[0].items.find((x) => x.kind === 'location')).toMatchObject({ name: 'Farm yard', url: 'empty1.png' });
    expect(box.querySelector('[data-into-film]').getAttribute('aria-pressed')).toBe('true');
    // opened again it is as it was left: nothing is looked for or drawn twice
    await press('Use B in the film');
    expect([hold.t.carry.open, placed.length, empty.length]).toEqual([true, 1, 1]);
    await act(async () => { hold.t.closeCarry(); });
    // opened from the list of takes it is drawn to the end just the same
    await act(async () => { hold.t.restore(stripsOf(hold.t.bay)[2].takeId); });
    expect(hold.t.bay.reel.direction.key).toBe('C');
    expect(pictures).toHaveLength(28);
  }, 20000);
  test('with only the light varied each picture starts from the same framing; with only the sound no picture is made', async () => {
    const light = await open({ saved: cast(), answers: [planned(['light'])] });
    await act(async () => { await light.hold.t.vary(['light']); });
    await tick();
    expect(light.asks).toHaveLength(1);
    expect(light.pictures).toHaveLength(12);
    const ids = keyBeats(light.hold.t.bay.reel);
    expect(light.pictures.slice(0, 4).map((p) => p.referenceImages)).toEqual(ids.map((id) => [`${id}.png`]));
    expect(light.pictures[0].prompt).toContain('Image 1 is this same moment');
    const sound = await open({ saved: cast(), answers: [planned(['sound']), ...[0, 1, 2].map(() => rows((i) => [1000 + i * 70, 'hard_cut', 'none']))] });
    await act(async () => { await sound.hold.t.vary(['sound']); });
    await tick();
    expect(sound.pictures).toHaveLength(0);
    await act(async () => { sound.hold.t.open(stripsOf(sound.hold.t.bay)[1].takeId); });
    expect(sound.hold.t.bay.reel.beats.every((x, i) => x.status === 'ready' && x.imageUrl === byKey(sound.hold, 'A').beats[i].imageUrl)).toBe(true);
    expect(sound.pictures).toHaveLength(0);
  });
  test('the medium and the look the director sets hold from the first picture', async () => {
    const { box, asks, anchors, pictures, hold, button } = await open({ answers: [inLines(raw({ medium: 'Drawn', made: 'felt and wire, thumb prints' }))] });
    const area = box.querySelector('textarea[aria-label="Look"]');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, 'dusty pastels'); area.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { box.querySelector('[data-look-fields] .arco-select-view').click(); });
    await act(async () => { [...document.querySelectorAll('.arco-select-option')].find((x) => x.textContent === 'Stop-motion').click(); });
    await act(async () => { document.querySelector('[data-cut]').click(); });
    await tick();
    expect(asks[0].prompt).toContain('The medium: Stop-motion\n\nThe look: dusty pastels');
    expect(asks[0].systemPrompt).toContain(MEDIA.join(', '));
    expect(hold.t.bay.reel).toMatchObject({ medium: 'Stop-motion', made: 'felt and wire, thumb prints', look: 'dusty pastels' });
    [...anchors, ...pictures].forEach((p) => expect(p.prompt).toMatch(/^Stop-motion\. felt and wire, thumb prints\n/));
    [...asks.flatMap((x) => [x.prompt, x.systemPrompt]), ...[...anchors, ...pictures].map((x) => x.prompt)].forEach((t) => expect(t).not.toMatch(/\{(medium|made|look|media|shape)\}|undefined/));
  });
  test('the same teaser in another medium stands beside the first: beats, times and captions stay, people and pictures are made anew from theirs', async () => {
    const look = { name: 'Clay', line: 'smaller and closer' };
    const answer = (n) => [`direction: ${look.name}`, `line: ${look.line}`, 'texture: clay, thumb prints', 'light: lamps', ...PALETTES.slice(0, n).map((x, i) => `phase: P${i} | ${x.join(' ')} | lamp ${i}`)].join('\n');
    const { hold, asks, anchors, pictures, button } = await open({ saved: { ...packBay(cast2()), at: 5 }, plates: { Mia: 'film.png' }, answers: [answer(3), new Error('Too many requests')] });
    const before = hold.t.bay.reel;
    await act(async () => { await hold.t.remake({ medium: 'Stop-motion', look: 'warm' }); });
    await tick();
    const [a, b] = [byKey(hold, 'A'), byKey(hold, 'B')];
    expect(asks[0].prompt).toContain('The medium now: Stop-motion\n\nThe look now: warm');
    expect([a.direction.name, b.direction.name, hold.t.bay.reel.direction.key]).toEqual(['Live action', 'Clay', 'B']);
    expect(a.beats.map((x) => x.imageUrl)).toEqual(before.beats.map((x) => x.imageUrl));
    const kept = ({ durationMs, captionText, imagePrompt, motion }) => ({ durationMs, captionText, imagePrompt, motion });
    expect(b.beats.map(kept)).toEqual(before.beats.map(kept));
    // the film's own plate is in another medium
    expect(b.characterAnchors[0].from).toBe('mia.png');
    expect(anchors).toHaveLength(1);
    expect(anchors[0].referenceImages).toEqual(['mia.png']);
    expect(anchors[0].prompt).toMatch(/^Image 1 is nine, all elbows[\s\S]*Stop-motion\. clay, thumb prints/);
    expect(pictures).toHaveLength(12);
    pictures.forEach((p) => { expect(p.referenceImages).toEqual(['mia.png']); expect(p.prompt).toMatch(/^Stop-motion\. clay, thumb prints\n[\s\S]*Image 1 is what this looks like/); });
    // a plan that fails says so and changes nothing
    await act(async () => { await hold.t.remake({ medium: 'Anime' }); });
    expect(stripsOf(hold.t.bay)).toHaveLength(2);
    expect(document.body.textContent).toContain('Not redrawn: Too many requests');
    expect(button('Use B in the film')).toBeDefined();
  });
  test('looks put together from two media take the medium of the texture', () => {
    const first = asFirst({ ...cast2(), seq: 200 }, { set: 's' }, addTake);
    const plan = { name: 'Clay', line: '', texture: 'clay', light: 'lamps', phases: first.reel.colorArc.map((p) => ({ label: p.label, paletteHex: p.paletteHex, lightingQuality: 'lamp' })) };
    const made = remadeReel(first.reel, plan, { key: 'B', seq: first.seq, medium: 'Stop-motion', look: '' });
    const bay = addBeside({ ...first, seq: made.seq }, made.reel, 'B');
    const texture = mixedReel(bay, { name: 'Mix', picks: { texture: 'B' } }).reel;
    expect(texture).toMatchObject({ medium: 'Stop-motion', made: 'clay', direction: { same: false, frames: '' } });
    expect(texture.characterAnchors[0]).toMatchObject({ from: 'mia.png' });
    expect(texture.characterAnchors[0].imageUrl).toBeUndefined();
    const sound = mixedReel(bay, { name: 'Mix', picks: { sound: 'B' } }).reel;
    expect(sound.direction).toMatchObject({ same: true });
    expect(mediumOf(sound)).toBe('Live action');
  });
  test('pictures dropped on the look are read into words that can be changed', async () => {
    const read = jest.fn(async () => ({ medium: 'Anime', look: 'thick ink line' }));
    const set = jest.fn();
    const { box, root } = await mount(<LookFields medium="" style="Dusty." onChange={set} read={read} />);
    bays.push(root);
    const drop = async () => { const e = new Event('drop', { bubbles: true }); e.dataTransfer = { files: [new File(['x'], 'a.png', { type: 'image/png' }), new File(['x'], 'a.txt', { type: 'text/plain' })] }; await act(async () => { box.querySelector('[data-look-fields]').dispatchEvent(e); }); };
    await drop();
    expect(read.mock.calls[0][0]).toHaveLength(1);
    expect(set).toHaveBeenCalledWith({ medium: 'Anime', style: 'Dusty. thick ink line' });
    read.mockRejectedValueOnce(new Error('No answer'));
    await drop();
    expect(box.querySelector('[data-look-problem]').textContent).toBe('No answer');
    const asks = [];
    const out = await readLook(['1.png', '2.png'], { client: { reason: async (x) => { asks.push(x); return { content: 'medium: Anime\nlook: thick ink line' }; } } });
    expect(out).toEqual({ medium: 'Anime', look: 'thick ink line' });
    expect(asks[0]).toMatchObject({ images: ['1.png', '2.png'], prompt: "The director's pictures: 2." });
  });
  test("Studio's bar sets the same two, once, when its panel closes", async () => {
    const setLook = jest.fn();
    const film = { ...emptyStudio(), medium: 'Anime', style: 'dusty' };
    const { box, root } = await mount(<GenerateBar s={film} bar={emptyBar(film)} setBar={() => {}} setLook={setLook} open setOpen={() => {}} container={() => document.body} />);
    bays.push(root);
    const card = [...box.querySelectorAll('[role="button"]')].find((x) => x.textContent.startsWith('Medium and look'));
    expect(card.textContent).toBe('Medium and lookAnime. dusty');
    await act(async () => { card.click(); });
    await tick();
    const area = document.querySelector('[data-look-fields] textarea[aria-label="Look"]');
    for (const v of ['dusty p', 'dusty pastels']) await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, v); area.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(setLook).not.toHaveBeenCalled();
    await act(async () => { card.click(); });
    await tick();
    expect(setLook.mock.calls).toEqual([[{ medium: 'Anime', style: 'dusty pastels' }]]);
  });
  test('another cast is drawn once for each direction', async () => {
    const { hold, anchors, pictures } = await open({ saved: cast(), answers: [planned(['character']), ...[0, 1, 2].map(() => rows((i) => [`New girl ${i}`, ['c4', 'nobody']]))] });
    await act(async () => { await hold.t.vary(['character']); });
    await tick();
    const ids = [...'ABCD'].map((k) => byKey(hold, k).characterAnchors[0].id);
    expect(new Set(ids).size).toBe(4);
    expect(byKey(hold, 'C').characterAnchors[0]).toMatchObject({ name: 'Mia', castingEnergy: 'girl 1' });
    expect([anchors.length, pictures.length]).toEqual([3, 12]);
    expect(pictures.every((p) => p.referenceImages[0] === 'mia.png')).toBe(true);
  });
  test('a row that has a part too many still gives its motion, time, cut and sound; what it lacks is not made up', () => {
    const rows = readRows('beat: 1 | Far off | A girl | - | c4 c5 | static_hold | 900 | hard_cut | riser\nbeat: 2 | Near | A hand | c4 | pan_left | 1200 ms | none', ['framing', 'imagePrompt', 'shows', 'motion', 'durationMs', 'transitionIn', 'soundCue']);
    expect(rows.get(1)).toEqual({ framing: 'Far off', imagePrompt: 'A girl', shows: ['c4', 'c5'], motion: 'static_hold', durationMs: 900, transitionIn: 'hard_cut', soundCue: 'riser' });
    expect(rows.get(2)).toEqual({ framing: 'Near', imagePrompt: 'A hand', shows: ['c4'], motion: 'pan_left', durationMs: 1200, soundCue: 'none' });
  });
  test('a plan is read from its lines however they are dressed, and a look can be told by its list', () => {
    const [a, b] = readPlan('Here it is:\n**direction:** Late sun\nlight: low sun\n\n- direction: Ash\nline: x\nlight:\nphase: Grey | #111111 | #777777, #EEEEEE | fog\nperson: same\nperson: girl | red coat | plaits\nmoods: hollow_air raw_impact');
    expect(a).toMatchObject({ name: 'Late sun', light: 'low sun', phases: [] });
    expect(b).toMatchObject({ name: 'Ash', light: '', phases: [{ label: 'Grey', paletteHex: ['#111111', '#777777', '#EEEEEE'], lightingQuality: 'fog' }], people: [null, { castingEnergy: 'girl', wardrobeTexture: 'red coat', keyVisualCue: 'plaits' }], moods: ['hollow_air', 'raw_impact'] });
  });
  test('a rhythm that is even is asked for once more; one that runs long is scaled to fit', async () => {
    const even = rows(() => [1200, 'hard_cut', 'none']);
    const long = rows((i) => [i % 2 ? 2800 : 2400, 'hard_cut', 'none']);
    const { hold, asks } = await open({ saved: cast(), answers: [planned(['sound']), even, long, long, long] });
    await act(async () => { await hold.t.vary(['sound']); });
    await tick();
    expect(asks).toHaveLength(5);
    expect(asks[4].prompt).toContain('beats 1 to 3 last the same');
    expect([...'BCD'].every((k) => totalMs(byKey(hold, k)) <= 30000)).toBe(true);
  });
  test('a sound that is not on the list is asked for once more; named again, it costs that beat its sound and nothing else', async () => {
    const odd = rows((i) => [1000 + i * 70, 'hard_cut', i === 2 ? 'crack_fizz' : 'riser']);
    const { hold, asks } = await open({ saved: cast(), answers: [planned(['sound']), odd, odd, odd, odd, odd, odd] });
    await act(async () => { await hold.t.vary(['sound']); });
    await tick();
    expect(asks).toHaveLength(7);
    expect(asks[4].prompt).toContain('beat 3: soundCue not from the list');
    const [a, d] = [byKey(hold, 'A'), byKey(hold, 'D')];
    expect(d.beats.map((x) => x.durationMs)).toEqual(MS.map((_, i) => 1000 + i * 70));
    expect(d.beats.map((x) => x.soundCue)).toEqual(MS.map((_, i) => (i === 2 ? a.beats[2].soundCue : 'riser')));
  });
  test('looks are put together by the Agent: what comes from where, and only what is new is drawn', async () => {
    const looks = ['light', 'sound'];
    const mixed = { editorNote: 'Cold light, the old rhythm.', mix: { name: 'Cold rush', line: 'x', light: 'B', sound: 'A' }, operations: [], followupChips: [] };
    const { hold } = await open({ saved: cast(), answers: [planned(looks), ...[0, 1, 2].map(() => rows((i) => [1000 + i * 70, 'hard_cut', 'none'])), mixed] });
    await act(async () => { await hold.t.vary(looks); });
    await tick();
    await act(async () => { hold.t.open(stripsOf(hold.t.bay)[2].takeId); });
    await act(async () => { await hold.t.say('light of B with the rhythm of A'); });
    expect(hold.t.bay.reel.direction).toMatchObject({ key: 'E', name: 'Cold rush', same: false });
    expect(hold.t.bay.reel.colorArc[0]).toMatchObject({ label: 'L00', audioMood: 'warm_pulse' });
    expect(hold.t.bay.reel.beats.map((x) => x.durationMs)).toEqual(byKey(hold, 'A').beats.map((x) => x.durationMs));
    const again = mixedReel(hold.t.bay, { name: 'n', picks: Object.fromEntries(LOOKS.map((k) => [k, 'A'])) });
    expect(again.reel.direction.same).toBe(true);
  });
  test('a plan or a direction that fails says why and can be asked again', async () => {
    const { box, hold } = await open({ saved: cast(), answers: [new Error('planner is away'), planned(['sound']), new Error('cut off'), rows((i) => [1000 + i * 70, 'hard_cut', 'none']), rows((i) => [1000 + i * 70, 'hard_cut', 'none']), rows((i) => [900 + i * 70, 'hard_cut', 'none'])] });
    await act(async () => { await hold.t.vary(['sound']); });
    expect(box.querySelector('[data-again]').textContent).toContain('No other directions: planner is away');
    await act(async () => { box.querySelector('[data-again] button').click(); });
    await tick();
    expect(stripsOf(hold.t.bay).map((x) => x.key)).toEqual(['A', 'B', 'C', 'D']);
    expect(box.querySelector('[data-again]').textContent).toContain('cut off');
    await act(async () => { box.querySelector('[data-again] button').click(); });
    await tick();
    expect(box.querySelector('[data-again]')).toBeNull();
    expect(byKey(hold, 'B').beats[1].durationMs).toBe(970);
    // it all comes back after a reload
    const bay = unpackBay(JSON.parse(JSON.stringify(packBay(hold.t.bay))));
    expect(stripsOf(bay).map((x) => x.reel.direction.name)).toEqual(['Late sun', 'Cold water', 'Ash', 'Violet hour']);
  });
  test('the script page lets each look vary or stay; with none on there is one strip', async () => {
    const cuts = [];
    const { box, root } = await mount(<ScriptPage kept="EXT. SEA" onSave={async () => {}} onCut={(x) => cuts.push(x)} />);
    bays.push(root);
    const flip = (k) => act(async () => { box.querySelector(`[data-look="${k}"] button`).click(); });
    expect(box.querySelectorAll('[data-look]')).toHaveLength(5);
    await flip('character');
    await flip('lens');
    const cut = () => act(async () => { box.querySelector('[data-cut]').click(); });
    await cut();
    for (const k of ['character', 'light', 'texture', 'sound']) await flip(k);
    expect(box.querySelector('[data-count]').textContent).toContain('One version');
    await cut();
    expect(cuts.map((x) => x.looks)).toEqual([['character', 'light', 'texture', 'sound'], []]);
  });
  test('failed beats are asked again from the strip, one or all; a redraw that failed keeps its still and starts from it', async () => {
    const { box, pictures, hold, press } = await open({ saved: saved() });
    const [a, b] = hold.t.bay.reel.beats;
    await act(async () => { hold.t.change([{ type: 'update_beat', beatId: a.id, patch: {}, regenerate: true }, { type: 'update_beat', beatId: b.id, patch: {}, regenerate: true }]); });
    await pictures[0].fail('refused');
    await pictures[1].fail('refused');
    expect(hold.t.bay.reel.beats[0]).toMatchObject({ status: 'error', imageUrl: a.imageUrl });
    await act(async () => { box.querySelector(`[data-retry="${a.id}"]`).click(); });
    expect(pictures[2].referenceImages).toEqual([a.imageUrl]);
    await pictures[2].fail('refused again');
    await press('Retry 2 failed beats');
    await pictures[3].land('a2.png');
    await pictures[4].land('b2.png');
    expect(hold.t.bay.reel.beats.slice(0, 2).map((x) => [x.status, x.imageUrl, x.error])).toEqual([['ready', 'a2.png', undefined], ['ready', 'b2.png', undefined]]);
    expect(box.querySelector('[data-retry]')).toBeNull();
  });
  test('the teaser is saved as a video once every beat has its picture: kept in the film and downloaded', async () => {
    const { box, used, downloads, press } = await open({ saved: saved() });
    await press('Save as video');
    expect(used).toEqual([{ items: [{ kind: 'video', name: 'teaser', url: 'teaser.mp4', seconds: 18.6, width: 1080, height: 1920 }] }]);
    expect(downloads).toEqual([['teaser.mp4', 'teaser']]);
    expect(box.querySelector('[data-video]').textContent).toBe('Save as video');
    const some = drawn(bayOf());
    const less = { ...some, reel: { ...some.reel, beats: some.reel.beats.map((b, i) => (i === 3 ? { ...b, imageUrl: undefined, status: 'error', error: 'refused' } : b)) } };
    const { box: other } = await open({ saved: { ...JSON.parse(JSON.stringify(packBay(less))), at: 5 } });
    expect(other.querySelector('[data-video]').disabled).toBe(true);
  });
  test('a cut that cannot be read says why, and the script stays', async () => {
    const { box, cutIt, press } = await open({ answers: [new Error('planner is away')] });
    await cutIt();
    await tick();
    expect(box.querySelector('[data-problem]').textContent).toBe('planner is away');
    expect(box.querySelector('textarea').value).toContain('Mia runs.');
  });
  test('a click on a beat goes there and hands it to the Agent; the answer changes that beat alone', async () => {
    const { box, asks, pictures, hold } = await open({ saved: saved(), answers: [(t) => ({ editorNote: 'The hold lets the line land.', operations: [{ type: 'update_beat', beatId: t.bay.reel.beats[1].id, patch: { soundCue: 'silence_drop', durationMs: 2100 } }], followupChips: ['Darker end', 'Shorter hook'] })] });
    const before = hold.t.bay.reel.beats;
    await act(async () => { box.querySelectorAll('[data-beat]')[1].click(); });
    expect(box.querySelector('[data-stage]').getAttribute('data-stage')).toBe(before[1].id);
    expect(box.querySelector('[data-caption]').textContent).toBe('Hold on.');
    expect(box.querySelector('[data-about]').textContent).toBe('Beat 02');
    const area = box.querySelector('[data-rail] textarea');
    await write(area, 'let it breathe');
    await act(async () => { area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await tick();
    expect(asks[0].prompt).toContain(`beat 2 (${before[1].id})`);
    expect(hold.t.bay.reel.beats[1]).toMatchObject({ soundCue: 'silence_drop', durationMs: 2100 });
    expect(hold.t.bay.reel.beats.filter((b, i) => b === before[i])).toHaveLength(11);
    expect(pictures).toHaveLength(0);
    expect(box.querySelector('[data-pill]').textContent).toBe('Changed Beat 02');
    expect(box.querySelector('[data-nudges]').textContent).toBe('Darker endShorter hook');
    expect(box.querySelector('[data-about]')).toBeNull();
    // back to the first take: nothing is asked of any model
    await act(async () => { hold.t.restore('t1'); });
    expect(hold.t.bay.reel.beats.map((b) => [b.durationMs, b.imageUrl])).toEqual(before.map((b) => [b.durationMs, b.imageUrl]));
    expect([pictures.length, asks.length]).toEqual([0, 1]);
  });
  test('an older picture that comes back late does not replace the newer one', async () => {
    const { pictures, hold } = await open({ saved: saved() });
    const { id } = hold.t.bay.reel.beats[0];
    const redraw = (imagePrompt) => act(async () => { hold.t.change([{ type: 'update_beat', beatId: id, patch: { imagePrompt } }]); });
    await redraw('first try');
    await redraw('second try');
    expect(pictures).toHaveLength(2);
    await pictures[1].land('second.png');
    await pictures[0].land('first.png');
    expect(hold.t.bay.reel.beats[0].imageUrl).toBe('second.png');
    expect(pictures[1].referenceImages).toEqual([`${id}.png`]);
  });
  test('the gallery is made from the reel: no picture is asked for', async () => {
    const { box, pictures, hold } = await open({ saved: saved(), answers: [{ editorNote: 'Here it is.', operations: [], followupChips: [], view: 'gallery' }] });
    await act(async () => { await hold.t.say('show it as a scrolling gallery'); });
    expect(box.querySelectorAll('[data-gallery] [data-still] img')).toHaveLength(12);
    expect(box.querySelector('[data-stage]')).toBeNull();
    expect(pictures).toHaveLength(0);
    expect(hold.t.bay.takes).toHaveLength(1);
  });
  test('the voice is off until asked for, and each line is spoken once', async () => {
    const { spoken, hold } = await open({ saved: saved() });
    expect(spoken).toHaveLength(0);
    await act(async () => { hold.t.setVoice(true); });
    await act(async () => { hold.t.setVoice(false); });
    await act(async () => { hold.t.setVoice(true); });
    expect(spoken).toHaveLength(1);
    expect(spoken[0].text).toContain('Hold on.');
    expect(hold.t.bay.reel.beats[1].audioUrl).toBe('line.mp3');
  });
  test('full screen shows the reel alone: arrows step, M is sound, Escape leaves', async () => {
    const { box, press, hold } = await open({ saved: saved() });
    await press('Full screen');
    const full = () => document.querySelector('[data-full]');
    expect(full().querySelector('[data-stage]')).not.toBeNull();
    expect(box.querySelector('[data-stage]')).toBeNull();
    const key = (k) => act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k })); });
    const ids = hold.t.bay.reel.beats.map((b) => b.id);
    await key('ArrowDown');
    expect(full().querySelector('[data-stage]').getAttribute('data-stage')).toBe(ids[1]);
    await key('ArrowUp'); await key('ArrowUp');
    expect(full().querySelector('[data-ending]').textContent).toBe('Let go?');
    await key(' ');
    expect(full().querySelector('[data-paused]')).not.toBeNull();
    await key('Escape');
    expect(full()).toBeNull();
    expect(box.querySelector('[data-stage]')).not.toBeNull();
  });
  test('on a phone one side shows at a time', async () => {
    const { box, press } = await open({ saved: saved(), narrow: true });
    expect(box.querySelector('[data-stage]')).not.toBeNull();
    expect(box.querySelector('[data-rail]')).toBeNull();
    await press('Agent');
    expect(box.querySelector('[data-rail]')).not.toBeNull();
    expect(box.querySelector('[data-stage]')).toBeNull();
  });
});

describe('the wall', () => {
  test('the stage takes the room, the other directions what is left; nothing runs over', () => {
    [[1000, 420], [1090, 640], [1450, 700], [360, 520], [800, 800]].forEach(([width, height]) => [16 / 9, 9 / 16].forEach((ratio) => [0, 1, 3, 4].forEach((others) => {
      const { side, stage, tile, columns } = wallOf({ width, height, ratio, others });
      const rows = columns ? Math.ceil(others / columns) : 0;
      const [w, h] = [columns * tile.w + Math.max(0, columns - 1) * 10, rows * tile.h + Math.max(0, rows - 1) * 10];
      expect(side ? stage.w + (others ? 10 + w : 0) : Math.max(stage.w, w)).toBeLessThanOrEqual(width);
      expect(side ? Math.max(stage.h, h) : stage.h + 10 + h).toBeLessThanOrEqual(height);
      if (others) expect(Math.min(tile.w, tile.h)).toBeGreaterThanOrEqual(64);
      expect(stage.w).toBeGreaterThan(tile.w);
    })));
    expect(wallOf({ width: 1000, height: 420, ratio: 16 / 9, others: 3 }).stage.h).toBe(420);
    expect(wallOf({ width: 0, height: 0, ratio: 1 })).toBeNull();
  });
  test('a few pixels move nothing, and only the two that swap change seats', () => {
    // the arrangement flips somewhere between a low and a tall room: near it, the one on screen stays
    const at = (height, kept) => wallOf({ width: 1000, height, ratio: 16 / 9, others: 3, kept });
    const flip = Array.from({ length: 600 }, (_, i) => 300 + i).find((h) => at(h).side !== at(h - 1).side);
    expect(flip).toBeDefined();
    expect(at(flip, at(flip - 1)).side).toBe(at(flip - 1).side);
    expect(at(flip - 1, at(flip)).side).toBe(at(flip).side);
    expect(at(300, at(899)).side).toBe(at(300).side);
    const keys = (all) => all.map((x) => x.key).join('');
    const of = (all) => [...all].map((key) => ({ key }));
    expect(keys(seated(of('BCD')))).toBe('BCD');
    expect(keys(seated(of('ABD'), ['B', 'C', 'D']))).toBe('BAD');
    expect(keys(seated(of('ABDE'), ['B', 'A', 'D']))).toBe('BADE');
    expect(keys(seated(of('AB'), ['B', 'A', 'D']))).toBe('BA');
  });
});

describe('the script page', () => {
  const page = (props) => mount(<ScriptPage kept="" onSave={async () => {}} onCut={() => {}} {...props} />);
  test('it holds the script word for word; an empty one says a film can have none', async () => {
    const script = 'EXT. FARM – DAY\n\nMia runs with the kite.';
    const { box } = await page({ kept: script });
    expect(box.querySelector('textarea').value).toBe(script);
    expect(box.querySelector('[data-state]').textContent).toBe('Saved');
    expect((await page()).box.querySelector('textarea').placeholder).toBe('Paste or type your script. A film can have none.');
  });
  test('a random film script lands in the page and is saved; one that is there is only replaced when the director says so', async () => {
    const real = global.fetch;
    const got = { title: 'Sea & Sky', url: 'https://imsdb.com/scripts/Sea.html', text: 'EXT. SEA - DAY' };
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => got }));
    try {
      const onSave = jest.fn(async () => {});
      const { box } = await page({ onSave });
      await act(async () => { box.querySelector('[data-random]').click(); });
      expect(box.querySelector('textarea').value).toBe(got.text);
      expect(onSave).toHaveBeenCalledWith(got.text);
      expect(box.querySelector('[data-drawn]').textContent).toBe('Sea & Sky');
      global.fetch.mockClear();
      const full = await page({ kept: 'MINE' });
      await act(async () => { full.box.querySelector('[data-random]').click(); });
      expect(global.fetch).not.toHaveBeenCalled();
      global.fetch = async () => ({ ok: false, status: 502, json: async () => ({ error: 'IMSDb did not answer in time' }) });
      const empty = await page();
      await act(async () => { empty.box.querySelector('[data-random]').click(); });
      expect(empty.box.querySelector('[data-state]').textContent).toBe('No script: IMSDb did not answer in time');
    } finally { global.fetch = real; }
  });
  test('what is typed is saved once, when typing stops; a save on its way does not lose later words', async () => {
    jest.useFakeTimers();
    const onSave = jest.fn(() => new Promise(() => {}));
    const { box } = await page({ kept: 'A', onSave });
    const area = box.querySelector('textarea');
    await write(area, 'A x'); await write(area, 'A xy');
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(700); });
    await write(area, 'A');
    await act(async () => { jest.advanceTimersByTime(700); });
    expect(onSave.mock.calls).toEqual([['A xy'], ['A']]);
    expect(box.querySelector('[data-state]').textContent).toBe('Saving…');
    jest.useRealTimers();
  });
  test('words typed just before leaving are kept', async () => {
    const onSave = jest.fn(async () => {});
    const { box, root } = await page({ onSave });
    await write(box.querySelector('textarea'), 'EXT. FARM');
    await act(async () => { root.unmount(); });
    expect(onSave).toHaveBeenCalledWith('EXT. FARM');
  });
  test('a save that fails says so and keeps the words', async () => {
    jest.useFakeTimers();
    const { box } = await page({ onSave: async () => { throw new Error('offline'); } });
    await write(box.querySelector('textarea'), 'EXT. FARM');
    await act(async () => { jest.advanceTimersByTime(700); });
    expect(box.querySelector('[data-state]').textContent).toBe('Not saved: offline');
    expect(box.querySelector('textarea').value).toBe('EXT. FARM');
    jest.useRealTimers();
  });
});
