import { spawn } from 'child_process';
import sharp from 'sharp';
import { normalizeScene } from '../../../utils/film/scene/format';
import { blockoutSvgs, esc, planSvg, sceneFrames } from '../../../utils/film/scene/render';
import { shotFacts } from '../../../utils/film/scene/geometry';
import { checkInBytes, readStoreBytes, storeKeyFromUrl } from '../../../utils/server/mediaStore';

// A SCENE'S REFERENCE FRAMES: POST { scene } → each camera's start frame, and its end frame when
// something moves in its shot, as PNGs in the media store, in cut order, with each shot's facts.
// With { plan: true }, the layout's top-down plan picture instead. With { blockout: true }, the blockout
// video: every frame of the scene, 24 fps, as an MP4, half a second shorter than the take so Seedance
// generates from it rather than editing it. With { sheet: [{ url, label }] }, those pictures from the
// media store on one storyboard sheet instead: in order, left to right and top to bottom, in a grid as
// wide as it is tall, each with its label lettered in its top-left corner; with grey: true, in greys only.
const FPS = 24;
const PANEL_W = 960;
const GAP = 32;
const sheetOf = async (panels, grey = false) => {
  const bytes = await Promise.all(panels.map(async (p) => {
    const key = storeKeyFromUrl(p.url);
    if (!key) throw new Error(`${p.url} is not in the media store.`);
    return (await readStoreBytes(key)).buffer;
  }));
  const first = await sharp(bytes[0]).metadata();
  const W = PANEL_W; const H = Math.round((PANEL_W * first.height) / first.width);
  const cols = Math.ceil(Math.sqrt(panels.length));
  const rows = Math.ceil(panels.length / cols);
  const size = Math.round(H / 12);
  const tiles = await Promise.all(panels.map(async (p, i) => {
    const label = String(p.label || '');
    const box = Math.round(size * 0.62 * label.length + size);
    const tag = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="none" stroke="#000" stroke-width="2"/>${label ? `<rect x="0" y="0" width="${box}" height="${Math.round(size * 1.5)}" fill="#fff" stroke="#000" stroke-width="2"/><text x="${Math.round(size / 2)}" y="${Math.round(size * 1.12)}" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${size}" fill="#000">${esc(label)}</text>` : ''}</svg>`;
    const input = await (grey ? sharp(bytes[i]).greyscale() : sharp(bytes[i])).resize(W, H, { fit: 'cover' }).composite([{ input: Buffer.from(tag) }]).png().toBuffer();
    return { input, left: GAP + (i % cols) * (W + GAP), top: GAP + Math.floor(i / cols) * (H + GAP) };
  }));
  const width = GAP + cols * (W + GAP); const height = GAP + rows * (H + GAP);
  const png = await sharp({ create: { width, height, channels: 3, background: '#ffffff' } }).composite(tiles).png().toBuffer();
  return { png, width, height };
};
export const BLOCKOUT_SHORTER_S = 0.5;
const encode = async (svgs) => {
  const ffmpeg = (await import('ffmpeg-static')).default;
  const proc = spawn(ffmpeg, ['-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'veryfast', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', '-']);
  const chunks = []; let err = '';
  proc.stdout.on('data', (c) => chunks.push(c));
  proc.stderr.on('data', (c) => { err += c; });
  const done = new Promise((resolve, reject) => proc.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`The blockout could not be encoded: ${err.slice(-300)}`)))));
  for (const svg of svgs) {
    // eslint-disable-next-line no-await-in-loop
    const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 1 }).toBuffer();
    // eslint-disable-next-line no-await-in-loop
    if (!proc.stdin.write(png)) await new Promise((r) => proc.stdin.once('drain', r));
  }
  proc.stdin.end();
  return done;
};
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }
  if (Array.isArray(req.body?.sheet)) {
    if (!req.body.sheet.length) return res.status(400).json({ error: 'A sheet needs at least one picture.' });
    try {
      const { png, width, height } = await sheetOf(req.body.sheet, req.body.grey === true);
      const { url } = await checkInBytes(png, 'image/png');
      return res.status(200).json({ url, width, height });
    } catch (e) { return res.status(400).json({ error: e.message }); }
  }
  let scene;
  try { scene = normalizeScene(req.body?.scene); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (req.body?.plan) {
    const p = planSvg(scene);
    const { url } = await checkInBytes(await sharp(Buffer.from(p.svg)).png().toBuffer(), 'image/png');
    return res.status(200).json({ url, width: p.width, height: p.height });
  }
  // frames and the blockout are seen through cameras; a layout is placed and blocked before it has any
  if (!scene.elements.some((e) => e.type === 'camera')) return res.status(400).json({ error: 'The layout has no camera yet: cover it first.' });
  if (req.body?.blockout) {
    const seconds = scene.seconds - BLOCKOUT_SHORTER_S;
    try {
      const { url } = await checkInBytes(await encode(blockoutSvgs(scene, seconds, FPS)), 'video/mp4');
      return res.status(200).json({ url, seconds });
    } catch (e) { return res.status(500).json({ error: e.message }); }
  }
  const frames = [];
  for (const f of sceneFrames(scene)) {
    // eslint-disable-next-line no-await-in-loop
    const png = await sharp(Buffer.from(f.svg)).png().toBuffer();
    // eslint-disable-next-line no-await-in-loop
    const { url } = await checkInBytes(png, 'image/png');
    frames.push({ camera: f.camera, order: f.order, phase: f.phase, url, width: f.width, height: f.height });
  }
  return res.status(200).json({ frames, facts: shotFacts(scene) });
}
