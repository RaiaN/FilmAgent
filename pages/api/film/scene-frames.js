import sharp from 'sharp';
import { normalizeScene } from '../../../utils/film/scene/format';
import { sceneFrames } from '../../../utils/film/scene/render';
import { shotFacts } from '../../../utils/film/scene/geometry';
import { checkInBytes } from '../../../utils/server/mediaStore';

// A SCENE'S REFERENCE FRAMES: POST { scene } → each camera's start frame, and its end frame when
// something moves in its shot, as PNGs in the media store, in cut order, with each shot's facts.
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }
  let scene;
  try { scene = normalizeScene(req.body?.scene); } catch (e) { return res.status(400).json({ error: e.message }); }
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
