import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createBrowserClient } from '../../../utils/film/core/client';
import { anchorIn, asFirst, directionReel, keyBeats, landWords, lend, lenderOf, lookOf, mixedReel, nextKey, openStrip, reelOf, remadeReel, stripsOf } from '../../../utils/film/teaser/directions';
import { bannedWords, cutReel, describeBeats, drawAnchor, drawBeat, drawPlace, editTurn, mendNote, performScore, planDirections, planPlaces, planFits, planRemake, speakLine, startClip, waitClip, writeDirection, writeScore } from '../../../utils/film/teaser/editor';
import { itemsOf, ofReel } from '../../../utils/film/teaser/carry';
import { addBeside, addTake, applyOperations, blankReel, emptyBay, grown, jobKey, landAnchor, landMedia, landScore, landVoice, mediumOf, packBay, reelFor, restoreTake, scoreKey, scoreOf, scoresIn, settled, unpackBay } from '../../../utils/film/teaser/model';
import { DISPLAY } from './look';
import { saveVideo } from '../../../utils/film/teaser/video';
import { downloadMedia } from '../../../utils/film/mediaDownload';

// THE EDIT BAY'S STATE, held by the page so pictures keep arriving while another tab is open: the
// reel, its takes, its talk, and the media being made. This page's copy is the one worked on; a newer
// saved copy (another window) is taken in while nothing is at work here.

// A whole reel and the key beats of its other directions: the server makes them side by side, and the
// page waits on one connection.
export const PICTURES_AT_ONCE = 28;
const SAVE_AFTER_MS = 800;
// Several edits in a row get one soundtrack.
const COMPOSE_AFTER_MS = 2500;
const SCORES_TOLD = 6;
const nothing = { beatIds: [], phaseId: '' };
const busy = (b) => ['queued', 'generating'].includes(b.status);

const post = async (path, body) => {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error || `${path} answered ${res.status}`);
  return out;
};
const register = (body) => post('/api/film/preserve', body);
const keep = async (url) => (await post('/api/film/media', { url })).url;

