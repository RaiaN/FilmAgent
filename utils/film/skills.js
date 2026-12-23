// SKILLS LIBRARY — vendor prompt specs the agents send VERBATIM.
//
// A skill is one document (a model vendor's prompt-engineering spec) bound to one or
// more model slots. When a verb runs, the card's OWN model picks its skill and the whole
// document rides in the system prompt — no distillation, no paraphrase.
//
// DISK holds the defaults (skills/<id>/SKILL.md, served by /api/film/skills), localStorage
// holds the user's edits and their own skills.
// A disk skill can be overridden and reset; a user skill can be removed outright.

const STORAGE_KEY = 'film-agent-skills';

// Default bindings for skills whose SKILL.md carries no `models:` frontmatter — vendor
// docs shouldn't have to be edited to work here. A skill that declares its own models,
// or that the user has bound in the drawer, ignores this.
const DEFAULT_BINDING = {
  'sd25-pe': ['seedance25', 'seedance25Flash'],
};

// Disk skills, fetched once per session, and again when a call asks for a step the session copy
// lacks. On a dev server the code of an open page is replaced whenever its files change, and what a
// prompt asks for must match the code that reads the answer: there a copy serves the calls of one
// moment only (COPY_MS). Empty until hydrate() lands
// — a verb that runs before then simply sends no skill line, exactly like a model with no
// skill bound.
let diskSkills = [];
let hydrated = false;
const COPY_MS = 2000;
let readAt = 0;
let reading = null;
const outdated = () => process.env.NODE_ENV === 'development' && Date.now() - readAt > COPY_MS;

const readStore = () => {
  if (typeof window === 'undefined') return { overrides: {}, models: {}, custom: [] };
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}') || {};
    return { overrides: raw.overrides || {}, models: raw.models || {}, custom: raw.custom || [] };
  } catch { return { overrides: {}, models: {}, custom: [] }; }
};

const writeStore = (next) => {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* quota — keep the session copy */ }
};

// A page reaches the route by its path; code on the server names the host it runs on.
let skillsBase = '';
export const setSkillsBase = (base) => { skillsBase = base; };

// A read that fails says so and is tried again next time: an unread library is not an empty one.
export const hydrateSkills = async ({ fresh = false } = {}) => {
  if (hydrated && !fresh) return diskSkills;
  // calls made side by side share one read
  reading = reading || (async () => {
    const r = await fetch(`${skillsBase}/api/film/skills`);
    if (!r.ok) throw new Error(`Could not read the skills: /api/film/skills answered ${r.status}.`);
    const j = await r.json();
    diskSkills = Array.isArray(j.skills) ? j.skills : [];
    hydrated = true;
    readAt = Date.now();
    return diskSkills;
  })().finally(() => { reading = null; });
  return reading;
};

// Every skill the library holds: disk first (in folder order), then the user's own.
// `text` and `models` resolve through the overrides, so what you see is what rides.
export const allSkills = () => {
  const { overrides, models, custom } = readStore();
  const fromDisk = diskSkills.map((s) => ({
    ...s,
    source: 'disk',
    text: typeof overrides[s.id] === 'string' ? overrides[s.id] : s.text,
    // The user's binding wins (an empty array is a deliberate UNBIND, not "unset");
    // then the file's own frontmatter; then the default map.
    models: Array.isArray(models[s.id]) ? models[s.id] : ((s.models || []).length ? s.models : (DEFAULT_BINDING[s.id] || [])),
    tasks: (s.tasks || []).length ? s.tasks : ['generate'],
    edited: typeof overrides[s.id] === 'string' || !!models[s.id],
  }));
  return [...fromDisk, ...custom.map((s) => ({ ...s, source: 'custom', edited: false }))];
};

export const skillById = (id) => allSkills().find((s) => s.id === id) || null;

// THE BINDING. EVERY skill that names this slot rides, in library order — a model can
// have both a methodology and a vendor prompt guide, and dropping one because another
// matched first would silently lose half the guidance. No match → empty.
// A skill also declares WHICH TASK it governs — generation or editing. Without this an
// editing spec would ride on every SHOT-card Compose and vice versa. No `tasks:` in the
// file means generation, the default job.
const taskOf = (s) => ((s.tasks || []).length ? s.tasks : ['generate']);
export const skillsFor = (modelKey, task = 'generate') => (modelKey
  ? allSkills().filter((s) => (s.models || []).includes(modelKey) && taskOf(s).includes(task) && String(s.text || '').trim())
  : []);

// A vendor spec can open with a section telling an agent with a shell to update the spec's own
// files. A planner call has no shell, so that section, found by its exact heading, does not ride.
const SELF_UPDATE = /^## Self-update before triggering[ \t]*\n[\s\S]*?(?=^## )/m;
export const specText = (text) => String(text || '').replace(SELF_UPDATE, '').trim();

// The line a verb sends. The document rides whole, fenced so the model can tell the spec
// apart from the instruction wrapped around it. The wrapper's words are the prompt-writing file's
// `spec` step (`specs` for several); the fenced documents go in untouched.
const SPECS_SLOT = '{specs}';
const WRAPPER = 'prompt-writing';
const wrapperStep = (count) => (count === 1 ? 'spec' : 'specs');
export const skillLineOf = (modelKey, task = 'generate') => {
  const found = skillsFor(modelKey, task);
  if (!found.length) return '';
  const body = found.map((s) => `<<<SPEC name: ${s.name}\n${specText(s.text)}\nSPEC>>>`).join('\n\n');
  return stepText(WRAPPER, wrapperStep(found.length)).split(SPECS_SLOT).join(body);
};

