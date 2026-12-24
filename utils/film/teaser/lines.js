// WHAT THE PLANNER WRITES IN LINES: `word: the rest`, with | between the parts of a row and - for an
// empty one. A reel is long and deep; as lines nothing can be left unclosed, and every finished line
// is read while the next one is written.
import { CUES, MOTIONS, moveIn, ROW, TRANSITIONS } from './model';

const linesOf = (text) => String(text || '').split('\n').map((row) => /^[\s*#-]*([a-z]+)[*\s]*:[*\s]*(.*)$/i.exec(row)).filter(Boolean).map(([, word, rest]) => ({ word: word.toLowerCase(), rest: rest.trim() }));
const cells = (rest) => rest.replace(/^\s*\|/, '').split('|').map((c) => c.trim()).map((c) => (/^[-–—]$/.test(c) ? '' : c));
const words = (x = '') => x.split(/[\s,]+/).filter(Boolean);
// the colours are whatever stands between the label and what comes `after` them, however they are parted
const palette = (all, after) => all.slice(0, all.length - after).flatMap(words);

// The lines that are whole while the answer is still being written.
export const finished = (text) => text.slice(0, text.lastIndexOf('\n') + 1);

const TOLD = ROW.length - ROW.indexOf('shows');
// A whole reel. → as readReel takes it, or null when there is nothing of one
export const readCut = (text) => {
  const raw = { colorArc: [], characterAnchors: [], beats: [] };
  const take = {
    thesis: (x) => { raw.visualThesis = x; },
    question: (x) => { raw.hookQuestion = x; },
    length: (x) => { raw.targetDurationMs = parseInt(x, 10) || 0; },
    medium: (x) => { const [name, ...made] = cells(x); raw.medium = name; raw.made = made.filter(Boolean).join('. '); },
    phase: (x) => { const [id, label, ...rest] = cells(x); raw.colorArc.push({ id, label, paletteHex: palette(rest, 2), lightingQuality: rest[rest.length - 2] || '', audioMood: rest[rest.length - 1] || '' }); },
    anchor: (x) => { const [id, kind, name, castingEnergy, wardrobeTexture, keyVisualCue] = cells(x); raw.characterAnchors.push({ id, kind, name, castingEnergy, wardrobeTexture, keyVisualCue }); },
    // who is in the picture and its words end the row, whatever stands empty before them
    beat: (x) => { const all = cells(x); const row = all.length > ROW.length ? [...all.slice(0, ROW.length - TOLD), ...all.slice(-TOLD)] : all; row[ROW.indexOf('shows')] = words(row[ROW.indexOf('shows')]); raw.beats.push(row); },
    next: (x) => { raw.nextMoves = cells(x).filter(Boolean); },
    ending: (x) => { const [said, ms] = cells(x); raw.endingCard = said ? { text: said, durationMs: parseInt(ms, 10) || 0 } : null; },
  };
  let any = false;
  linesOf(text).forEach(({ word, rest }) => { if (take[word]) { any = true; take[word](rest); } });
  return any ? raw : null;
};

// The directions of a reel, a block for each. → [{ name, line, [look]: '', phases, people, moods }],
// the first of them the reel as it is
const readPhase = (x) => { const [label, ...rest] = cells(x); return { label, paletteHex: palette(rest, 1), lightingQuality: rest[rest.length - 1] || '' }; };
const readPerson = (x) => { const [castingEnergy, wardrobeTexture = '', keyVisualCue = ''] = cells(x); return wardrobeTexture ? { castingEnergy, wardrobeTexture, keyVisualCue } : null; };
export const readPlan = (text) => {
  const blocks = [];
  linesOf(text).forEach(({ word, rest }) => {
    if (word === 'direction') blocks.push({ name: rest, phases: [], people: [], moods: [] });
    const at = blocks[blocks.length - 1];
    if (!at) return;
    if (word === 'phase') at.phases.push(readPhase(rest));
    else if (word === 'person') at.people.push(readPerson(rest));
    else if (word === 'moods') at.moods = words(rest.replace(/\|/g, ' '));
    else if (word !== 'direction') at[word] = rest;
  });
  return blocks;
};

// What the director's pictures look like. → { medium, look }
export const readLookLines = (text) => Object.fromEntries(linesOf(text).filter(({ word }) => ['medium', 'look'].includes(word)).map(({ word, rest }) => [word, rest]));

// The places of a reel. → [{ name, beat (its number), words }]
export const readPlaces = (text) => linesOf(text).filter(({ word }) => word === 'place').map(({ rest }) => { const [name, beat, ...told] = cells(rest); return { name, beat: parseInt(beat, 10) || 0, words: told.join(' ') }; });

// Beats written anew: a row each, its number first, then `columns`. The words stand in their places; a
// motion, a cut, a sound or a time is known by what it is, wherever it stands in the row.
// → Map number → { column: value }, without the values a row lacks
const KNOWN = { motion: (c) => MOTIONS.includes(moveIn(c).motion), transitionIn: (c) => TRANSITIONS.includes(c), soundCue: (c) => CUES.includes(c), durationMs: (c) => /^\d{3,4}(\s*ms)?$/i.test(c) };
export const readRows = (text, columns) => {
  const told = columns.filter((k) => !KNOWN[k] && k !== 'shows');
  return new Map(linesOf(text).filter(({ word }) => word === 'beat').map(({ rest }) => {
    const [n, ...row] = cells(rest);
    const values = row.slice(told.length);
    const out = Object.fromEntries(told.map((k, i) => [k, row[i]]).filter(([, v]) => v));
    columns.filter((k) => KNOWN[k]).forEach((k) => { const v = values.find(KNOWN[k]); if (v) out[k] = k === 'durationMs' ? parseInt(v, 10) : v; });
    // the ids are what is left
    if (columns.includes('shows')) out.shows = values.filter((c) => !Object.values(KNOWN).some((is) => is(c))).flatMap(words);
    return [Number(n), out];
  }).filter(([n]) => n > 0));
};
