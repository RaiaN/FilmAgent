import { randomScript } from '../../../utils/server/imsdb';
import { SCRIPT_LIMIT } from '../../../utils/film/teaser/model';

// One film script drawn at random from IMSDb. → { title, url, text }
export const config = { api: { responseLimit: false } };

export default async function randomScriptHandler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    return res.status(200).json(await randomScript({ longest: SCRIPT_LIMIT }));
  } catch (e) {
    return res.status(502).json({ error: e.name === 'TimeoutError' ? 'IMSDb did not answer in time' : e.message });
  }
}
