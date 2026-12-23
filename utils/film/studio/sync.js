// ONE FILM, SEVERAL WRITERS. The agent changes the film on the server while a Studio tab holds its
// own copy, so saves merge instead of overwriting. Versions, elements, scenes, shots and messages
// have ids and merge by id; what one side removed is recorded (`removed`) so a merge can't bring it
// back. The script and the film's look go by when they were written; on the model the tab's value wins.
import { allVersions } from './model';

const FINISHED_STATUS = { review: 1, kept: 2, picked: 2, rejected: 2, failed: 2 };
const rank = (v) => FINISHED_STATUS[v.status] || 0;
const typeOf = (v) => (v.kind === 'take' || v.kind === 'cut' ? 'video' : v.kind === 'plate' ? 'image' : v.kind === 'plan' ? 'plan' : v.kind === 'audio' ? 'audio' : null);

const mergeVersion = (a, b) => {
  // The further along wins: a render the other side still sees running has finished here.
  const [older, newer] = rank(a) > rank(b) ? [b, a] : [a, b];
  const out = { ...older, ...newer };
  const labelled = (a.labelAt || 0) > (b.labelAt || 0) ? a : b;
  if (labelled.labelAt) Object.assign(out, { label: labelled.label, tags: labelled.tags, labelAt: labelled.labelAt });
  // A shot set or cleared, and a take picked or un-picked, go by when: the later one stands.
  const coded = (a.shotAt || 0) > (b.shotAt || 0) ? a : b;
  if (coded.shotAt) Object.assign(out, { shot: coded.shot, shotAt: coded.shotAt });
  // A blockout is the scene saved last, with the pictures and facts of that scene.
  const drawn = (a.formAt || 0) > (b.formAt || 0) ? a : b;
  if (drawn.formAt) ['form', 'formAt', 'frames', 'url', 'people', 'seconds', 'text'].forEach((k) => { out[k] = drawn[k]; });
  const chosen = (a.pickAt || 0) > (b.pickAt || 0) ? a : b;
  if (chosen.pickAt && rank(a) === rank(b)) Object.assign(out, { status: chosen.status, pickAt: chosen.pickAt });
  out.name = a.name || b.name || out.name;
  return out;
};

const byId = (server, local, gone, merge) => {
  const seen = new Map((server || []).map((x) => [x.id, x]));
  const out = (local || []).filter((x) => !gone[x.id]).map((x) => {
    const other = seen.get(x.id);
    seen.delete(x.id);
    return other ? merge(other, x) : x;
  });
  seen.forEach((x) => { if (!gone[x.id]) out.push(x); });
  return out;
};

// The later pick stands; every version's status follows it. In the unplaced pool (`loose`) nothing
// is the pool's pick: a take there is picked for its shot, so each version keeps its own status.
const mergeContainer = (server, local, gone, loose = false) => {
  if (!server) return local;
  if (!local) return server;
  const chosen = (server.pickedAt || 0) > (local.pickedAt || 0) ? server : local;
  const versions = byId(server.versions, local.versions, gone, mergeVersion).map((v) => {
    if (loose) return v;
    if (v.id === chosen.picked) return v.status === 'picked' ? v : { ...v, status: 'picked' };
    return v.status === 'picked' ? { ...v, status: 'kept' } : v;
  });
  return { ...server, ...local, versions, picked: chosen.picked ?? null, ...(chosen.pickedAt ? { pickedAt: chosen.pickedAt } : {}) };
};

const mergeShot = (gone) => (a, b) => ({ ...a, ...b, takes: mergeContainer(a.takes, b.takes, gone) });
const mergeScene = (gone) => (a, b) => ({ ...a, ...b, blocking: mergeContainer(a.blocking, b.blocking, gone), shots: byId(a.shots, b.shots, gone, mergeShot(gone)) });
const mergeElement = (gone) => (a, b) => ({ ...a, ...b, ...mergeContainer(a, b, gone) });

// Two films are the same film if their content is, whatever order their fields came in. Comparing
// raw JSON would see a difference after every merge, and each side would save again for ever.
const sorted = (x) => {
  if (Array.isArray(x)) return x.map(sorted);
  if (x && typeof x === 'object') return Object.fromEntries(Object.keys(x).sort().filter((k) => x[k] !== undefined).map((k) => [k, sorted(x[k])]));
  return x;
};
export const sameFilm = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

// Notes kept by key, each with when it was made: the later note of a key wins.
const later = (a = {}, b = {}) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, (a[k]?.at || 0) > (b[k]?.at || 0) ? a[k] : (b[k] || a[k])]));

