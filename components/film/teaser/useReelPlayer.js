import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createSound } from '../../../utils/film/teaser/sound';
import { scoreOf } from '../../../utils/film/teaser/model';
import { advance, ENDING, keepPlace, timelineOf } from '../../../utils/film/teaser/timeline';

// PLAYBACK: one clock for picture and sound. React draws only when the beat changes; whatever moves
// with the time (bars, the counter) listens through `onFrame`. An edit keeps the viewer's place.

const LONGEST_STEP_MS = 250;

export const useReelPlayer = ({ reel, voice = false, start = true, make = createSound }) => {
  const line = useMemo(() => timelineOf(reel), [reel]);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [loop, setLoop] = useState(true);
  // a reel starts silent, as in a feed, until the director asks for sound
  const [muted, setMuted] = useState(true);
  // which segment shows, and how many times one was entered: each entry is a fresh layer
  const [cut, setCut] = useState({ id: line.segments[0]?.id, before: null, visit: 0, jumped: true });
  const at = useRef({ index: 0, offset: 0 });
  const now = useRef({});
  now.current = { line, loop, voice, reel, playing };
  const sound = useRef(null);
  if (!sound.current) sound.current = make();
  const stale = useRef(true); // the sounds in flight belong to another place
  const listeners = useRef(new Set());

  const emit = () => listeners.current.forEach((fn) => fn({ ...at.current, total: now.current.line.total, segment: now.current.line.segments[at.current.index] }));
  const onFrame = useCallback((fn) => { listeners.current.add(fn); fn({ ...at.current, total: now.current.line.total, segment: now.current.line.segments[at.current.index] }); return () => listeners.current.delete(fn); }, []);
  const moodOf = (s) => (s?.beat ? now.current.reel.colorArc.find((p) => p.id === s.beat.phaseId)?.audioMood || '' : '');
  const track = (s) => ({ score: scoreOf(now.current.reel)?.url || '', at: (s?.start || 0) + at.current.offset });
  const hear = useCallback(() => {
    const s = now.current.line.segments[at.current.index];
    if (!s) return;
    stale.current = false;
    sound.current.enter({ mood: moodOf(s), cue: s.beat ? s.beat.soundCue : 'sub_hit', ms: s.ms, offset: at.current.offset, ...track(s), voice: now.current.voice ? s.beat?.audioUrl || '' : '' })?.catch((e) => console.error('[teaser] ', e.message));
  }, []);
  const show = useCallback((jumped) => {
    const s = now.current.line.segments[at.current.index];
    setCut((c) => ({ id: s?.id, before: c.id, visit: c.visit + 1, jumped }));
  }, []);

  useEffect(() => {
    if (!playing) return undefined;
    sound.current.play();
    if (stale.current) hear();
    let frame = null;
    let last = performance.now();
    const step = (t) => {
      const next = advance(now.current.line, at.current, Math.min(LONGEST_STEP_MS, Math.max(0, t - last)), now.current.loop);
      last = t;
      at.current = { index: next.index, offset: next.offset };
      if (next.cuts) { show(false); hear(); }
      emit();
      if (next.ended) { setPlaying(false); setEnded(true); stale.current = true; sound.current.flush(); return; }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(frame); sound.current.pause(); };
  }, [playing, hear, show]);

  const seek = useCallback((index, offset = 0) => {
    const { segments } = now.current.line;
    if (!segments.length) return;
    at.current = { index: Math.min(segments.length - 1, Math.max(0, index)), offset };
    setEnded(false);
    sound.current.flush();
    stale.current = true;
    show(true);
    if (now.current.playing) hear();
    emit();
  }, [hear, show]);
  // a beat still waiting for its picture is not in the line, and nothing jumps to it
  const jumpTo = useCallback((id) => { const i = now.current.line.segments.findIndex((s) => s.id === id); if (i >= 0) seek(i); }, [seek]);
  const step = useCallback((by) => { const n = now.current.line.segments.length; if (n) seek((at.current.index + by + n) % n); }, [seek]);
  const replay = useCallback(() => { seek(0); setPlaying(true); }, [seek]);
  const toggle = useCallback(() => { if (now.current.playing) setPlaying(false); else if (ended) replay(); else setPlaying(true); }, [ended, replay]);
  // Only from a click or a key: that is what lets a browser make sound.
  const setSound = useCallback((on) => {
    const fresh = on && sound.current.unlock();
    sound.current.mute(!on);
    setMuted(!on);
    if (fresh && now.current.playing) { sound.current.play(); sound.current.flush(); hear(); }
  }, [hear]);

  // An edit: the same beat, as far into it as before; the bed follows a changed phase at once.
  // Settled before anything is painted, and already true in the drawing that brings the new line.
  const was = useRef(line);
  const here = was.current === line ? cut : { ...cut, id: line.segments[keepPlace(was.current, line, at.current).index]?.id };
  useLayoutEffect(() => {
    if (was.current === line) return;
    const before = was.current.segments[at.current.index]?.id;
    at.current = keepPlace(was.current, line, at.current);
    was.current = line;
    const s = line.segments[at.current.index];
    if (s?.id !== before) { show(true); sound.current.flush(); stale.current = true; if (now.current.playing) hear(); } else if (now.current.playing) sound.current.under({ mood: moodOf(s), ...track(s) })?.catch((e) => console.error('[teaser] ', e.message));
    emit();
  }, [line, show, hear]);

  useEffect(() => { if (start) setPlaying(true); }, [start]);
  useEffect(() => {
    const hide = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener('visibilitychange', hide);
    const engine = sound.current;
    return () => { document.removeEventListener('visibilitychange', hide); engine.dispose(); };
  }, []);

  return { line, playing, ended, loop, setLoop, muted, setSound, cut: here, at, onFrame, seek, jumpTo, step, replay, toggle, pause: () => setPlaying(false), atEnding: here.id === ENDING };
};
