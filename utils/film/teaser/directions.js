// DIRECTIONS: one teaser made several ways. Each is a whole reel of its own with the same beats in the
// same order, kept as a take; `reel.direction` says which set it belongs to and what it is:
//
// @typedef {{ set, key, name, line, looks: { character?, light?, lens?, texture?, sound? }, frames, same }} Direction
//   key     A is the reel the others were made from, then B, C, D
//   looks   each in a sentence
//   frames  the key of the direction whose framings it keeps: its pictures are that one's, lit and
//           coloured anew; '' when it frames for itself
//   same    its pictures are that one's as they are: only rhythm and sound differ
// `reel.how` { lens?, texture? } goes with every picture of the reel. A beat's `twin` is the beat it
// stands for in every direction, so the same moment is found in all of them.
import { BEAT_MS, clean, CUES, fitLength, HOOK_MS, land, mediumOf, MOTIONS, moveIn, seenIn, TRANSITIONS, within } from './model';

export const LOOKS = ['character', 'light', 'lens', 'texture', 'sound'];
export const MORE = 3;
const KEY_BEATS = 4;
const HERO = ['hero_concept', 'contrast_hit'];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const twinOf = (b) => b.twin || b.id;

// The directions beside the reel on screen, each as it was last seen. → [{ key, takeId, reel }]
export const stripsOf = (bay) => {
  const mine = bay.reel?.direction;
  if (!mine) return [];
  const takes = bay.takes.filter((k) => k.reel.direction?.set === mine.set);
  const keys = [...new Set([mine.key, ...takes.map((k) => k.reel.direction.key)])].sort();
  return keys.map((key) => {
    if (key === mine.key) return { key, takeId: bay.takeId, reel: bay.reel };
    const its = takes.filter((k) => k.reel.direction.key === key);
    const take = its.find((k) => k.id === bay.on?.[key]) || its[its.length - 1];
    return { key, takeId: take.id, reel: take.reel };
  });
};
const reelsOf = (bay) => [bay.reel, ...stripsOf(bay).map((s) => s.reel)].filter(Boolean);
export const reelOf = (bay, { id, version }) => reelsOf(bay).find((r) => r.beats.some((b) => b.id === id && b.version === version)) || null;
// Someone or something that comes back, and a reel they are in. → { anchor, reel }, or null
export const anchorIn = (bay, id) => { const reel = reelsOf(bay).find((r) => r.characterAnchors.some((a) => a.id === id)); return reel ? { reel, anchor: reel.characterAnchors.find((a) => a.id === id) } : null; };

// The beat whose framing a beat borrows, or null.
export const lenderOf = (bay, job) => {
  const reel = reelOf(bay, job);
  const from = reel?.direction?.frames && stripsOf(bay).find((s) => s.key === reel.direction.frames)?.reel;
  const twin = from && twinOf(reel.beats.find((b) => b.id === job.id));
  return (from && from.beats.find((b) => twinOf(b) === twin)) || null;
};

// The beats that show a direction at a glance: its opening, its last picture and the strongest of each
// phase between them, so its whole run of colour is there.
export const keyBeats = ({ beats, colorArc }) => {
  if (!beats.length) return [];
  const picked = new Set([beats[0].id, beats[beats.length - 1].id]);
  const strength = (b) => (HERO.includes(b.role) ? 2 : 0) + (b.shows?.length ? 1 : 0);
  const add = (among) => { const best = among.filter((b) => !picked.has(b.id)).sort((a, b) => strength(b) - strength(a))[0]; if (best) picked.add(best.id); };
  colorArc.forEach((p) => { const its = beats.filter((b) => b.phaseId === p.id); if (!its.some((b) => picked.has(b.id))) add(its); });
  while (picked.size < Math.min(KEY_BEATS, beats.length)) add(beats);
  return beats.filter((b) => picked.has(b.id)).map((b) => b.id);
};

export const nextKey = (bay) => { const has = stripsOf(bay).map((s) => s.key); return [...LETTERS].find((k) => !has.includes(k)); };

// The reel on screen becomes A of a new set. One that was a direction already goes on as a take of its own.
export const asFirst = (bay, { set, name = '', looks = {} }, addTake) => {
  const was = bay.reel.direction;
  const reel = { ...bay.reel, direction: { set, key: 'A', name: was?.name || name, line: was?.line || '', looks: { ...looks, ...was?.looks }, frames: '', same: false } };
  if (was) return addTake({ ...bay, reel, on: {} }, `A · ${reel.direction.name}`);
  return { ...bay, reel, on: { A: bay.takeId }, takes: bay.takes.map((k) => (k.id === bay.takeId ? { ...k, reel } : k)) };
};

