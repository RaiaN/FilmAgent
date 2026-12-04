import { spawn } from 'child_process';
import sharp from 'sharp';
import { normalizeScene } from '../../../utils/film/scene/format';
import { blockoutSvgs, planSvg, sceneFrames } from '../../../utils/film/scene/render';
import { shotFacts } from '../../../utils/film/scene/geometry';
import { checkInBytes } from '../../../utils/server/mediaStore';

// A SCENE'S REFERENCE FRAMES: POST { scene } → each camera's start frame, and its end frame when
// something moves in its shot, as PNGs in the media store, in cut order, with each shot's facts.
// With { plan: true }, the layout's top-down plan picture instead. With { blockout: true }, the blockout
// video: every frame of the scene, 24 fps, as an MP4, half a second shorter than the take so Seedance
// generates from it rather than editing it.
const FPS = 24;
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
  let scene;
  try { scene = normalizeScene(req.body?.scene); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (req.body?.plan) {
    const p = planSvg(scene);
    const { url } = await checkInBytes(await sharp(Buffer.from(p.svg)).png().toBuffer(), 'image/png');
    return res.status(200).json({ url, width: p.width, height: p.height });
  }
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
