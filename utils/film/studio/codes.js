// SHOT CODES — a shot is a code carried by what was made for it ("020"). A shot record of the shot
// list carries one (`shot.code`), and so does any picture, blockout or take (`version.shot`). The
// shots of a film are the codes in order: the planned ones and the ones anything carries.
// Pure functions only.
import { allVersions, patchVersion, pickVersion, updateContainer } from './model';

const collator = new Intl.Collator('en', { numeric: true });
const DIGITS = /^\d+$/;
const pad = (n) => String(n).padStart(3, '0');
const numberOf = (code) => (DIGITS.test(String(code)) ? Number(code) : null);

// A code as it is stored: trimmed, and a plain number padded to three digits (20 is 020).
export const asCode = (given) => {
  const code = String(given ?? '').trim();
  return DIGITS.test(code) ? pad(Number(code)) : code;
};
// Natural order: 020 before 025 before 100 before A12.
export const compareCodes = (a, b) => collator.compare(String(a), String(b));
// The next free code: past the highest number in use, on the next ten.
export const nextCode = (codes = []) => {
  const top = codes.map(numberOf).filter((n) => n !== null).reduce((a, b) => Math.max(a, b), 0);
  return pad(Math.floor(top / 10) * 10 + 10);
};
// A code for something put in after `after`: the whole number halfway to the code that follows it,
// when that number is free; else the next free code.
export const betweenCode = (codes = [], after = '') => {
  const lo = after ? numberOf(after) : 0;
  const following = [...new Set(codes)].sort(compareCodes).find((c) => !after || compareCodes(c, after) > 0);
  const hi = following === undefined ? null : numberOf(following);
  if (lo !== null && hi !== null) {
    const mid = Math.floor((lo + hi) / 2);
    if (mid > lo && mid < hi && !codes.includes(pad(mid))) return pad(mid);
  }
  return nextCode(codes);
};

const isMedia = (v) => ['take', 'cut', 'plate', 'plan'].includes(v.kind);
const isTake = (v) => v.kind === 'take';
const recordsOf = (s) => (s.scenes || []).flatMap((sc) => (sc.shots || []).map((sh) => ({ sc, sh })));

// Every code the film knows: the shot list's, and whatever anything carries.
export const codesOf = (s) => [...new Set([...recordsOf(s).map(({ sh }) => sh.code), ...allVersions(s).map((x) => x.v.shot)].filter(Boolean))];

// THE FILM WITH ITS CODES WRITTEN DOWN. A shot record without one gets it by its position: between
// the shots around it, or the next free code when it is last. A version without one of its own reads
// as the shot whose record holds it, or the shot its parent was for. A version whose
// code was cleared (an empty one) stays cleared. The same film always gets the same codes.
export const stampCodes = (s) => {
  if (!s || !Array.isArray(s.scenes)) return s;
  let film = s;
  const records = recordsOf(s);
  if (records.some(({ sh }) => !sh.code)) {
    const known = codesOf(s);
    const given = new Map();
    let prev = '';
    records.forEach(({ sh }, i) => {
      if (sh.code) { prev = sh.code; return; }
      const later = records.slice(i + 1).some((r) => r.sh.code);
      const code = later ? betweenCode(known, prev) : nextCode(known);
      known.push(code);
      given.set(sh.id, code);
      prev = code;
    });
    film = { ...s, scenes: s.scenes.map((sc) => ({ ...sc, shots: (sc.shots || []).map((sh) => (given.has(sh.id) ? { ...sh, code: given.get(sh.id) } : sh)) })) };
  }
  const all = allVersions(film).filter((x) => isMedia(x.v));
  if (all.every((x) => x.v.shot !== undefined)) return film;
  const byId = new Map(all.map((x) => [x.v.id, x]));
  const codeOfRecord = new Map(recordsOf(film).map(({ sh }) => [sh.id, sh.code]));
  const derived = new Map();
  const codeOf = (x, seen = new Set()) => {
    const { v, ref } = x;
    if (v.shot !== undefined) return v.shot;
    if (derived.has(v.id)) return derived.get(v.id);
    let code;
    if (seen.has(v.id)) code = undefined;
    else if (ref.at === 'take') code = codeOfRecord.get(ref.shotId);
    else if (v.shotId) code = codeOfRecord.get(v.shotId);
    else if (v.parent && byId.has(v.parent)) code = codeOf(byId.get(v.parent), new Set([...seen, v.id]));
    derived.set(v.id, code);
    return code;
  };
  all.forEach((x) => codeOf(x));
  const fresh = new Map([...derived].filter(([, code]) => code));
  if (!fresh.size) return film;
  const stamp = (c) => (c?.versions?.some((v) => fresh.has(v.id)) ? { ...c, versions: c.versions.map((v) => (fresh.has(v.id) ? { ...v, shot: fresh.get(v.id) } : v)) } : c);
  return {
    ...film,
    unplaced: stamp(film.unplaced),
    cut: stamp(film.cut),
    elements: film.elements.map(stamp),
    scenes: film.scenes.map((sc) => ({ ...sc, shots: sc.shots.map((sh) => ({ ...sh, takes: stamp(sh.takes) })) })),
  };
};

