// THE REEL'S SOUND: its own soundtrack, and the spoken lines over it. Until the soundtrack is there, a bed
// under each colour phase and a cue on each cut are synthesised in the browser. Nothing is made before `unlock` (a click or a key). Every source is tracked and
// stopped: a seek drops the cues in flight, a pause freezes the clock, `dispose` closes the lot.

const LEVEL = 0.85;
const SNAP = 0.008;
const SOFT = 0.06;

// The beds. `tones`: [wave, Hz, level]; `air`: [filter, Hz, Q, level] of noise; `cut`: lowpass over the
// tones; `pulse`: [Hz, depth] of the level.
const BEDS = {
  warm_pulse: { tones: [['triangle', 82.4, 0.3], ['triangle', 123.6, 0.18], ['sine', 164.8, 0.12]], cut: 520, pulse: [1.1, 0.35], air: null },
  sterile_hum: { tones: [['sine', 120, 0.22], ['sine', 240.6, 0.12], ['sine', 1870, 0.012]], cut: 4000, pulse: [0.17, 0.12], air: ['highpass', 5200, 0.5, 0.02] },
  driving_tension: { tones: [['sawtooth', 55, 0.26], ['sawtooth', 58.3, 0.2], ['square', 110, 0.06]], cut: 340, pulse: [4.2, 0.7], air: null },
  raw_impact: { tones: [['sawtooth', 46.2, 0.34], ['sawtooth', 69.6, 0.22], ['square', 92.9, 0.1]], cut: 620, pulse: [0.7, 0.4], air: ['lowpass', 260, 0.7, 0.3] },
  hollow_air: { tones: [['sine', 98, 0.12], ['sine', 146.6, 0.06]], cut: 900, pulse: [0.13, 0.3], air: ['bandpass', 480, 1.6, 0.22] },
};

// Spoken lines come at any level, with silence before them: where the voice begins and ends in the
// recording (seconds), and the gain that brings it to speaking level without clipping.
const SPOKEN = { level: 0.2, peak: 0.95, window: 0.02, quiet: 0.1, lead: 0.04 };
const DIP = 0.4;
// The soundtrack is brought to one level, and starts again when it is this far (seconds) from the picture.
const SCORE = { level: 0.13, peak: 0.95, most: 12 };
const APART = 0.12;
export const voiceIn = (samples, rate) => {
  const size = Math.max(1, Math.round(rate * SPOKEN.window));
  const power = [];
  let peak = 0;
  for (let i = 0; i < samples.length; i += size) {
    let sum = 0;
    const end = Math.min(samples.length, i + size);
    for (let k = i; k < end; k += 1) { sum += samples[k] ** 2; peak = Math.max(peak, Math.abs(samples[k])); }
    power.push(sum / (end - i));
  }
  if (!peak) return { from: 0, until: 0, gain: 1 };
  // the voice is what is loud: its level is that of the loudest third
  const loud = [...power].sort((a, b) => b - a).slice(0, Math.ceil(power.length / 3));
  const level = Math.sqrt(loud.reduce((t, p) => t + p, 0) / loud.length);
  const heard = (p) => Math.sqrt(p) > level * SPOKEN.quiet;
  const last = power.length - 1 - [...power].reverse().findIndex(heard);
  return { from: Math.max(0, power.findIndex(heard) * SPOKEN.window - SPOKEN.lead), until: Math.min(samples.length / rate, (last + 1) * SPOKEN.window + SPOKEN.lead), gain: Math.min(SPOKEN.level / level, SPOKEN.peak / peak) };
};

const evened = (buffer) => {
  let [sum, peak, n] = [0, 0, 0];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) { const data = buffer.getChannelData(c); for (let i = 0; i < data.length; i += 1) { sum += data[i] ** 2; peak = Math.max(peak, Math.abs(data[i])); n += 1; } }
  return sum ? Math.min(SCORE.most, SCORE.level / Math.sqrt(sum / n), SCORE.peak / peak) : 1;
};

