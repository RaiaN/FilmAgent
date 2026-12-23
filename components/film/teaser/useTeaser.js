import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createBrowserClient } from '../../../utils/film/core/client';
import { cutReel, describeBeats, drawAnchor, drawBeat, editTurn, mendNote, speakLine, startClip, waitClip } from '../../../utils/film/teaser/editor';
import { addTake, applyOperations, emptyBay, jobKey, landAnchor, landMedia, landVoice, packBay, restoreTake, unpackBay } from '../../../utils/film/teaser/model';

// THE EDIT BAY'S STATE, held by the page so pictures keep arriving while another tab is open: the
// reel, its takes, its talk, and the media being made. This page's copy is the one worked on; a newer
// saved copy (another window) is taken in while nothing is at work here.

// The browser keeps about six connections to the app, and the page polls on two of them.
export const PICTURES_AT_ONCE = 3;
const SAVE_AFTER_MS = 800;
const nothing = { beatIds: [], phaseId: '' };

const post = async (path, body) => {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error || `${path} answered ${res.status}`);
  return out;
};
const register = (body) => post('/api/film/preserve', body);
const keep = async (url) => (await post('/api/film/media', { url })).url;

export const useTeaser = ({ id, saved, loaded, save, saveScript, plates = {}, client: given = null, preserve = register }) => {
  const client = useMemo(() => given || createBrowserClient(), [given]);
  const [bay, setBay] = useState(emptyBay());
  const now = useRef(bay);
  const film = useRef(id);
  // '' | 'cut' | 'turn': what the editor is doing
  const [working, setWorking] = useState('');
  const [problem, setProblem] = useState('');
  const [saveProblem, setSaveProblem] = useState('');
  const [voiceProblem, setVoiceProblem] = useState('');
  // the beats the last change touched, to light them up once
  const [touched, setTouched] = useState({ ids: [], at: 0 });
  // what the next note is about: beats, or a phase
  const [selected, setSelected] = useState(nothing);
  // 'reel' | 'gallery': the reel playing, or its stills as a scroll
  const [view, setView] = useState('reel');

  const show = (next) => { now.current = next; setBay(next); };
  const outside = useRef({});
  outside.current = { save, saveScript, plates, preserve };
  const timer = useRef(null);
  const flush = useCallback((of) => {
    clearTimeout(timer.current);
    timer.current = null;
    return Promise.resolve(outside.current.save(of, packBay(now.current))).then(() => setSaveProblem(''), (e) => setSaveProblem(e.message));
  }, []);
  const put = useCallback((fn) => {
    show({ ...fn(now.current), at: Math.max(Date.now(), now.current.at + 1) });
    clearTimeout(timer.current);
    const of = film.current;
    timer.current = setTimeout(() => flush(of), SAVE_AFTER_MS);
  }, [flush]);

  // ---- the people and things that come back ----------------------------------------------------
  // Each has one picture, which goes with every beat that shows it: the film's own plate of that name,
  // or one drawn for the reel. Asked for by many beats, it is drawn once.
  const drawing = useRef(new Map());
  const anchorOf = useCallback(async (id) => {
    const of = film.current;
    const anchor = now.current.reel.characterAnchors.find((a) => a.id === id);
    if (!anchor) return null;
    if (anchor.imageUrl) return anchor;
    if (!drawing.current.has(id)) {
      const plate = Object.entries(outside.current.plates).find(([name]) => name.trim().toLowerCase() === anchor.name.toLowerCase())?.[1];
      drawing.current.set(id, Promise.resolve(plate || drawAnchor(anchor, { client, keep }))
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
      const { reel } = now.current;
      const beat = reel?.beats.find((b) => b.id === job.id && b.version === job.version);
      if (!beat || job.film !== film.current) { live.current.delete(jobKey(job)); continue; }
      lanes.current += 1;
      const land = (patch) => { if (job.film === film.current) put((b) => landMedia(b, job, patch)); };
      const over = (patch) => { if (job.film === film.current) live.current.delete(jobKey(job)); land(patch); };
      land({ status: 'generating' });
      Promise.all((beat.shows || []).map(anchorOf))
        .then((anchors) => drawBeat({ reel, beat, from: job.from, anchors: anchors.filter(Boolean) }, { client, keep }))
        .then((imageUrl) => over({ status: 'ready', imageUrl, drawnFor: reel.format, error: undefined }), (e) => over({ status: 'error', error: e.message || String(e) }))
        .finally(() => { lanes.current -= 1; pump(); });
    }
  }, [client, put, anchorOf]);
  // A beat with only the line of its picture is described first, in two calls at once, while the
  // pictures of who and what comes back are drawn: together they leave the page a free connection.
  const enqueue = useCallback((jobs) => {
    const { reel } = now.current;
    const mine = jobs.map((j) => ({ ...j, film: film.current }));
    mine.forEach((j) => live.current.add(jobKey(j)));
    const beatOf = (j) => reel.beats.find((b) => b.id === j.id);
    queue.current.push(...mine.filter((j) => beatOf(j)?.imagePrompt));
    pump();
    const undescribed = mine.filter((j) => beatOf(j) && !beatOf(j).imagePrompt);
    // one that fails is said by the beats that need it
    if (undescribed.length) reel.characterAnchors.slice(0, PICTURES_AT_ONCE).forEach((a) => anchorOf(a.id).catch(() => {}));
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
  }, [client, pump, put, anchorOf]);

  // ---- the spoken lines, made when the voice is on and never by a take coming back -------------------
  const speaking = useRef(new Set());
  const speak = useCallback(() => {
    const of = film.current;
    if (!now.current.voice) return;
    now.current.reel?.beats.filter((b) => b.voiceLine && !b.audioUrl).forEach((b) => {
      const key = `${b.id}:${b.voiceLine}`;
      if (speaking.current.has(key)) return;
      speaking.current.add(key);
      speakLine(b.voiceLine, { client })
        .then((url) => { if (film.current === of) put((x) => landVoice(x, { id: b.id, line: b.voiceLine }, url)); }, (e) => { if (film.current === of) setVoiceProblem(e.message || String(e)); })
        .finally(() => speaking.current.delete(key));
    });
  }, [client, put]);
  const setVoice = useCallback((on) => { setVoiceProblem(''); put((b) => ({ ...b, voice: on })); speak(); }, [put, speak]);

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
    film.current = id;
    queue.current = [];
    live.current = new Set();
    drawing.current = new Map();
    show(emptyBay());
    setWorking('');
    setProblem('');
    setSaveProblem('');
    setVoiceProblem('');
    setTouched({ ids: [], at: 0 });
    setSelected(nothing);
    setView('reel');
  }, [id, flush]);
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
    if (!out.pills.length) { put((b) => more(b, [])); return; }
    put(() => more(addTake(out.bay, note || out.pills.join(' · '), { merge: out.renders.length ? '' : merge }), out.pills));
    setTouched({ ids: out.touched, at: Date.now() });
    enqueue(out.renders);
    speak();
  }, [put, enqueue, speak]);

  // The same picture asked for again; one that has a still is drawn from it.
  const draw = useCallback((beats) => {
    const jobs = beats.map((b) => ({ id: b.id, version: b.version, from: b.imageUrl || null }));
    put((b) => jobs.reduce((acc, j) => landMedia(acc, j, { status: 'queued' }), b));
    enqueue(jobs);
  }, [put, enqueue]);

  const mend = useRef(() => {});
  const generate = useCallback(async ({ script, note = '', format }) => {
    const of = film.current;
    setWorking('cut');
    setProblem('');
    try {
      const kept = outside.current.saveScript(script);
      const [cut] = await Promise.all([cutReel({ script, note, format, seq: now.current.seq }, { client }), kept]);
      if (film.current !== of) return;
      put((b) => addTake({
        ...b,
        seq: cut.value.seq,
        reel: { id: `teaser-${of}`, sourceScript: String(script).trim(), ...(note.trim() ? { directorNote: note.trim() } : {}), format, ...cut.value.reel, updatedAt: Date.now() },
      }, note.trim() || 'First cut'));
      setSelected(nothing);
      setView('reel');
      draw(now.current.reel.beats);
      speak();
      if (cut.off.length) mend.current(cut.off);
    } catch (e) {
      if (film.current === of) setProblem(e.message || String(e));
    } finally {
      if (film.current === of) setWorking('');
    }
  }, [client, put, draw, speak]);

  // Notes are answered one at a time, each on the reel the one before left.
  const line = useRef(Promise.resolve());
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
        if (value.view) setView(value.view);
      } catch (e) {
        if (film.current === of) put(answer({ text: '', error: e.message || String(e), ...(mine ? { again: { text: note, ...about } } : {}) }));
      } finally {
        if (film.current === of) setWorking('');
      }
    });
    return line.current;
  }, [client, put, change]);
  const say = useCallback((text, { beatIds = [], phaseId = '', about = [] } = {}) => {
    count.current += 1;
    const mine = `m${Date.now()}-${count.current}`;
    put((b) => ({ ...b, chat: [...b.chat, { id: mine, who: 'director', text, about }] }));
    return turn({ beatIds, phaseId }, { note: text, mine });
  }, [put, turn]);
  // The rules a new cut breaks are put right by a turn of its own, while the reel already plays.
  mend.current = async (off) => turn({}, { note: await mendNote(off), shown: 'Tidied the first cut.', quiet: true });

  // A take comes back with the media it had: nothing is made.
  const restore = useCallback((takeId) => put((b) => restoreTake(b, takeId, live.current)), [put]);

  // Click one beat, or Shift+click several; a beat clicked again lets go.
  const pick = useCallback((beatId, many = false) => setSelected((s) => {
    const has = s.beatIds.includes(beatId);
    if (many) return { beatIds: has ? s.beatIds.filter((x) => x !== beatId) : [...s.beatIds, beatId], phaseId: '' };
    return has && s.beatIds.length === 1 ? nothing : { beatIds: [beatId], phaseId: '' };
  }), []);
  const pickPhase = useCallback((phaseId) => setSelected((s) => (s.phaseId === phaseId ? nothing : { beatIds: [], phaseId })), []);
  const letGo = useCallback(() => setSelected(nothing), []);

  return { bay, working, problem, saveProblem, voiceProblem, touched, selected, view, setView, generate, say, change, draw, bringToLife, restore, setVoice, pick, pickPhase, letGo };
};
