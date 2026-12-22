import pkg from '../../../package.json';
import { REPO_URL, isNewer } from '../../../utils/film/update';

// Is there a newer FilmAgent on GitHub? The version in package.json on main against the one running.
// Raising that version is what announces an update. The request carries nothing about this install.
const SOURCE = 'https://raw.githubusercontent.com/RaiaN/FilmAgent/main/package.json';
const KEEP_MS = 60 * 60 * 1000;
let seen = null; // { latest, at }

export default async function updateHandler(req, res) {
  const current = pkg.version;
  try {
    if (!seen || Date.now() - seen.at > KEEP_MS) {
      const r = await fetch(SOURCE, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
      seen = { latest: (await r.json()).version, at: Date.now() };
    }
    return res.status(200).json({ current, latest: seen.latest, available: isNewer(seen.latest, current), url: REPO_URL });
  } catch (e) {
    return res.status(502).json({ current, error: `Could not check for an update: ${e.message}` });
  }
}