// `server` and `local` are both whole films. Returns the merged film.
export const mergeStudio = (server, local) => {
  if (!server) return local;
  if (!local) return server;
  const removed = { ...(server.removed || {}), ...(local.removed || {}) };
  const threads = {};
  [...new Set([...Object.keys(server.threads || {}), ...Object.keys(local.threads || {})])].forEach((key) => {
    threads[key] = byId((server.threads || {})[key], (local.threads || {})[key], removed, (a, b) => ({ ...a, ...b }));
  });
  const names = { ...(server.names || {}) };
  Object.entries(local.names || {}).forEach(([k, n]) => { names[k] = Math.max(names[k] || 0, n); });
  // The script and its shot list go together, and the later writer wins them.
  const scripted = (server.scriptAt || 0) > (local.scriptAt || 0) ? server : local;
  const styled = (server.styleAt || 0) > (local.styleAt || 0) ? server : local;
  const out = {
    ...server,
    ...local,
    medium: styled.medium,
    style: styled.style,
    ...(styled.styleAt ? { styleAt: styled.styleAt } : {}),
    script: scripted.script,
    shotList: scripted.shotList,
    scriptAt: scripted.scriptAt,
    removed,
    names,
    threads,
    archivedMedia: later(server.archivedMedia, local.archivedMedia),
    // the plan is saved whole, by what runs it: the later one stands
    ...(server.plan || local.plan ? { plan: (server.plan?.at || 0) > (local.plan?.at || 0) ? server.plan : local.plan || server.plan } : {}),
    // so is the Concept tab's teaser
    ...(server.teaser || local.teaser ? { teaser: (server.teaser?.at || 0) > (local.teaser?.at || 0) ? server.teaser : local.teaser || server.teaser } : {}),
    brief: mergeContainer(server.brief, local.brief, removed),
    cut: mergeContainer(server.cut, local.cut, removed),
    unplaced: mergeContainer(server.unplaced, local.unplaced, removed, true),
    elements: byId(server.elements, local.elements, removed, mergeElement(removed)),
    scenes: byId(server.scenes, local.scenes, removed, mergeScene(removed)),
  };
  // Placing moves a version out of the pool: a copy still there on the other side is the same one.
  const placed = new Set(allVersions({ ...out, unplaced: { versions: [] } }).map((x) => x.v.id));
  if (out.unplaced?.versions?.some((v) => placed.has(v.id))) out.unplaced = { ...out.unplaced, versions: out.unplaced.versions.filter((v) => !placed.has(v.id)) };
  return out;
};

const idsOf = (s) => {
  const ids = new Set();
  const add = (list) => (list || []).forEach((x) => ids.add(x.id));
  (s.elements || []).forEach((e) => { ids.add(e.id); add(e.versions); });
  (s.scenes || []).forEach((sc) => {
    ids.add(sc.id);
    add(sc.blocking?.versions);
    (sc.shots || []).forEach((sh) => { ids.add(sh.id); add(sh.takes?.versions); });
  });
  add(s.brief?.versions);
  add(s.cut?.versions);
  add(s.unplaced?.versions);
  Object.values(s.threads || {}).forEach(add);
  return ids;
};

// What was there before and is not now was removed, and stays removed through later merges.
export const withRemovals = (before, now, at = Date.now()) => {
  if (!before || !now) return now;
  const still = idsOf(now);
  const gone = [...idsOf(before)].filter((id) => !still.has(id));
  if (!gone.length) return now;
  return { ...now, removed: { ...(now.removed || {}), ...Object.fromEntries(gone.map((id) => [id, at])) } };
};

// Every picture, video and sound has a short name for the session and Studio alike: R1, T3, A1. Oldest first,
// and a name is never used twice.
export const nameVersions = (s) => {
  const unnamed = allVersions(s).filter((x) => typeOf(x.v) && !x.v.name).sort((a, b) => (a.v.at || 0) - (b.v.at || 0));
  if (!unnamed.length) return s;
  const names = { ...(s.names || {}) };
  const given = new Map(unnamed.map(({ v }) => {
    const prefix = { video: 'T', plan: 'P', audio: 'A' }[typeOf(v)] || 'R';
    names[prefix] = (names[prefix] || 0) + 1;
    return [v.id, `${prefix}${names[prefix]}`];
  }));
  const name = (c) => (c?.versions?.some((v) => given.has(v.id)) ? { ...c, versions: c.versions.map((v) => (given.has(v.id) ? { ...v, name: given.get(v.id) } : v)) } : c);
  return {
    ...s,
    names,
    unplaced: name(s.unplaced),
    cut: name(s.cut),
    elements: s.elements.map(name),
    scenes: s.scenes.map((sc) => ({ ...sc, shots: sc.shots.map((sh) => ({ ...sh, takes: name(sh.takes) })) })),
  };
};
