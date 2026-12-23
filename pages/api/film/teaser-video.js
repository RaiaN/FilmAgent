import fs from 'fs';
import os from 'os';
import path from 'path';
import { pipeline } from 'stream/promises';
import { checkInBytes } from '../../../utils/server/mediaStore';
import { ffmpegPath, run } from '../../../utils/server/videoInfo';

// A TEASER AS A FILE: POST the sound (a WAV of `sound` bytes) and then the pictures (an H.264 stream at
// `fps`), both rendered by the page → one MP4 in the media store: { url }. The pictures are not encoded again.
export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }
  const [fps, sound] = [Number(req.query.fps), Number(req.query.sound)];
  if (!(fps > 0 && fps <= 60) || !(sound > 0)) return res.status(400).json({ error: 'Say the frame rate and how long the sound is.' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teaser-'));
  const file = (name) => path.join(dir, name);
  try {
    await pipeline(req, fs.createWriteStream(file('body')));
    if (fs.statSync(file('body')).size <= sound) return res.status(400).json({ error: 'The teaser came without its pictures.' });
    await pipeline(fs.createReadStream(file('body'), { end: sound - 1 }), fs.createWriteStream(file('sound.wav')));
    await pipeline(fs.createReadStream(file('body'), { start: sound }), fs.createWriteStream(file('pictures.h264')));
    const { code, stderr } = await run(await ffmpegPath(), ['-y', '-v', 'error', '-framerate', String(fps), '-f', 'h264', '-i', file('pictures.h264'), '-i', file('sound.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', file('teaser.mp4')]);
    if (code !== 0) throw new Error(`The teaser could not be put together: ${stderr.slice(-300)}`);
    const { url } = await checkInBytes(fs.readFileSync(file('teaser.mp4')), 'video/mp4');
    return res.status(200).json({ url });
  } catch (e) { return res.status(500).json({ error: e.message }); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