// THE SHOTS LIST: the planned codes and the codes anything in sight carries, in order. `sheet` says
// the planned shot has a sheet with beats, so it can be laid out. `record` is the shot list's own
// record, for whoever needs its text.
export const shotsOf = (given) => {
  const s = stampCodes(given);
  const planned = new Map();
  recordsOf(s).forEach(({ sc, sh }) => { if (!planned.has(sh.code)) planned.set(sh.code, { sc, sh }); });
  const carried = allVersions(s).filter((x) => isMedia(x.v) && !x.v.archived && x.v.shot).map((x) => x.v.shot);
  return [...new Set([...planned.keys(), ...carried])].sort(compareCodes).map((code) => {
    const record = planned.get(code) || null;
    return { code, title: record ? String(record.sh.title || record.sc.title || '') : '', planned: !!record, sheet: !!record?.sh.sheet?.beats?.length, record };
  });
};

const STANDS = (v) => isTake(v) && !v.blockout && !v.archived && !['running', 'failed', 'rejected'].includes(v.status);
const takesOfCode = (s, code) => allVersions(s).filter((x) => x.v.shot === code && STANDS(x.v));
const containerAt = (s, ref) => {
  if (ref.at === 'unplaced') return s.unplaced;
  if (ref.at === 'take') return s.scenes.find((sc) => sc.id === ref.sceneId)?.shots.find((sh) => sh.id === ref.shotId)?.takes || null;
  return null;
};
// When a take was picked: its own stamp, else its shot record's.
const pickedWhen = (s, x) => { const c = containerAt(s, x.ref); return x.v.pickAt || (c?.picked === x.v.id ? c.pickedAt || 0 : 0); };
// THE TAKE A SHOT'S CUT USES: of the takes carrying its code, the picked one (the latest pick when
// two say so), else the newest finished one. Answers { v, picked }, or null with no take.
export const takeOfCode = (given, code) => {
  const s = stampCodes(given);
  const takes = takesOfCode(s, code);
  if (!takes.length) return null;
  const newest = (list, when) => list.reduce((a, b) => (when(b) > when(a) || (when(b) === when(a) && (b.v.at || 0) >= (a.v.at || 0)) ? b : a));
  const picked = takes.filter((x) => x.v.status === 'picked');
  if (picked.length) return { v: newest(picked, (x) => pickedWhen(s, x)).v, picked: true };
  return { v: newest(takes, () => 0).v, picked: false };
};

// PICKING A TAKE makes it the picked take of its code: the other takes of that code stop being
// picked, wherever they sit. A take in a shot record is also that record's pick, as Studio reads it.
export const pickTake = (s, x, at = Date.now()) => {
  const code = x.v.shot;
  let next = s;
  takesOfCode(s, code).filter((y) => y.v.id !== x.v.id && y.v.status === 'picked').forEach((y) => {
    next = patchVersion(next, y.ref, y.v.id, { status: 'kept', pickAt: at });
    if (y.ref.at === 'take' && !(x.ref.at === 'take' && x.ref.shotId === y.ref.shotId)) next = updateContainer(next, y.ref, (c) => (c.picked === y.v.id ? { ...c, picked: null, pickedAt: at } : c));
  });
  if (x.ref.at === 'take') return patchVersion(pickVersion(next, x.ref, x.v.id, at), x.ref, x.v.id, { pickAt: at });
  return patchVersion(next, x.ref, x.v.id, { status: 'picked', pickAt: at });
};