// A direction made from another reel: the same beats under ids of their own, none of them drawn.
// `words` when its pictures are described anew; until then a beat's `idea` is the picture it comes from.
const madeFrom = (base, { seq, colorArc = base.colorArc, anchors = null, how = base.how || {}, words, direction, beat = (b) => b }) => {
  let n = seq;
  const ids = new Map();
  const characterAnchors = base.characterAnchors.map((a, i) => {
    const next = anchors?.[i];
    if (!next) { ids.set(a.id, a.id); return a; }
    if (next.id) { ids.set(a.id, next.id); return next; }
    n += 1;
    ids.set(a.id, `c${n}`);
    return { id: `c${n}`, kind: a.kind, name: a.name, ...next };
  });
  const beats = base.beats.map((from) => {
    const b = beat(from);
    n += 1;
    const { imageUrl: _i, drawnFor: _d, videoUrl: _v, videoTask: _t, clipError: _c, error: _e, ...rest } = b;
    return { ...rest, id: `b${n}`, version: n, twin: twinOf(b), status: 'idle', shows: (b.shows || []).map((x) => ids.get(x)).filter(Boolean), ...(words ? { idea: b.imagePrompt || b.idea, imagePrompt: '' } : {}) };
  });
  return { reel: { ...base, colorArc, characterAnchors, beats, how, direction }, seq: n };
};

// One of the planner's directions, as a reel. `plan` holds only what the director let vary.
export const directionReel = (base, plan, { key, seq }) => {
  const { light, character, lens, texture, sound } = plan;
  const words = !!(lens || character);
  const looks = { ...base.direction.looks, ...Object.fromEntries(LOOKS.filter((k) => plan[k]).map((k) => [k, plan[k].line])) };
  const colorArc = base.colorArc.map((p, i) => ({ ...p, ...(light ? light.phases[i] : {}), ...(sound ? { audioMood: sound.moods[i] } : {}) }));
  const anchors = character ? base.characterAnchors.map((_, i) => character.people[i] || null) : null;
  return madeFrom(base, {
    seq, colorArc, anchors, words,
    how: { ...base.how, ...(lens ? { lens: lens.line } : {}), ...(texture ? { texture: texture.line } : {}) },
    direction: { set: base.direction.set, key, name: plan.name, line: plan.line, looks, frames: words ? '' : base.direction.key, same: !words && !light && !texture },
  });
};

// Someone or something in another medium: drawn anew `from` the picture they had, never from the film's plate.
const recast = ({ id: _id, imageUrl, ...a }) => ({ ...a, from: imageUrl || a.from || '' });

// The same teaser in another medium or look: its beats, their words and its people. Every picture is drawn
// anew from its words: one drawn from the old still keeps that still's medium in its ground, walls and sky.
export const remadeReel = (base, plan, { key, seq, medium, look }) => {
  const { reel, seq: n } = madeFrom(base, {
    seq,
    colorArc: base.colorArc.map((p, i) => ({ ...p, ...plan.phases[i] })),
    anchors: base.characterAnchors.map(recast),
    how: base.how?.lens ? { lens: base.how.lens } : {},
    direction: { set: base.direction.set, key, name: plan.name, line: plan.line, looks: { ...base.direction.looks, light: plan.light, texture: plan.texture }, frames: '', same: false },
  });
  return { reel: { ...reel, medium, made: plan.texture, look }, seq: n };
};

const alike = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const lit = (reel) => reel.colorArc.map(({ label, paletteHex, lightingQuality }) => ({ label, paletteHex, lightingQuality }));
const cast = (reel) => reel.characterAnchors.map((a) => a.id);

