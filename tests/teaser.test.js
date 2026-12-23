// THE TEASER REEL: the cut and its checks, targeted changes, media that lands only where it belongs,
// takes that come back whole, the clock, the sound and the edit bay.
import { createRoot } from 'react-dom/client';
import React, { act } from 'react';
import { readFileSync } from 'fs';
import path from 'path';
import { applyDeployModels, MODEL_ENV_VARS } from '../utils/film/suiteConfig';
import { primeSkills } from '../utils/film/skills';
import { createSound } from '../utils/film/teaser/sound';
import { cutReel, editTurn, teaserSkills } from '../utils/film/teaser/editor';
import { addTake, applyOperations, emptyBay, landMedia, landVoice, operationProblems, outsideSelection, packBay, readReel, reelProblems, restoreTake, ROW, totalMs, unpackBay } from '../utils/film/teaser/model';
import { advance, ENDING, galleryOf, keepPlace, timelineOf } from '../utils/film/teaser/timeline';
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
primeSkills([{ id: 'teaser-reel', text: FILE }]);

const MS = [1600, 1800, 1300, 900, 700, 550, 2200, 600, 1700, 2400, 1000, 2000];
const MOVES = ['snap_zoom', 'slow_push_in', 'pan_left', 'static_hold'];
const ROLES = ['hook', 'open_loop', 'hero_concept', 'escalation', 'hero_concept', 'escalation', 'silence_hold', 'contrast_hit', 'hero_concept', 'open_loop', 'escalation', 'cliffhanger'];
const PALETTES = [['#f2c57c', '#d98e3a', '#7a3b12'], ['#cfe3e8', '#8fb3bd', '#3e5a63'], ['#ff3b1f', '#ffd9c2', '#2b0a05']];
const raw = (over = {}) => ({
  visualThesis: 'A kite is the only thing the storm cannot take.',
  hookQuestion: 'Who is holding the string?',
  targetDurationMs: 18550,
  colorArc: PALETTES.map((paletteHex, i) => ({ id: `x${i}`, label: `Phase ${i + 1}`, paletteHex, lightingQuality: 'low side sun', audioMood: ['warm_pulse', 'sterile_hum', 'raw_impact'][i] })),
  characterAnchors: [{ id: 'a', name: 'Mia', castingEnergy: 'nine, all elbows', wardrobeTexture: 'oversized yellow raincoat', keyVisualCue: 'a missing button' }],
  beats: MS.map((durationMs, i) => ({ phaseId: `x${Math.floor(i / 4)}`, role: ROLES[i], durationMs, motion: MOVES[i % 4], transitionIn: 'hard_cut', soundCue: i ? 'none' : 'sub_hit', sceneRef: 'EXT. FARM', subtext: `why ${i + 1}`, captionText: i === 1 ? 'Hold on.' : '', voiceLine: i === 1 ? 'Hold on.' : '', imagePrompt: `Wide shot number ${i + 1} of a girl in a yellow raincoat`, negativeAvoidance: '', idea: `Wide: idea ${i + 1}` })),
  endingCard: { text: 'Let go?', durationMs: 1800 },
  ...over,
});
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
  const answers = (list) => { const calls = []; return { calls, client: { reason: async (x) => { calls.push(x); return { content: typeof list[0] === 'string' ? list.shift() : JSON.stringify(list.shift()) }; } } }; };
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
  });
  test('a cut that breaks only a taste rule is not asked for again: it plays, with what is off beside it; one too long is scaled to fit', async () => {
    const slow = { ...raw(), beats: raw().beats.map((b, i) => ({ ...b, durationMs: 2700 - (i % 3) * 150 })) };
    const { calls, client } = answers([slow]);
    const { value, off } = await cutReel({ script: 'x' }, { client });
    expect(calls).toHaveLength(1);
    expect(totalMs(value.reel)).toBeLessThanOrEqual(30000);
    expect(totalMs(value.reel)).toBeGreaterThan(29700);
    expect(off).toEqual(['beat 1 lasts 2480 ms, at most 2000']);
  });
  test('a first cut written as rows reads the same as one written in full; a wrong motion is mended, not asked for again', async () => {
    const rows = raw().beats.map((b) => ROW.map((k) => b[k]));
    expect(readReel(raw({ beats: rows })).reel.beats).toEqual(readReel(raw({ beats: raw().beats.map(({ imagePrompt: _i, negativeAvoidance: _n, ...b }) => b) })).reel.beats);
    rows[4][3] = 'whip_blur';
    const { calls, client } = answers([raw({ beats: rows })]);
    expect((await cutReel({ script: 'x' }, { client })).off.join()).toContain('beat 5: motion must be one of');
    expect(calls).toHaveLength(1);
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

describe('the edit bay', () => {
  const bays = [];
  afterEach(async () => { await act(async () => { bays.splice(0).forEach((r) => r.unmount()); }); document.body.innerHTML = ''; });
  // A film with its own planner and picture model, whose pictures land when told to.
  const open = async ({ saved = null, answers = [], narrow = false } = {}) => {
    const pictures = [];
    const anchors = [];
    const spoken = [];
    const asks = [];
    const described = [];
    const saves = [];
    const client = {
      reason: async (x) => {
        const beats = /only these: (.*)$/.exec(x.prompt)?.[1].split(', ');
        if (beats) { described.push(beats); return { content: JSON.stringify({ beats: beats.map((id) => ({ id, imagePrompt: `full ${id}`, shows: ['c4', 'nobody'] })) }) }; }
        asks.push(x); const a = answers.shift(); if (a instanceof Error) throw a; return { content: JSON.stringify(typeof a === 'function' ? a(hold.t) : a) }; },
      generateImage: async (x) => (/^A plain reference photograph/.test(x.prompt) ? (anchors.push(x), { cacheUrl: 'mia.png' }) : new Promise((res, rej) => pictures.push({ ...x, land: (url) => act(async () => { res({ cacheUrl: url }); }), fail: (m) => act(async () => { rej(new Error(m)); }) }))),
      generateSpeech: async (x) => { spoken.push(x); return { url: 'line.mp3' }; },
    };
    const hold = {};
    const Bay = () => {
      const [script, setScript] = React.useState('EXT. FARM\nMia runs.');
      hold.t = useTeaser({ id: 'film-1', saved, loaded: true, client, save: async (id, b) => { saves.push(b); }, saveScript: async (s) => setScript(s) });
      return <div className="studio"><TeaserView teaser={hold.t} kept={script} onSave={async (s) => setScript(s)} narrow={narrow} />{hold.t.bay.reel && !narrow && <AgentRail teaser={hold.t} />}</div>;
    };
    const { box, root } = await mount(<Bay />);
    bays.push(root);
    const button = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent === text || b.getAttribute('aria-label') === text);
    const press = (text) => act(async () => { button(text).click(); });
    return { box, hold, anchors, pictures, spoken, asks, described, saves, press, button };
  };
  const saved = () => ({ ...JSON.parse(JSON.stringify(packBay(drawn(bayOf())))), at: 5 });

  test('a script becomes a playable reel at once; its pictures arrive three at a time and a failed one can be asked again', async () => {
    const { box, anchors, pictures, described, press, hold } = await open({ answers: [raw({ beats: raw().beats.map((b) => ({ ...b, imagePrompt: undefined })) })] });
    expect(box.querySelector('textarea').value).toContain('Mia runs.');
    await press('Generate Teaser');
    await tick();
    expect(box.querySelectorAll('[data-beat]')).toHaveLength(12);
    expect(box.querySelector('[data-stage]').textContent).toContain('Rendering beat 1');
    expect(pictures).toHaveLength(3);
    // who comes back is drawn once, and goes with every beat that shows them
    expect(anchors).toHaveLength(1);
    expect(pictures[0].referenceImages).toEqual(['mia.png']);
    expect(pictures[0].prompt).toContain('Image 1 is what this looks like: nine, all elbows');
    // the pictures are described in two calls at once
    expect(described.map((x) => x.length)).toEqual([6, 6]);
    expect(pictures[0].prompt).toContain(`full ${hold.t.bay.reel.beats[0].id}`);
    await pictures[0].fail('The picture was refused. Request id: 0217abc');
    expect(pictures).toHaveLength(4);
    expect(hold.t.bay.reel.beats[0]).toMatchObject({ status: 'error' });
    expect(box.querySelector('[data-unmade] span').textContent).toBe('Beat 1: The picture was refused.');
    expect(box.querySelectorAll('[data-strip] [data-retry]')).toHaveLength(1);
    await act(async () => { box.querySelector('[data-stage] [data-retry]').click(); });
    expect(box.querySelector('[data-retry]')).toBeNull();
    for (let i = 1; i < 13; i += 1) await pictures[i].land(`p${i}.png`);
    expect(hold.t.bay.reel.beats.every((b) => b.status === 'ready')).toBe(true);
    expect(pictures).toHaveLength(13);
    expect(anchors).toHaveLength(1);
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
  test('a cut that cannot be read says why, and the script stays', async () => {
    const { box, press } = await open({ answers: [new Error('planner is away')] });
    await press('Generate Teaser');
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

describe('the script page', () => {
  const page = (props) => mount(<ScriptPage kept="" onSave={async () => {}} onCut={() => {}} {...props} />);
  test('it holds the script word for word; an empty one says a film can have none', async () => {
    const script = 'EXT. FARM – DAY\n\nMia runs with the kite.';
    const { box } = await page({ kept: script });
    expect(box.querySelector('textarea').value).toBe(script);
    expect(box.querySelector('[data-state]').textContent).toBe('Saved');
    expect((await page()).box.querySelector('textarea').placeholder).toBe('Paste or type your script. A film can have none.');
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
