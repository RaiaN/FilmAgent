import fs from 'fs';
import path from 'path';

// THE SKILLS ON DISK. skills/<group>/<id>/SKILL.md: the group folder says what kind of file it is
// (models: a model vendor's prompt spec · agent: FilmAgent's own instructions · tools: the prompts
// of the tools FilmAgent and FilmBlock call, which Studio and Canvas call too · canvas: the prompts
// of what only Studio or Canvas has).
// Dropping a folder into a group makes it appear with no code change. The id is the folder's
// name, so it is unique across groups.
export const SKILL_GROUPS = ['models', 'agent', 'tools', 'canvas'];

// A deliberately small frontmatter reader: the two scalars shown and the two lists bound on.
const readFront = (text) => {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!m) return {};
  const scalar = (k) => { const r = new RegExp(`^${k}:\\s*(.+)$`, 'm').exec(m[1]); return r ? r[1].trim() : ''; };
  const listOf = (key) => {
    const r = new RegExp(`^\\s*${key}:\\s*\\n((?:\\s*-\\s*.+\\n?)+)`, 'm').exec(m[1]);
    return r ? r[1].split('\n').map((l) => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean) : [];
  };
  // `tasks:` says which VERB a spec governs. Absent = generation, the default job.
  return { name: scalar('name'), description: scalar('description'), models: listOf('models'), tasks: listOf('tasks') };
};

export const skillPath = (group, id, root = process.cwd()) => path.join(root, 'skills', group, id, 'SKILL.md');

// Every skill, in group order then folder order. The WHOLE file rides, frontmatter included.
export const readSkillsFromDisk = (root = process.cwd()) => {
  const dir = path.join(root, 'skills');
  if (!fs.existsSync(dir)) return [];
  const groups = [...SKILL_GROUPS, ...fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !SKILL_GROUPS.includes(d.name)).map((d) => d.name)];
  return groups.flatMap((group) => {
    const at = path.join(dir, group);
    if (!fs.existsSync(at)) return [];
    return fs.readdirSync(at, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(at, d.name, 'SKILL.md')))
      .map((d) => {
        const text = fs.readFileSync(path.join(at, d.name, 'SKILL.md'), 'utf8');
        const front = readFront(text);
        return { id: d.name, group, name: front.name || d.name, description: front.description || '', models: front.models || [], tasks: front.tasks || [], text };
      });
  });
};