// A direction put together from others: `picks` { light: 'B', sound: 'C' }, the rest from the reel on
// screen. → { reel, seq, looks: what must be written anew }
export const mixedReel = (bay, { name, line = '', picks }) => {
  const strips = stripsOf(bay);
  const at = Object.fromEntries(LOOKS.map((k) => [k, (strips.find((s) => s.key === picks[k]) || strips.find((s) => s.key === bay.reel.direction.key)).reel]));
  // the pictures come from the one that has the lens, or the cast when both share a lens
  const base = alike(at.lens.how?.lens, at.character.how?.lens) ? at.character : at.lens;
  const words = !alike(cast(base), cast(at.character));
  const how = Object.fromEntries([['lens', at.lens.how?.lens], ['texture', at.texture.how?.texture]].filter(([, v]) => v));
  const light = lit(at.light);
  // the medium goes with the texture; pictures and people of another one are made anew in it
  const { made: laid, look } = at.texture;
  const medium = mediumOf(at.texture);
  const other = (r) => mediumOf(r) !== medium;
  const heard = new Map(at.sound.beats.map((b) => [twinOf(b), b]));
  const made = madeFrom(base, {
    seq: bay.seq, how, words,
    colorArc: base.colorArc.map((p, i) => ({ ...p, ...light[i], audioMood: at.sound.colorArc[i]?.audioMood || p.audioMood })),
    anchors: other(at.character) ? at.character.characterAnchors.map(recast) : words ? at.character.characterAnchors : null,
    beat: (b) => { const s = heard.get(twinOf(b)); return s ? { ...b, durationMs: s.durationMs, soundCue: s.soundCue, transitionIn: s.transitionIn } : b; },
    direction: {
      set: base.direction.set, key: nextKey(bay), name, line,
      looks: Object.fromEntries(LOOKS.map((k) => [k, at[k].direction.looks[k]]).filter(([, v]) => v)),
      frames: words || other(base) ? '' : base.direction.key,
      same: !words && !other(base) && alike(light, lit(base)) && alike(how.texture, base.how?.texture),
    },
  });
  return { ...made, reel: { ...made.reel, medium, made: laid, look }, looks: words ? ['character'] : [] };
};

// The same moment never shows nobody where it showed somebody.
const shown = (now, was = []) => (now.length ? now : was);
// What the planner wrote for a direction's beats, into it wherever it is held. A picture that is
// described already keeps its words: it may be drawn from them.
// With `whole`, a reel that runs over or under is scaled to fit.
export const landWords = (bay, { set, key }, rows, banned = [], whole = false) => {
  const into = (r) => {
    if (r?.direction?.set !== set || r.direction.key !== key || !r.beats.some((b) => rows.has(b.id))) return r;
    const known = new Set(r.characterAnchors.map((a) => a.id));
    const next = { ...r, beats: r.beats.map((b) => {
      const w = rows.get(b.id);
      if (!w) return b;
      const { idea: _i, ...bare } = b;
      return {
        ...(w.imagePrompt && !b.imagePrompt ? { ...bare, imagePrompt: clean(w.imagePrompt, banned), shows: seenIn(w.imagePrompt, shown(w.shows.filter((x) => known.has(x)), b.shows), r.characterAnchors) } : b),
        ...(MOTIONS.includes(moveIn(w.motion).motion) ? moveIn(w.motion) : {}),
        ...(w.durationMs ? { durationMs: within(w.durationMs, b.order > 1 ? BEAT_MS : [BEAT_MS[0], HOOK_MS]) } : {}),
        ...(CUES.includes(w.soundCue) ? { soundCue: w.soundCue } : {}),
        ...(TRANSITIONS.includes(w.transitionIn) ? { transitionIn: w.transitionIn } : {}),
      };
    }) };
    return whole ? fitLength(next) : next;
  };
  return { ...bay, reel: into(bay.reel), takes: bay.takes.map((k) => { const reel = into(k.reel); return reel === k.reel ? k : { ...k, reel }; }) };
};

// A picture that is another direction's as it is.
export const lend = (bay, job, from) => land(bay, (b) => b.id === job.id && b.version === job.version, { status: 'ready', imageUrl: from.imageUrl, drawnFor: from.drawnFor });

// Another direction on the stage, in the format the director is looking at.
export const openStrip = (bay, takeId, settle) => {
  const take = bay.takes.find((k) => k.id === takeId);
  if (!take || takeId === bay.takeId) return bay;
  return { ...bay, takeId, on: { ...bay.on, [bay.reel.direction?.key]: bay.takeId, [take.reel.direction?.key]: takeId }, reel: { ...settle(take.reel), format: bay.reel.format } };
};

// The look of a direction in words, for the film to keep.
export const lookOf = (reel) => [reel.direction?.looks.texture || reel.made, reel.direction?.looks.light, reel.direction?.looks.lens].filter(Boolean).map((x) => x.replace(/[.\s]+$/, '')).join('. ');