export const createSound = (Context = globalThis.AudioContext || globalThis.webkitAudioContext) => {
  let ctx = null;
  let master = null; // mute and pause
  let gate = null; // a silence_drop closes it: the bed only
  let under = null; // the bed's way to the gate: lower while a line is spoken
  let noise = null;
  let bed = null; // { mood, out, sources, detunes }
  let track = null; // the soundtrack: { url, zero: when its first moment is on the clock, out, sources }
  let hits = null; // the cues of the beats since the last seek: { out, sources }
  let muted = true;
  let paused = true;
  let turn = 0;
  let sleep = null;
  const live = new Set();
  const clips = new Map();

  const to = (param, value, tau) => { param.cancelScheduledValues(ctx.currentTime); param.setTargetAtTime(value, ctx.currentTime, tau); };
  const run = (source, group, from, until) => {
    live.add(source);
    group.add(source);
    source.onended = () => { live.delete(source); group.delete(source); source.disconnect(); };
    source.start(from);
    if (until) source.stop(until);
  };
  const gain = (value, into) => { const g = ctx.createGain(); g.gain.value = value; g.connect(into); return g; };
  const filter = (type, hz, q, into) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; f.connect(into); return f; };
  const hiss = (into) => { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; s.connect(into); return s; };
  const tone = (type, hz, into) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz; o.connect(into); return o; };
  // Fade a group out and stop everything in it.
  const drop = (group, tau) => {
    if (!group) return;
    to(group.out.gain, 0, tau);
    const end = ctx.currentTime + tau * 6;
    group.sources.forEach((s) => s.stop(end));
    const { out } = group;
    setTimeout(() => out.disconnect(), tau * 6000 + 200);
  };

  const lay = (mood) => {
    if (bed?.mood === mood) return;
    drop(bed, 0.09);
    bed = null;
    const b = BEDS[mood];
    if (!b) return;
    const t = ctx.currentTime;
    const sources = new Set();
    const out = gain(0, under);
    const swell = gain(1 - b.pulse[1] / 2, out);
    const low = filter('lowpass', b.cut, 0.7, swell);
    const detunes = b.tones.map(([type, hz, level]) => { const o = tone(type, hz, gain(level, low)); run(o, sources, t); return o.detune; });
    if (b.air) run(hiss(filter(b.air[0], b.air[1], b.air[2], gain(b.air[3], swell))), sources, t);
    const depth = ctx.createGain();
    depth.gain.value = b.pulse[1] / 2;
    depth.connect(swell.gain);
    run(tone('sine', b.pulse[0], depth), sources, t);
    out.gain.setTargetAtTime(0.5, t, 0.08);
    bed = { mood, out, sources, detunes };
  };

  // A struck sound: pitch falls from `hz` to `down`, level dies over `s` seconds.
  const strike = (type, hz, down, level, s, at) => {
    const g = gain(0, hits.out);
    const o = tone(type, hz, g);
    o.frequency.setValueAtTime(hz, at);
    o.frequency.exponentialRampToValueAtTime(down, at + s * 0.5);
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.0008, at + s);
    run(o, hits.sources, at, at + s + 0.02);
  };
  const crack = (type, hz, level, s, at) => {
    const g = gain(0, hits.out);
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.0008, at + s);
    run(hiss(filter(type, hz, 0.8, g)), hits.sources, at, at + s + 0.02);
  };
  const CUES = {
    sub_hit: (t) => { strike('sine', 130, 36, 1, 1.1, t); strike('triangle', 210, 70, 0.4, 0.3, t); crack('lowpass', 900, 0.5, 0.09, t); },
    sharp_tick: (t) => { crack('highpass', 3800, 0.55, 0.045, t); strike('square', 2300, 1500, 0.1, 0.04, t); },
    heartbeat: (t, s) => { for (let at = 0; at < s; at += 0.92) { strike('sine', 95, 44, 0.95, 0.24, t + at); strike('triangle', 150, 70, 0.22, 0.1, t + at); if (at + 0.2 < s) strike('sine', 80, 40, 0.6, 0.26, t + at + 0.2); } },
    // swells to the very cut and stops dead on it
    riser: (t, s) => {
      const g = gain(0, hits.out);
      g.gain.setValueAtTime(0.002, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + s);
      const f = filter('bandpass', 260, 1.4, g);
      f.frequency.setValueAtTime(260, t);
      f.frequency.exponentialRampToValueAtTime(6200, t + s);
      run(hiss(f), hits.sources, t, t + s);
      const o = tone('sawtooth', 70, gain(0.14, g));
      o.frequency.setValueAtTime(70, t);
      o.frequency.exponentialRampToValueAtTime(310, t + s);
      run(o, hits.sources, t, t + s);
    },
    drone_shift: (t, s) => bed?.detunes.forEach((d) => { d.cancelScheduledValues(t); d.setTargetAtTime(-500, t, Math.max(0.15, s / 3)); }),
    silence_drop: () => { to(gate.gain, 0, SNAP); drop(hits, SNAP); hits = { out: gain(1, master), sources: new Set() }; },
  };

  const load = (url) => {
    if (!clips.has(url)) {
      const clip = fetch(url).then((r) => { if (!r.ok) throw new Error(`The spoken line answered ${r.status}`); return r.arrayBuffer(); }).then((bytes) => ctx.decodeAudioData(bytes)).then((buffer) => ({ buffer, ...voiceIn(buffer.getChannelData(0), buffer.sampleRate) }));
      clips.set(url, clip);
      clip.catch(() => clips.delete(url));
    }
    return clips.get(url);
  };
  // The soundtrack at `at` seconds: one that is already there goes on.
  const follow = (url, at) => {
    const zero = ctx.currentTime - at;
    if (track && track.url === url && Math.abs(track.zero - zero) < APART) return track.ready;
    drop(track, SNAP);
    const mine = { url, zero, out: gain(1, under), sources: new Set() };
    track = mine;
    mine.ready = url ? load(url).then(({ buffer }) => {
      if (!ctx || track !== mine) return;
      const from = ctx.currentTime - zero;
      if (from >= buffer.duration) return;
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.connect(gain(evened(buffer), mine.out));
      live.add(s);
      mine.sources.add(s);
      s.onended = () => { live.delete(s); mine.sources.delete(s); s.disconnect(); };
      s.start(0, from);
    }) : undefined;
    return mine.ready;
  };
  const quiet = () => { drop(track, SNAP); track = null; };
  const speak = (url, offset) => {
    const mine = turn;
    return load(url).then(({ buffer, from, until, gain: loud }) => {
      const at = from + offset / 1000;
      if (!ctx || paused || mine !== turn || at >= until) return;
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.connect(gain(loud, hits.out));
      live.add(s);
      hits.sources.add(s);
      const { sources } = hits;
      s.onended = () => { live.delete(s); sources.delete(s); s.disconnect(); };
      s.start(0, at, until - at);
      to(under.gain, DIP, SOFT);
      under.gain.setTargetAtTime(1, ctx.currentTime + until - at, SOFT * 3);
    });
  };

  const flush = () => { if (!ctx) return; turn += 1; quiet(); to(under.gain, 1, SOFT); drop(hits, SNAP); hits = { out: gain(1, master), sources: new Set() }; };

  return {
    // Only from a click or a key. → whether there is sound to hear
    unlock: () => {
      if (ctx || !Context) return !!ctx;
      ctx = new Context();
      const press = ctx.createDynamicsCompressor();
      press.connect(ctx.destination);
      master = gain(0, press);
      gate = gain(1, master);
      under = gain(1, gate);
      hits = { out: gain(1, master), sources: new Set() };
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      return true;
    },
    // A beat begins, or is joined `offset` ms in: its bed, its cue, its line. No mood fades the bed out.
    // → a promise of its spoken line having begun, when it has one
    // `score` is the reel's soundtrack, and `at` where in it this is (ms): it stands for bed and cues.
    enter: ({ mood = '', cue = 'none', ms = 0, offset = 0, voice = '', score = '', at = 0 }) => {
      if (!ctx) return undefined;
      const t = ctx.currentTime;
      to(gate.gain, 1, SOFT);
      if (score) { lay(''); return Promise.all([follow(score, at / 1000), voice ? speak(voice, offset) : undefined]); }
      quiet();
      if (bed && bed.mood === mood) bed.detunes.forEach((d) => { d.cancelScheduledValues(t); d.setTargetAtTime(0, t, 0.1); });
      lay(mood);
      const left = (ms - offset) / 1000;
      const held = ['riser', 'drone_shift', 'silence_drop', 'heartbeat'].includes(cue);
      if (CUES[cue] && left > 0.05 && (held || offset < 120)) CUES[cue](t, left);
      return voice ? speak(voice, offset) : undefined;
    },
    // the reel changed under a beat that goes on
    under: ({ mood = '', score = '', at = 0 }) => { if (!ctx) return undefined; if (score) { lay(''); return follow(score, at / 1000); } quiet(); lay(mood); return undefined; },
    flush,
    play: () => {
      paused = false;
      if (!ctx) return;
      clearTimeout(sleep);
      ctx.resume();
      to(master.gain, muted ? 0 : LEVEL, SOFT / 2);
    },
    // The clock stops once the level is down, so what was sounding goes on from there.
    pause: () => {
      paused = true;
      if (!ctx) return;
      to(master.gain, 0, SNAP);
      clearTimeout(sleep);
      sleep = setTimeout(() => { if (paused) ctx?.suspend(); }, 60);
    },
    mute: (on) => { muted = on; if (ctx && !paused) to(master.gain, on ? 0 : LEVEL, SOFT / 2); },
    dispose: () => {
      if (!ctx) return;
      clearTimeout(sleep);
      turn += 1;
      live.forEach((s) => { try { s.stop(); } catch { /* it has not started, or is over */ } s.disconnect(); });
      live.clear();
      clips.clear();
      const old = ctx;
      ctx = null; bed = null; hits = null; track = null;
      paused = true;
      old.close();
    },
    // how many sources are sounding or waiting to
    sounding: () => live.size,
  };
};