export const useTeaser = ({ id, saved, loaded, save, saveScript, use = async () => {}, plates = {}, places = [], client: given = null, preserve = register, render = saveVideo, download = downloadMedia }) => {
  const client = useMemo(() => given || createBrowserClient(), [given]);
  const [bay, setBay] = useState(emptyBay());
  const now = useRef(bay);
  const film = useRef(id);
  // '' | 'cut' | 'turn': what the editor is doing
  const [working, setWorking] = useState('');
  const [problem, setProblem] = useState('');
  // the cut being written: when it was asked for, and with what
  const [asked, setAsked] = useState(null);
  const writing = useRef(null);
  // the other directions being made: { set, at, planning, problem, writing: { key: true }, failed: { key: why } }
  const [varying, setVarying] = useState(null);
  const [saveProblem, setSaveProblem] = useState('');
  const [voiceProblem, setVoiceProblem] = useState('');
  // the beats the last change touched, to light them up once
  const [touched, setTouched] = useState({ ids: [], at: 0 });
  // what the next note is about: beats, or a phase
  const [selected, setSelected] = useState(nothing);
  // 'reel' | 'gallery': the reel playing, or its stills as a scroll
  const [view, setView] = useState('reel');

  // what the reel on screen would bring into the film
  const [carry, setCarry] = useState(null);
  const held = useRef(null);
  // the video being rendered: { done: percent|null, problem }
  const [video, setVideo] = useState(null);
  const rendering = useRef(null);
  // the teaser being planned in another medium: { medium, problem }
  const [remaking, setRemaking] = useState(null);
  const showCarry = useCallback((next) => { held.current = next; setCarry(next); }, []);

  // what waits for the reel to come this far
  const waiting = useRef([]);
  const show = (next) => {
    now.current = next;
    setBay(next);
    const ready = waiting.current.filter((w) => w.test(next));
    if (!ready.length) return;
    waiting.current = waiting.current.filter((w) => !ready.includes(w));
    ready.forEach((w) => w.then());
  };
  const when = (test, then) => { if (test(now.current)) then(); else waiting.current.push({ test, then }); };
  const outside = useRef({});
  outside.current = { save, saveScript, use, plates, places, preserve };
  const timer = useRef(null);
  const flush = useCallback((of) => {
    clearTimeout(timer.current);
    timer.current = null;
    return Promise.resolve(outside.current.save(of, packBay(now.current))).then(() => setSaveProblem(''), (e) => setSaveProblem(e.message));
  }, []);
  const put = useCallback((fn) => {
    show({ ...fn(now.current), at: Math.max(Date.now(), now.current.at + 1) });
    clearTimeout(timer.current);
    timer.current = null;
    // a reel is kept once it is whole
    if (writing.current) return;
    const of = film.current;
    timer.current = setTimeout(() => flush(of), SAVE_AFTER_MS);
  }, [flush]);

  // ---- the people and things that come back ----------------------------------------------------
  // Each has one picture, which goes with every beat that shows it: the film's own plate of that name,
  // or one drawn for the reel. Asked for by many beats, it is drawn once.
  const drawing = useRef(new Map());
  const anchorOf = useCallback(async (id) => {
    const of = film.current;
    const found = anchorIn(now.current, id);
    if (!found) return null;
    const { anchor } = found;
    if (anchor.imageUrl) return anchor;
    if (!drawing.current.has(id)) {
      const plate = anchor.from === undefined && Object.entries(outside.current.plates).find(([name]) => name.trim().toLowerCase() === anchor.name.toLowerCase())?.[1];
      drawing.current.set(id, Promise.resolve(plate || drawAnchor(found, { client, keep }))
        .then((imageUrl) => { if (film.current === of) put((b) => landAnchor(b, id, imageUrl)); return { ...anchor, imageUrl }; }, (e) => { throw new Error(`The picture of ${anchor.name} did not come: ${e.message || e}`); })
        .finally(() => drawing.current.delete(id)));
    }
    return drawing.current.get(id);
  }, [client, put]);

  // ---- pictures ------------------------------------------------------------------------------
  // `live` are the jobs waiting or being drawn, by beat and version. A job whose beat has moved on
  // before it starts is dropped; one that has started lands only where that version still is.
  const queue = useRef([]);
  const live = useRef(new Set());
  const lanes = useRef(0);
  const pump = useCallback(() => {
    while (lanes.current < PICTURES_AT_ONCE && queue.current.length) {
      const job = queue.current.shift();
      const reel = reelOf(now.current, job);
      const beat = reel?.beats.find((b) => b.id === job.id);
      if (!beat || job.film !== film.current) { live.current.delete(jobKey(job)); continue; }
      lanes.current += 1;
      const land = (patch) => { if (job.film === film.current) put((b) => landMedia(b, job, patch)); };
      const over = (patch) => { if (job.film === film.current) live.current.delete(jobKey(job)); land(patch); };
      land({ status: 'generating' });
      const twin = job.twin || null;
      Promise.all((twin ? [] : beat.shows || []).map(anchorOf))
        .then((anchors) => drawBeat({ reel, beat, from: job.from, twin, anchors: anchors.filter(Boolean) }, { client, keep }))
        .then((imageUrl) => over({ status: 'ready', imageUrl, drawnFor: reel.format, error: undefined }), (e) => over({ status: 'error', error: e.message || String(e) }))
        .finally(() => { lanes.current -= 1; pump(); });
    }
  }, [client, put, anchorOf]);
  // A beat with only the line of its picture is described first, in two calls at once. With `borrow`, a
  // direction that keeps another's framings waits for that one's picture and starts from it.
  const enqueue = useCallback((jobs, { borrow = false } = {}) => {
    if (!jobs.length) return;
    const reel = reelOf(now.current, jobs[0]);
    const mine = jobs.map((j) => ({ ...j, film: film.current }));
    mine.forEach((j) => live.current.add(jobKey(j)));
    const beatOf = (j) => reel.beats.find((b) => b.id === j.id);
    mine.filter((j) => beatOf(j)?.imagePrompt).forEach((j) => {
      const lender = () => (borrow && !j.from ? lenderOf(now.current, j) : null);
      if (!lender()) { queue.current.push(j); return; }
      when(() => j.film !== film.current || !lender() || !busy(lender()), () => {
        if (j.film !== film.current) return;
        const from = lender();
        const held = from?.imageUrl && from.drawnFor === reelOf(now.current, j)?.format ? from : null;
        if (held && reel.direction.same) { live.current.delete(jobKey(j)); put((b) => lend(b, j, held)); return; }
        queue.current.push({ ...j, twin: held?.imageUrl });
        pump();
      });
    });
    pump();
    const undescribed = mine.filter((j) => beatOf(j) && !beatOf(j).imagePrompt);
    const half = Math.ceil(undescribed.length / 2);
    [undescribed.slice(0, half), undescribed.slice(half)].forEach((bare) => {
      if (!bare.length) return;
      describeBeats({ reel, ids: bare.map((j) => j.id) }, { client }).then((words) => {
        if (bare[0].film !== film.current) return;
        put((b) => bare.reduce((acc, j) => landMedia(acc, j, words.get(j.id)), b));
        queue.current.push(...bare);
        pump();
      }, (e) => {
        if (bare[0].film !== film.current) return;
        bare.forEach((j) => live.current.delete(jobKey(j)));
        put((b) => bare.reduce((acc, j) => landMedia(acc, j, { status: 'error', error: e.message || String(e) }), b));
      });
    });
  }, [client, pump, put]);

  // ---- the spoken lines, made when the voice is on and never by a take coming back -------------------
  const speaking = useRef(new Set());
  const speak = useCallback(() => {
    const of = film.current;
    if (!now.current.voice) return;
    now.current.reel?.beats.filter((b) => b.voiceLine && !b.audioUrl).forEach((b) => {
      const key = `${b.id}:${b.voiceLine}`;
      if (speaking.current.has(key)) return;
      speaking.current.add(key);
      speakLine(b, { client })
        .then((url) => { if (film.current === of) put((x) => landVoice(x, { id: b.id, line: b.voiceLine }, url)); }, (e) => { if (film.current === of) setVoiceProblem(e.message || String(e)); })
        .finally(() => speaking.current.delete(key));
    });
  }, [client, put]);
  const setVoice = useCallback((on) => { setVoiceProblem(''); put((b) => ({ ...b, voice: on })); speak(); }, [put, speak]);

  // ---- the soundtrack ------------------------------------------------------------------------------
  // Each reel has its own, for its beats as they are timed. The words are written one after another, so
  // each is told the ones before it; they are performed at the same time.
  const [composing, setComposing] = useState([]);
  const [soundProblem, setSoundProblem] = useState('');
  const scores = useRef(new Map());
  const told = useRef([]);
  const writers = useRef(Promise.resolve());
  const composer = useRef(null);
  const compose = useCallback((reel, { again = false } = {}) => {
    const key = scoreKey(reel);
    if (scores.current.has(key)) return scores.current.get(key);
    if (!again && scoreOf(reel)) return Promise.resolve();
    const of = film.current;
    const here = () => film.current === of && !!reelFor(now.current, key);
    setComposing((all) => [...all, key]);
    const words = writers.current.then(async () => {
      if (!here()) return '';
      const text = await writeScore({ reel, used: [...new Set([...scoresIn(now.current), ...told.current])].slice(-SCORES_TOLD) }, { client });
      if (film.current === of) told.current.push(text);
      return text;
    });
    writers.current = words.catch(() => {});
    const job = words.then((text) => (text && here() ? performScore(text, { client }) : null))
      .then((score) => { if (score && film.current === of) put((b) => landScore(b, key, score)); })
      .catch((e) => { if (film.current === of) setSoundProblem(e.message || String(e)); })
      .finally(() => { if (scores.current.get(key) === job) scores.current.delete(key); setComposing((all) => all.filter((k) => k !== key)); });
    scores.current.set(key, job);
    return job;
  }, [client, put]);
  const composeSoon = useCallback(() => {
    clearTimeout(composer.current);
    composer.current = setTimeout(() => { if (now.current.reel && !writing.current) { setSoundProblem(''); compose(now.current.reel); } }, COMPOSE_AFTER_MS);
  }, [compose]);
  useEffect(() => () => clearTimeout(composer.current), []);
  const newScore = useCallback(() => { setSoundProblem(''); return compose(now.current.reel, { again: true }); }, [compose]);

  // ---- a still brought to life, by its task: a reload goes on waiting for it --------------------------
  const following = useRef(new Set());
  const follow = useCallback((job, taskId) => {
    if (following.current.has(taskId)) return;
    following.current.add(taskId);
    const of = film.current;
    const land = (patch) => { if (film.current === of) put((b) => landMedia(b, job, { videoTask: undefined, ...patch })); };
    waitClip(taskId, { client, keep }).then((videoUrl) => land({ videoUrl }), (e) => land({ clipError: e.message || String(e) }));
  }, [client, put]);
  const bringToLife = useCallback(async (beat) => {
    const of = film.current;
    const job = { id: beat.id, version: beat.version };
    const land = (patch) => { if (film.current === of) put((b) => landMedia(b, job, patch)); };
    land({ videoTask: 'starting', clipError: undefined });
    try {
      const taskId = await startClip({ reel: now.current.reel, beat }, { client, preserve: outside.current.preserve });
      land({ videoTask: taskId });
      if (film.current === of) follow(job, taskId);
    } catch (e) { land({ videoTask: undefined, clipError: e.message || String(e) }); }
  }, [client, put, follow]);

  // ---- the film ---------------------------------------------------------------------------------
  useEffect(() => {
    // what was not saved yet belongs to the film being left
    if (film.current !== id && timer.current) flush(film.current);
    writing.current?.abort();
    writing.current = null;
    setAsked(null);
    setVarying(null);
    showCarry(null);
    setRemaking(null);
    rendering.current?.abort();
    waiting.current = [];
    film.current = id;
    queue.current = [];
    live.current = new Set();
    drawing.current = new Map();
    show(emptyBay());
    setWorking('');
    setProblem('');
    setSaveProblem('');
    setVoiceProblem('');
    setSoundProblem('');
    clearTimeout(composer.current);
    scores.current = new Map();
    told.current = [];
    setComposing([]);
    setTouched({ ids: [], at: 0 });
    setSelected(nothing);
    setView('reel');
  }, [id, flush, showCarry]);
  useEffect(() => {
    if (!loaded || !saved || working || live.current.size || timer.current) return;
    if ((saved.at || 0) <= now.current.at) return;
    show(unpackBay(saved));
    now.current.reel?.beats.filter((b) => b.videoTask && b.videoTask !== 'starting').forEach((b) => follow(b, b.videoTask));
  }, [saved, loaded, working, bay, follow]);
  useEffect(() => () => { if (timer.current) flush(film.current); }, [flush]);

  // ---- what the director does ------------------------------------------------------------------------
  // One change: applied to the reel as it stands, kept as a take, its pictures asked for.
  const change = useCallback((operations, { note = '', merge = '', more = (b) => b } = {}) => {
    const out = applyOperations(now.current, operations);
    const retimed = scoreKey(out.bay.reel) !== scoreKey(now.current.reel);
    if (!out.pills.length) { put((b) => more(b, [])); return; }
    put(() => more(addTake(out.bay, note || out.pills.join(' · '), { merge: out.renders.length ? '' : merge }), out.pills));
    setTouched({ ids: out.touched, at: Date.now() });
    enqueue(out.renders);
    speak();
    if (retimed) composeSoon();
  }, [put, enqueue, speak, composeSoon]);

  // The same picture asked for again; one that has a still is drawn from it.
  const draw = useCallback((beats) => {
    const jobs = beats.map((b) => ({ id: b.id, version: b.version, from: b.imageUrl || null }));
    put((b) => jobs.reduce((acc, j) => landMedia(acc, j, { status: 'queued' }), b));
    enqueue(jobs, { borrow: true });
  }, [put, enqueue]);

  // ---- the other directions ----------------------------------------------------------------------
  // The beats of a direction that have their words and no picture. Beside the stage only its key beats
  // are drawn; on it, all of them.
  const drawNew = useCallback((takeId) => {
    const s = stripsOf(now.current).find((x) => x.takeId === takeId);
    if (!s) return;
    const key = keyBeats(s.reel);
    const on = now.current.takeId === takeId;
    const jobs = s.reel.beats.filter((b) => b.status === 'idle' && !b.imageUrl && b.imagePrompt && (on || key.includes(b.id))).map((b) => ({ id: b.id, version: b.version, from: null }));
    if (!jobs.length) return;
    put((b) => jobs.reduce((acc, j) => landMedia(acc, j, { status: 'queued' }), b));
    enqueue(jobs, { borrow: true });
  }, [put, enqueue]);
  // A direction's own words, its pictures asked for as they come. `looks` are what differs in it.
  const writeStrip = useCallback(async (set, key, looks) => {
    const of = film.current;
    const find = () => (film.current === of && now.current.reel?.direction?.set === set ? stripsOf(now.current).find((s) => s.key === key) : null);
    const mark = (patch) => setVarying((v) => (v?.set === set ? patch(v) : v));
    const without = (all, k) => Object.fromEntries(Object.entries(all).filter(([x]) => x !== k));
    mark((v) => ({ ...v, writing: { ...v.writing, [key]: true }, failed: without(v.failed, key) }));
    try {
      const banned = await bannedWords();
      const start = find();
      if (!start) return;
      const draw = () => { const s = find(); if (s) drawNew(s.takeId); };
      const rows = await writeDirection({ reel: start.reel, looks }, { client, onRows: (some) => { if (film.current !== of) return; put((b) => landWords(b, { set, key }, some, banned)); draw(); } });
      if (film.current !== of) return;
      put((b) => landWords(b, { set, key }, rows, banned, true));
      draw();
      const whole = find();
      if (whole) compose(whole.reel);
      mark((v) => ({ ...v, writing: without(v.writing, key) }));
    } catch (e) {
      mark((v) => ({ ...v, writing: without(v.writing, key), failed: { ...v.failed, [key]: { why: e.message || String(e), looks } } }));
    }
  }, [client, put, drawNew, compose]);
  // The reel on screen becomes direction A, and three more are made from it. `plan` may be on its way already.
  const vary = useCallback(async (looks, plan = null) => {
    const of = film.current;
    const { reel, seq } = now.current;
    if (!looks.length || !reel) return;
    setSoundProblem('');
    // asked again after a plan that did not come, the set is the same
    const alone = !!reel.direction && stripsOf(now.current).length === 1;
    const set = alone ? reel.direction.set : `s${seq + 1}`;
    const here = () => film.current === of && now.current.reel?.direction?.set === set;
    if (!alone) put((b) => asFirst({ ...b, seq: seq + 1 }, { set }, addTake));
    compose(now.current.reel);
    setVarying({ set, at: Date.now(), looks, planning: true, problem: '', writing: {}, failed: {} });
    const strips = [];
    // each direction stands beside the first as soon as it is planned, and its beats are written at once
    const take = (made) => {
      if (!here()) return;
      const named = (r) => (r?.direction?.set === set && r.direction.key === 'A' ? { ...r, direction: { ...r.direction, name: r.direction.name || made.first.name, looks: { ...made.first.looks, ...r.direction.looks } } } : r);
      put((b) => ({ ...b, reel: named(b.reel), takes: b.takes.map((k) => ({ ...k, reel: named(k.reel) })) }));
      made.directions.slice(strips.length).forEach((d) => {
        const base = stripsOf(now.current).find((s) => s.key === 'A').reel;
        const key = nextKey(now.current);
        const out = directionReel(base, d, { key, seq: now.current.seq });
        put((b) => addBeside({ ...b, seq: out.seq }, out.reel, `${key} · ${d.name}`));
        // a new cast is drawn while the beats are written; one that fails is said by the beats that need it
        out.reel.characterAnchors.filter((a) => !a.imageUrl).forEach((a) => anchorOf(a.id).catch(() => {}));
        strips.push(writeStrip(set, key, looks));
      });
    };
    try {
      let made = plan && await plan;
      if (made?.error) throw made.error;
      if (!made || !planFits(made, reel, looks)) made = await planDirections({ reel, looks }, { client, onPlan: take });
      take(made);
      setVarying((v) => (v?.set === set ? { ...v, planning: false } : v));
      await Promise.all(strips);
    } catch (e) {
      if (film.current === of) setVarying((v) => (v?.set === set ? { ...v, planning: false, problem: e.message || String(e) } : v));
    }
  }, [client, put, writeStrip, anchorOf, compose]);
  // Another direction on the stage, at the same moment; the pictures it still lacks are asked for.
  const open = useCallback((takeId) => {
    if (takeId === now.current.takeId) return;
    put((b) => openStrip(b, takeId, (r) => settled(r, live.current)));
    setSelected(nothing);
    drawNew(takeId);
    speak();
  }, [put, drawNew, speak]);
  const mix = useCallback((m) => {
    const out = mixedReel(now.current, m);
    const { set, key } = out.reel.direction;
    put((b) => addBeside({ ...b, seq: out.seq }, out.reel, `${key} · ${m.name}`));
    setVarying((v) => (v?.set === set ? v : { set, at: Date.now(), looks: [], planning: false, problem: '', writing: {}, failed: {} }));
    open(now.current.on[key]);
    if (out.looks.length) writeStrip(set, key, out.looks); else compose(now.current.reel);
  }, [put, open, writeStrip, compose]);
  // The same teaser in another medium or look, as a direction beside this one: planned in one call, then
  // who comes back made anew from the picture they have, and each beat drawn from its words.
  const remake = useCallback(async ({ medium, look = '' }) => {
    const of = film.current;
    if (!now.current.reel.direction) put((b) => asFirst({ ...b, seq: b.seq + 1 }, { set: `s${b.seq + 1}`, name: mediumOf(b.reel) }, addTake));
    const { reel } = now.current;
    const made = { medium: medium || mediumOf(reel), look };
    setRemaking({ ...made, problem: '' });
    try {
      const plan = await planRemake({ reel, ...made }, { client });
      if (film.current !== of) return;
      setRemaking(null);
      // a teaser cut meanwhile is another one
      const base = now.current.reel?.direction?.set === reel.direction.set && stripsOf(now.current).find((s) => s.key === reel.direction.key)?.reel;
      if (!base) return;
      const key = nextKey(now.current);
      const out = remadeReel(base, plan, { ...made, key, seq: now.current.seq });
      put((b) => addBeside({ ...b, seq: out.seq }, out.reel, `${key} · ${plan.name}`));
      open(now.current.on[key]);
      compose(now.current.reel);
    } catch (e) { if (film.current === of) setRemaking({ ...made, problem: e.message || String(e) }); }
  }, [client, put, open, compose]);
  // ---- into the film -----------------------------------------------------------------------------
  // What the reel on screen would bring into the film: its people and things, its places drawn empty, its
  // pictures. The director reads it and says what goes. Asked for once for a reel as it stands.
  const patchCarry = useCallback((of, fn) => { if (held.current?.of === of) showCarry(fn(held.current)); }, [showCarry]);
  const patchItem = useCallback((of, key, patch) => patchCarry(of, (c) => ({ ...c, items: c.items.map((x) => (x.key === key ? { ...x, ...patch } : x)) })), [patchCarry]);
  const drawItem = useCallback((of, key) => {
    const item = held.current?.items.find((x) => x.key === key);
    if (!item) return;
    patchItem(of, key, { status: 'generating', error: undefined });
    const made = item.place ? drawPlace({ ...item.place, reel: held.current.reel }, { client, keep }) : anchorOf(item.anchor).then((a) => a.imageUrl);
    made.then((url) => patchItem(of, key, { status: 'ready', url }), (e) => patchItem(of, key, { status: 'error', error: e.message || String(e) }));
  }, [client, anchorOf, patchItem]);
  const findPlaces = useCallback((of, reel) => {
    patchCarry(of, (c) => ({ ...c, finding: true, lost: '' }));
    const { places: known } = outside.current;
    planPlaces({ reel, known }, { client }).then((all) => {
      const fresh = all.filter((p) => !known.some((k) => k.toLowerCase() === p.name.toLowerCase()));
      patchCarry(of, (c) => ({ ...c, finding: false, items: [...c.items, ...fresh.map((p) => ({ key: `place:${p.name}`, kind: 'location', name: p.name, description: p.words, place: p, status: 'generating', on: true }))] }));
      fresh.forEach((p) => drawItem(of, `place:${p.name}`));
    }, (e) => patchCarry(of, (c) => ({ ...c, finding: false, lost: e.message || String(e) })));
  }, [client, drawItem, patchCarry]);
  const openCarry = useCallback(() => {
    const { reel } = now.current;
    const of = ofReel(reel);
    if (held.current?.of === of) { showCarry({ ...held.current, open: true }); return; }
    const items = itemsOf(reel, outside.current.plates);
    showCarry({ of, reel, open: true, style: lookOf(reel), styleOn: true, items, finding: false, lost: '', problem: '', saving: false });
    items.filter((x) => x.status !== 'ready').forEach((x) => drawItem(of, x.key));
    findPlaces(of, reel);
  }, [showCarry, drawItem, findPlaces]);
  const closeCarry = useCallback(() => showCarry({ ...held.current, open: false }), [showCarry]);
  const flip = useCallback((key) => showCarry(key === 'style' ? { ...held.current, styleOn: !held.current.styleOn } : { ...held.current, items: held.current.items.map((x) => (x.key === key ? { ...x, on: !x.on } : x)) }), [showCarry]);
  // one picture asked for again, or the places looked for again
  const retryCarry = useCallback((key = '') => { const { of, reel } = held.current; if (key) drawItem(of, key); else findPlaces(of, reel); }, [drawItem, findPlaces]);
  const useCarry = useCallback(async () => {
    const { of, reel, style, styleOn, items } = held.current;
    patchCarry(of, (c) => ({ ...c, saving: true, problem: '' }));
    try {
      await outside.current.use({ ...(style && styleOn ? { medium: mediumOf(reel), style } : {}), items: items.filter((x) => x.on && x.url).map(({ kind, name, url, description }) => ({ kind, name, url, description })) });
      patchCarry(of, (c) => ({ ...c, saving: false, open: false }));
    } catch (e) { patchCarry(of, (c) => ({ ...c, saving: false, problem: e.message || String(e) })); }
  }, [patchCarry]);
  // The reel on screen as an MP4: kept in the film and downloaded.
  const toVideo = useCallback(async (name) => {
    const of = film.current;
    const stop = new AbortController();
    rendering.current = stop;
    const mine = (next) => { if (rendering.current === stop) setVideo(next); };
    setVideo({ done: 0, problem: '' });
    let shown = 0;
    try {
      const { voice } = now.current;
      const key = scoreKey(now.current.reel);
      await compose(now.current.reel);
      if (stop.signal.aborted || film.current !== of) { mine(null); return; }
      const reel = reelFor(now.current, key);
      const out = await render({ reel, voice, font: DISPLAY, signal: stop.signal, onProgress: (p) => { const done = Math.floor(p * 100); if (done !== shown) { shown = done; mine({ done, problem: '' }); } } });
      if (film.current !== of) return;
      await outside.current.use({ items: [{ kind: 'video', name, ...out }] });
      await download(out.url, name);
      mine(null);
    } catch (e) { mine(e.name === 'AbortError' ? null : { done: null, problem: e.message || String(e) }); } finally { if (rendering.current === stop) rendering.current = null; }
  }, [render, download, compose]);
  const stopVideo = useCallback(() => rendering.current?.abort(), []);

  const mend = useRef(() => {});
  // Notes wait for each other, and for the cut being written.
  const line = useRef(Promise.resolve());
  // A cut: the reel grows here while it is written, each beat's picture asked for as the beat comes,
  // and becomes a take when it is whole. Stopped or failed, the reel that was there is back.
  const generate = useCallback(async ({ script, note = '', medium = '', look = '', format, looks = [] }) => {
    const of = film.current;
    const before = now.current;
    const stop = new AbortController();
    writing.current = stop;
    const here = () => film.current === of && writing.current === stop;
    let over = () => {};
    line.current = line.current.then(() => new Promise((r) => { over = r; }));
    setWorking('cut');
    setProblem('');
    setAsked({ note, format, looks, at: Date.now() });
    setVarying(null);
    // the other directions are planned as soon as this one has its colours and its cast
    let plan = null;
    setSelected(nothing);
    setView('reel');
    const mine = { id: `teaser-${of}`, sourceScript: String(script).trim(), ...(note.trim() ? { directorNote: note.trim() } : {}), ...(medium ? { medium } : {}), look, format };
    show({ ...before, reel: blankReel(mine) });
    const grow = (next) => {
      const had = new Set([...now.current.reel.beats, ...now.current.reel.characterAnchors].map((x) => x.id));
      put((b) => ({ ...b, reel: grown(b.reel, next) }));
      const { reel } = now.current;
      // one that fails is said by the beats that need it
      reel.characterAnchors.filter((x) => !had.has(x.id)).forEach((x) => anchorOf(x.id).catch(() => {}));
      enqueue(reel.beats.filter((b) => !had.has(b.id)).map((b) => ({ id: b.id, version: b.version, from: null })));
      if (looks.length && !plan && reel.beats.length) plan = planDirections({ reel, looks }, { client }).catch((error) => ({ error }));
    };
    try {
      const kept = outside.current.saveScript(script);
      const [cut] = await Promise.all([cutReel({ script, note, medium, look, format, seq: before.seq }, { client, signal: stop.signal, onReel: (next) => { if (here()) grow(next); } }), kept]);
      if (!here()) return;
      grow(cut.value.reel);
      writing.current = null;
      put((b) => addTake({ ...b, seq: cut.value.seq, reel: { ...b.reel, updatedAt: Date.now() } }, note.trim() || 'First cut'));
      speak();
      // what is not varied is the same in all of them, so the others start from a tidied reel
      const tidied = cut.off.length ? mend.current(cut.off) : null;
      Promise.resolve(tidied).then(() => { if (film.current === of) compose(now.current.reel); });
      if (looks.length) Promise.resolve(tidied).then(() => { if (film.current === of) vary(looks, plan); });
    } catch (e) {
      if (!here()) return;
      stop.abort();
      writing.current = null;
      live.current = new Set();
      show({ ...before, chat: now.current.chat });
      if (e.name !== 'AbortError') setProblem(e.message || String(e));
    } finally {
      over();
      if (film.current === of && !writing.current) setWorking('');
    }
  }, [client, put, enqueue, anchorOf, speak, vary, compose]);
  const stopCut = useCallback(() => writing.current?.abort(), []);

  // Notes are answered one at a time, each on the reel the one before left.
  const count = useRef(0);
  const turn = useCallback((about, { note, mine = '', shown = note, quiet = false }) => {
    const of = film.current;
    count.current += 1;
    const id = `a${Date.now()}-${count.current}`;
    const answer = (m) => (b) => ({ ...b, chat: [...b.chat, { id, who: 'editor', ...m }] });
    line.current = line.current.then(async () => {
      if (film.current !== of) return;
      setWorking('turn');
      try {
        const { chat } = now.current;
        const before = mine ? chat.slice(0, chat.findIndex((m) => m.id === mine)) : chat;
        const { value, off } = await editTurn({ bay: { ...now.current, chat: before }, note, ...about }, { client });
        if (film.current !== of) return;
        change(value.operations, { note: shown, more: (b, pills) => answer({ text: quiet ? shown : value.editorNote, pills, chips: value.followupChips, ...(off.length ? { off } : {}) })(b) });
        if (value.mix) mix(value.mix);
        if (value.remake) await remake(value.remake);
        if (value.view) setView(value.view);
      } catch (e) {
        if (film.current === of) put(answer({ text: '', error: e.message || String(e), ...(mine ? { again: { text: note, ...about } } : {}) }));
      } finally {
        if (film.current === of) setWorking('');
      }
    });
    return line.current;
  }, [client, put, change, mix, remake]);
  const say = useCallback((text, { beatIds = [], phaseId = '', about = [] } = {}) => {
    count.current += 1;
    const mine = `m${Date.now()}-${count.current}`;
    put((b) => ({ ...b, chat: [...b.chat, { id: mine, who: 'director', text, about }] }));
    return turn({ beatIds, phaseId }, { note: text, mine });
  }, [put, turn]);
  // The rules a new cut breaks are put right by a turn of its own, while the reel already plays.
  mend.current = async (off) => turn({}, { note: await mendNote(off), shown: 'Tidied the first cut.', quiet: true });

  // A take comes back with the media it had: nothing is made.
  const restore = useCallback((takeId) => { put((b) => restoreTake(b, takeId, live.current)); drawNew(takeId); }, [put, drawNew]);

  // Click one beat, or Shift+click several; a beat clicked again lets go.
  const pick = useCallback((beatId, many = false) => setSelected((s) => {
    const has = s.beatIds.includes(beatId);
    if (many) return { beatIds: has ? s.beatIds.filter((x) => x !== beatId) : [...s.beatIds, beatId], phaseId: '' };
    return has && s.beatIds.length === 1 ? nothing : { beatIds: [beatId], phaseId: '' };
  }), []);
  const pickPhase = useCallback((phaseId) => setSelected((s) => (s.phaseId === phaseId ? nothing : { beatIds: [], phaseId })), []);
  const letGo = useCallback(() => setSelected(nothing), []);

  return { bay, working, asked, varying, vary, writeStrip, open, carry, openCarry, closeCarry, flip, retryCarry, useCarry, video, toVideo, stopVideo, remake, remaking, stopCut, problem, saveProblem, voiceProblem, soundProblem, composing, newScore, touched, selected, view, setView, generate, say, change, draw, bringToLife, restore, setVoice, pick, pickPhase, letGo };
};