// THE SKILL IS MANDATORY. A verb that would otherwise fall back to house doctrine
// stops instead and says which slot is unbound — a silently-degraded prompt is worse
// than a refused one. Hydrates first, so a call early in the session cannot fail merely
// because the library had not loaded yet.
export const requireSkillLine = async (modelKey, task = 'generate') => {
  await readFor(WRAPPER, wrapperStep(1));
  const line = skillLineOf(modelKey, task);
  if (!line) throw new Error(`No ${task === 'edit' ? 'EDITING ' : ''}skill is bound to "${modelKey}" — open Skills in the toolbar, add that model's prompt spec and bind it to this slot.`);
  return line;
};

export const setSkillText = (id, text) => {
  const store = readStore();
  const custom = store.custom.find((c) => c.id === id);
  if (custom) { custom.text = String(text || ''); writeStore(store); return; }
  writeStore({ ...store, overrides: { ...store.overrides, [id]: String(text || '') } });
};

export const setSkillModels = (id, list) => {
  const store = readStore();
  const custom = store.custom.find((c) => c.id === id);
  if (custom) { custom.models = [...(list || [])]; writeStore(store); return; }
  writeStore({ ...store, models: { ...store.models, [id]: [...(list || [])] } });
};

// Reset returns a DISK skill to the file on disk (text and binding both). A user skill
// has no default to return to — remove it instead.
export const resetSkill = (id) => {
  const store = readStore();
  const { [id]: _t, ...overrides } = store.overrides;
  const { [id]: _m, ...models } = store.models;
  writeStore({ ...store, overrides, models });
};

export const addSkill = ({ name = '', text = '', models = [] } = {}) => {
  const store = readStore();
  const base = String(name || 'skill').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'skill';
  let id = base;
  let n = 2;
  while (store.custom.some((c) => c.id === id) || diskSkills.some((d) => d.id === id)) { id = `${base}-${n}`; n += 1; }
  const entry = { id, name: name || id, description: '', text: String(text || ''), models: [...models] };
  writeStore({ ...store, custom: [...store.custom, entry] });
  return entry;
};

export const removeSkill = (id) => {
  const store = readStore();
  writeStore({ ...store, custom: store.custom.filter((c) => c.id !== id) });
};

// Rough token estimate for the drawer — the cost of a skill is real and should be
// visible before it rides on every call.
export const skillTokens = (text) => Math.round(String(text || '').length / 4);

// PROMPT FILES — every planner call's text lives in the file of the tool that makes the call:
// skills/<tool>/SKILL.md. Each `## step: <id>` section is the text of one call; {placeholders}
// are filled from the call's facts. The user's edits in the Skills drawer ride like any skill
// override. A missing file or step stops the job — there is no built-in copy to fall back on.
const stepOf = (text, step) => {
  const body = String(text || '').replace(/^---\n[\s\S]*?\n---\n?/, '');
  const head = new RegExp(`^## step: ${step}[ \\t]*$`, 'm').exec(body);
  if (!head) return null;
  const rest = body.slice(head.index + head[0].length);
  const end = rest.search(/^## step: /m);
  return (end < 0 ? rest : rest.slice(0, end)).trim();
};
const filled = (text, vars) => {
  let out = text;
  Object.keys(vars).forEach((key) => { out = out.split(`{${key}}`).join(vars[key] == null ? '' : String(vars[key])); });
  return out.replace(/[ \t]{2,}/g, ' ').trim();
};
const stepText = (skillId, step) => {
  const skill = skillById(skillId);
  if (!skill || !String(skill.text || '').trim()) throw new Error(`The ${skillId} prompt file is missing — add skills/${skillId}/SKILL.md.`);
  const text = stepOf(skill.text, step);
  if (!text && skill.edited) throw new Error(`Your edited copy of ${skillId} has no "## step: ${step}" section — reset it in Skills to get the file's version.`);
  if (!text) throw new Error(`${skillId} has no "## step: ${step}" section.`);
  return text;
};
// The files, read; and read again when this page's copy lacks the step asked for, which a file
// may have gained since.
const readFor = async (skillId, step) => {
  await hydrateSkills({ fresh: outdated() });
  if (!stepOf(skillById(skillId)?.text, step)) await hydrateSkills({ fresh: true });
};
export const promptStep = async (skillId, step, vars = {}) => {
  await readFor(skillId, step);
  return filled(stepText(skillId, step), vars);
};
// The same text where the caller cannot wait: the files must have been read already.
export const promptsReady = () => hydrated;
export const promptStepNow = (skillId, step, vars = {}) => {
  if (!hydrated) throw new Error('The prompt files have not been read yet.');
  return filled(stepText(skillId, step), vars);
};
// The files handed over directly, by code that already holds them (the server's own disk, tests).
export const primeSkills = (list) => { diskSkills = [...list]; hydrated = true; readAt = Infinity; };
