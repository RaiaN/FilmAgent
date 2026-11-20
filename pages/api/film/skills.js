import { readSkillsFromDisk } from '../../../utils/film/server/skillsDisk';

// The skills on disk, as the library reads them.
export default function handler(req, res) {
  try {
    const skills = readSkillsFromDisk();
    return res.status(200).json({ skills });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
