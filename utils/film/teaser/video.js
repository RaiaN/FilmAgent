// THE REEL AS A VIDEO FILE, rendered in this browser and by no model: every frame drawn from the same
// timeline, moves, cuts and captions as the stage, the sound by the same engine, and the browser's own
// H.264 encoder. The server only puts the two into one MP4.
import { arrivalAt, eased, moveAt, segmentAt, timelineOf } from './timeline';
import { scoreOf } from './model';
import { createSound } from './sound';

export const FPS = 30;
const LONG_SIDE = 1920;
const BITS = 16e6;
const KEYFRAME_EVERY = 60;
const IN_FLIGHT = 6;
const RATE = 48000;
// H.264 High, level 4.0: 1080p at 30 frames, as a plain stream the server can wrap.
const CODEC = { codec: 'avc1.640028', avc: { format: 'annexb' }, bitrate: BITS, framerate: FPS };
// The stage's blur is meant for a picture about this wide.
const STAGE_WIDTH = 960;
const LINE_MS = 160;

export const sizeOf = (format) => { const [w, h] = format.split(':').map(Number); return w > h ? [LONG_SIDE, Math.round((LONG_SIDE * h) / w)] : [Math.round((LONG_SIDE * w) / h), LONG_SIDE]; };

// ---- the words ------------------------------------------------------------------------------------
// As few lines as fit, and those as even as they can be. Chinese, Japanese and Korean break anywhere.
const PIECE = /[\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]|[^\s\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]+\s*|\s+/g;
export const wrapped = (text, widest, measure) => {
  const pieces = String(text).trim().match(PIECE) || [];
  const at = (limit) => {
    const lines = [''];
    pieces.forEach((p) => { const last = lines[lines.length - 1]; if (last && measure((last + p).trimEnd()) > limit) lines.push(p); else lines[lines.length - 1] = last + p; });
    return lines.map((l) => l.trim());
  };
  const count = at(widest).length;
  if (count === 1) return at(widest);
  let [lo, hi] = [0, widest];
  for (let i = 0; i < 12; i += 1) { const mid = (lo + hi) / 2; const lines = at(mid); if (lines.length > count || lines.some((l) => measure(l) > widest)) lo = mid; else hi = mid; }
  return at(hi);
};
const LINE_IN = 'cubic-bezier(.2,.9,.2,1)';
const drawWords = (g, { text, size, middle = null, bottom = null, side, font, since }) => {
  const W = g.canvas.width;
  const p = eased(LINE_IN, Math.min(1, since / LINE_MS));
  g.save();
  g.font = `700 ${size}px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  const lines = wrapped(text, W * (1 - 2 * side), (t) => g.measureText(t).width);
  const step = size * 1.12;
  const top = middle !== null ? middle - ((lines.length - 1) * step) / 2 : bottom - (lines.length - 0.5) * step;
  g.globalAlpha = p;
  const by = 0.985 + 0.015 * p;
  g.translate(W / 2, top + ((lines.length - 1) * step) / 2 + (1 - p) * 12 * (W / STAGE_WIDTH));
  g.scale(by, by);
  [[size * 0.36, 0.85, size * 0.04], [size * 0.06, 0.7, 0]].forEach(([blur, dark, down]) => {
    if (middle !== null) return;
    g.shadowColor = `rgba(0,0,0,${dark})`; g.shadowBlur = blur; g.shadowOffsetY = down;
    lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * step));
  });
  g.shadowColor = 'transparent';
  lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * step));
  g.restore();
};

// ---- the pictures ---------------------------------------------------------------------------------
const stillOf = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`A picture of the reel answered ${res.status}`);
  return createImageBitmap(await res.blob());
};
const once = (el, good) => new Promise((res, rej) => { el.addEventListener(good, res, { once: true }); el.addEventListener('error', () => rej(new Error('A clip of the reel did not open.')), { once: true }); });
const clipOf = async (url) => {
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto'; v.src = url;
  await once(v, 'loadeddata');
  return v;
};
const seekTo = async (v, seconds) => { const t = seconds % Math.max(0.05, v.duration - 0.05); if (Math.abs(v.currentTime - t) < 0.001) return; const there = once(v, 'seeked'); v.currentTime = t; await there; };

// One beat's picture, `offset` ms into it, over the whole frame.
const drawBeat = (g, media, beat, offset, ms) => {
  const { width: W, height: H } = g.canvas;
  const [w, h] = [media.videoWidth || media.width, media.videoHeight || media.height];
  const m = moveAt(beat, Math.min(1, offset / ms));
  const fill = Math.max(W / w, H / h) * m.scale;
  g.save();
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.translate(W / 2 + (m.x / 100) * W, H / 2 + (m.y / 100) * H);
  g.rotate((m.turn * Math.PI) / 180);
  g.drawImage(media, (-w * fill) / 2, (-h * fill) / 2, w * fill, h * fill);
  g.restore();
};

// ---- the sound ------------------------------------------------------------------------------------
// The stage's own engine on a clock that stops at every cut, where the next beat is entered.
export const renderSound = async ({ reel, line, voice, Context = globalThis.OfflineAudioContext }) => {
  const offline = new Context(2, Math.ceil((line.total / 1000) * RATE), RATE);
  const go = offline.resume.bind(offline);
  offline.resume = () => Promise.resolve();
  const sound = createSound(function Offline() { return offline; });
  sound.unlock();
  sound.mute(false);
  const failed = [];
  const score = scoreOf(reel);
  line.segments.forEach((s, i) => {
    offline.suspend(s.start / 1000).then(async () => {
      try {
        if (i === 0) sound.play();
        const mood = reel.colorArc.find((p) => p.id === s.beat?.phaseId)?.audioMood || '';
        await sound.enter({ mood, cue: s.beat ? s.beat.soundCue : 'sub_hit', ms: s.ms, score: score?.url || '', at: s.start, voice: voice ? s.beat?.audioUrl || '' : '' });
      } catch (e) { failed.push(e); }
      go();
    });
  });
  const buffer = await offline.startRendering();
  if (failed.length) throw failed[0];
  return buffer;
};
// 16-bit PCM in a WAV.
export const wavOf = (buffer) => {
  const channels = [0, 1].map((c) => buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)));
  const bytes = new DataView(new ArrayBuffer(44 + buffer.length * 4));
  const text = (at, t) => [...t].forEach((c, i) => bytes.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); bytes.setUint32(4, 36 + buffer.length * 4, true); text(8, 'WAVEfmt '); bytes.setUint32(16, 16, true);
  bytes.setUint16(20, 1, true); bytes.setUint16(22, 2, true); bytes.setUint32(24, buffer.sampleRate, true); bytes.setUint32(28, buffer.sampleRate * 4, true);
  bytes.setUint16(32, 4, true); bytes.setUint16(34, 16, true); text(36, 'data'); bytes.setUint32(40, buffer.length * 4, true);
  for (let i = 0; i < buffer.length; i += 1) channels.forEach((c, k) => bytes.setInt16(44 + i * 4 + k * 2, Math.max(-1, Math.min(1, c[i])) * 32767, true));
  return new Uint8Array(bytes.buffer);
};

// ---- the file -------------------------------------------------------------------------------------
const breath = () => new Promise((r) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); r(); }; port2.postMessage(0); });
const stopped = () => Object.assign(new Error('Stopped.'), { name: 'AbortError' });

// → { url, seconds, width, height } of an MP4 in the media store. `onProgress(0 to 1)`.
export const saveVideo = async ({ reel, voice = false, font, onProgress = () => {}, signal }) => {
  const line = timelineOf(reel);
  const [width, height] = sizeOf(reel.format);
  const can = globalThis.VideoEncoder && globalThis.OfflineAudioContext?.prototype.suspend && (await VideoEncoder.isConfigSupported({ ...CODEC, width, height })).supported;
  if (!can) throw new Error('This browser cannot render a video. Open the film in Chrome, Edge or Safari.');
  const media = new Map(await Promise.all(reel.beats.map(async (b) => [b.id, await (b.videoUrl ? clipOf(b.videoUrl) : stillOf(b.imageUrl))])));
  const sounding = renderSound({ reel, line, voice }).then(wavOf);
  sounding.catch(() => {});
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d', { alpha: false });
  g.imageSmoothingQuality = 'high';
  // a layer that arrives is drawn aside first
  const aside = new OffscreenCanvas(width, height).getContext('2d', { alpha: false });
  const small = new OffscreenCanvas(1, 1).getContext('2d', { alpha: false });
  const tall = width < height;
  const chunks = [];
  let broken = null;
  const encoder = new VideoEncoder({ output: (c) => { const b = new Uint8Array(c.byteLength); c.copyTo(b); chunks.push(b); }, error: (e) => { broken = e; } });
  encoder.configure({ ...CODEC, width, height });
  try {
    const frames = Math.round((line.total / 1000) * FPS);
    for (let n = 0; n < frames; n += 1) {
      if (signal?.aborted) throw stopped();
      if (broken) throw broken;
      const { segment: s, before, offset } = segmentAt(line, (n * 1000) / FPS);
      g.fillStyle = '#000';
      g.fillRect(0, 0, width, height);
      if (s.beat) {
        const { beat } = s;
        const own = media.get(beat.id);
        // eslint-disable-next-line no-await-in-loop
        if (beat.videoUrl) await seekTo(own, offset / 1000);
        const a = before ? arrivalAt(beat.transitionIn, offset) : arrivalAt('hard_cut', offset);
        if (a.x || a.blur || a.opacity < 1) {
          // the beat before stays beneath, as it ended
          if (before?.beat) drawBeat(g, media.get(before.beat.id), before.beat, before.ms, before.ms);
          drawBeat(aside, own, beat, offset, s.ms);
          const by = 1 + (a.blur * (width / STAGE_WIDTH)) / 3;
          small.canvas.width = Math.max(1, Math.round(width / by)); small.canvas.height = Math.max(1, Math.round(height / by));
          small.imageSmoothingQuality = 'high';
          small.drawImage(aside.canvas, 0, 0, small.canvas.width, small.canvas.height);
          // over itself, a step aside each way: the small picture's own dots are gone too
          if (by > 1) { small.globalAlpha = 0.5; [[1, 0], [0, 1], [-1, 0], [0, -1]].forEach(([x, y]) => small.drawImage(small.canvas, x, y)); small.globalAlpha = 1; }
          g.globalAlpha = a.opacity;
          g.drawImage(by > 1 ? small.canvas : aside.canvas, (a.x / 100) * width, 0, width, height);
          g.globalAlpha = 1;
        } else drawBeat(g, own, beat, offset, s.ms);
        if (a.veil) { g.globalAlpha = a.veil.opacity; g.fillStyle = a.veil.color; g.fillRect(0, 0, width, height); g.globalAlpha = 1; }
        if (beat.captionText) drawWords(g, { text: beat.captionText, size: width * (tall ? 0.082 : 0.044), bottom: height * 0.87, side: 0.07, font, since: offset });
      } else if (reel.endingCard) drawWords(g, { text: reel.endingCard.text, size: width * (tall ? 0.1 : 0.06), middle: height / 2, side: 0.09, font, since: offset });
      const frame = new VideoFrame(canvas, { timestamp: Math.round((n * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      encoder.encode(frame, { keyFrame: n % KEYFRAME_EVERY === 0 });
      frame.close();
      onProgress((n + 1) / frames);
      // the page stays alive, and the encoder keeps up
      // eslint-disable-next-line no-await-in-loop
      do { await breath(); } while (encoder.encodeQueueSize > IN_FLIGHT && !broken);
    }
    await encoder.flush();
    if (broken) throw broken;
    const wav = await sounding;
    const res = await fetch(`/api/film/teaser-video?fps=${FPS}&sound=${wav.length}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: new Blob([wav, ...chunks]), signal });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || `The video answered ${res.status}`);
    return { url: out.url, seconds: Math.round(line.total / 100) / 10, width, height };
  } finally {
    if (encoder.state !== 'closed') encoder.close();
    media.forEach((m) => { if (m.close) m.close(); else m.removeAttribute('src'); });
  }
};
