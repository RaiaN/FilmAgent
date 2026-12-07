// THE FILM LAID OUT — what a shot list and a scene's blocking do to the film, whoever asked for them.
import { findElement, findScene, findShot, newElement, newScene, newShot, pad2, shotNumber, tokenized, uid } from './model';
import { sceneMotion } from '../core/storyboard';
import { stampCodes } from './codes';

const lower = (x) => String(x || '').trim().toLowerCase();
// An element by its exact name (names are handed to the planners, so nothing is guessed).
export const elementNamed = (elements, kind, name) => elements.find((e) => !e.viewOf && e.kind === kind && lower(e.name) === lower(name)) || null;

// PICKING THE SHOT LIST — the film laid out: every person and place it names that Cast & World
// lacks becomes an element without a plate (Casting's to-do); each scene becomes a scene (its
// slugline, place, the script's words, who is in it) with its blocking picked and its shot made.
// A heading the film already has keeps its scene: its id, its shots with their codes and takes; the
// sheet is rebuilt. A new heading gets a code between its neighbours. A heading that is gone leaves
// the shot list, and its takes stay in the film, unplaced, carrying their shot's code.
const headingOf = (sc) => `${sc.place}${sc.time ? ` · ${sc.time}` : ''}`;
export const applyShotList = (given, payload) => {
  const s = stampCodes(given);
  let elements = s.elements;
  const add = (kind, name, aka = []) => { if (![name, ...aka].some((n) => elementNamed(elements, kind, n))) elements = [...elements, newElement({ kind, name })]; };
  (payload.people || []).forEach((p) => add('character', p.name, p.aka));
  (payload.places || []).forEach((name) => add('location', name));
  // The first scene of a heading keeps the film's first scene of that heading, the second its second.
  const waiting = new Map();
  s.scenes.forEach((old) => waiting.set(old.title, [...(waiting.get(old.title) || []), old]));
  const scenes = payload.scenes.map((sc) => {
    const fresh = newScene(headingOf(sc), sc);
    const old = (waiting.get(fresh.title) || []).shift();
    return old ? { ...old, ...fresh, id: old.id, blocking: old.blocking || fresh.blocking, shots: old.shots } : fresh;
  });
  const kept = new Set(scenes.map((sc) => sc.id));
  const loose = s.scenes.filter((sc) => !kept.has(sc.id)).flatMap((sc) => sc.shots.flatMap((sh) => sh.takes?.versions || []));
  const unplaced = loose.length ? { picked: null, ...(s.unplaced || {}), versions: [...(s.unplaced?.versions || []), ...loose] } : s.unplaced;
  let next = { ...s, shotList: payload, elements, scenes, unplaced };
  payload.scenes.forEach((sc, i) => {
    if (!sc.sheet) return;
    const id = scenes[i].id;
    const ids = (sc.people || []).map((n) => elementNamed(next.elements, 'character', n)?.id).filter(Boolean);
    const blocking = { ...sc.sheet, place: sc.place, elementIds: ids, unplated: [] };
    const vid = uid('v-');
    const at = Date.now();
    const before = (scenes[i].blocking?.versions || []).map((v) => (v.status === 'picked' ? { ...v, status: 'kept' } : v));
    next = { ...next, scenes: next.scenes.map((x) => (x.id === id ? { ...x, blocking: { versions: [...before, { id: vid, at, by: 'ad', kind: 'blocking', status: 'picked', payload: blocking }], picked: vid, ...(before.length ? { pickedAt: at } : {}) } } : x)) };
    next = applyBlocking(next, id, blocking);
  });
  return stampCodes(next);
};

// PICKING A SCENE'S BLOCKING — the scene's shot takes its text and sheet (a blocked shot already
// there keeps its takes); the place gets its landmarks; each view becomes an element drawn later
// from the place's plate; people and props the sheet has with no plate become elements without one.
export const applyBlocking = (s, sceneId, payload) => {
  const sc = findScene(s, sceneId);
  if (!sc) return s;
  let elements = s.elements;
  const ensure = (kind, name, extra = {}) => {
    const found = elementNamed(elements, kind, name);
    if (found) return found;
    const el = { ...newElement({ kind, name }), ...extra };
    elements = [...elements, el];
    return el;
  };
  const loc = payload.place ? ensure('location', payload.place) : null;
  if (loc && !loc.landmarks) elements = elements.map((e) => (e.id === loc.id ? { ...e, landmarks: payload.landmarks } : e));
  const extra = (payload.unplated || []).map((u) => ensure(u.kind, u.name).id);
  const viewIds = loc ? payload.views.map((vw) => {
    const name = `${loc.name} · ${vw.name}`;
    const found = elements.find((e) => e.viewOf === loc.id && e.name === name);
    if (found) return found.id;
    const el = { ...newElement({ kind: 'location', name, desc: vw.from }), viewOf: loc.id };
    elements = [...elements, el];
    return el.id;
  }) : [];
  const ids = [...new Set([...(payload.elementIds || []), ...extra, ...viewIds])];
  const next = { ...s, elements };
  const sheet = { place: payload.place, landmarks: payload.landmarks, views: payload.views, targets: payload.targets || [], start: payload.start, beats: payload.beats, against: payload.against, end: payload.end, ...(payload.story ? { story: payload.story } : {}), viewIds };
  const fields = { title: sc.title, quote: sc.text || '', seconds: payload.seconds, motion: tokenized(next, sceneMotion(payload), ids), audio: payload.sound, elementIds: ids, sheet, blocked: true };
  const blocked = sc.shots.find((sh) => sh.blocked);
    // a shot whose text the director edited keeps their words
  const shots = blocked ? sc.shots.map((sh) => (sh.id === blocked.id ? { ...sh, ...fields, ...(sh.edited ? { quote: sh.quote } : {}) } : sh)) : [...sc.shots, { ...newShot(fields), blocked: true }];
  return { ...next, scenes: next.scenes.map((x) => (x.id === sceneId ? { ...x, shots } : x)) };
};

export const containerLabel = (s, ref) => {
  if (ref.at === 'brief') return 'Script';
  if (ref.at === 'cut') return 'Cut';
  if (ref.at === 'unplaced') return 'Not on a shot';
  if (ref.at === 'element') return findElement(s, ref.id)?.name || 'Element';
  if (ref.at === 'scene') { const i = s.scenes.findIndex((x) => x.id === ref.sceneId); return i >= 0 ? `${pad2(i + 1)} ${s.scenes[i].title} · blocking` : 'Scene'; }
  const sh = findShot(s, ref.sceneId, ref.shotId);
  return sh ? `${pad2(shotNumber(s, sh.id))} ${sh.title}` : 'Shot';
};
