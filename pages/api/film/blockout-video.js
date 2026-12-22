import { spawn } from 'child_process';
import { checkInBytes } from '../../../utils/server/mediaStore';

// A BLOCKOUT AS A VIDEO: POST { frames: [JPEG data URLs], fps } → one MP4 of them, in order, in the
// media store: { url, seconds }.
export const config = { api: { bodyParser: { sizeLimit: '280mb' } } };
const JPEG = /^data:image\/jpeg;base64,/;

const encode = async (frames, fps) => {
  const ffmpeg = (await import('ffmpeg-static')).default;
  const proc = spawn(ffmpeg, ['-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-preset', 'veryfast', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', '-']);
  const chunks = []; let err = '';
  proc.stdout.on('data', (c) => chunks.push(c));
  proc.stderr.on('data', (c) => { err += c; });
  proc.stdin.on('error', () => {}); // an encoder that stopped early says why when it closes
  const done = new Promise((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`The blockout could not be encoded: ${err.slice(-300)}`))));
  });
  for (const f of frames) {
    // eslint-disable-next-line no-await-in-loop
    if (!proc.stdin.write(Buffer.from(f.replace(JPEG, ''), 'base64'))) await Promise.race([new Promise((r) => { proc.stdin.once('drain', r); }), done.catch(() => {})]);
  }
  proc.stdin.end();
  return done;
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }
  const { frames, fps } = req.body || {};
  if (!Array.isArray(frames) || frames.length < 2 || !frames.every((f) => JPEG.test(f))) return res.status(400).json({ error: 'A blockout video needs its frames as JPEG pictures.' });
  if (!(fps > 0 && fps <= 60)) return res.status(400).json({ error: 'Say the frame rate.' });
  try {
    const { url } = await checkInBytes(await encode(frames, fps), 'video/mp4');
    return res.status(200).json({ url, seconds: frames.length / fps });
  } catch (e) { return res.status(500).json({ error: e.message }); }
}
