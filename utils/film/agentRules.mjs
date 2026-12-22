// WHAT HOLDS WHATEVER THE MODEL DECIDES, per run of the agent. A model told to report a failed render
// and stop keeps trying other ways to get it, so the harness counts: past these limits the tool is
// refused, and the refusal tells the model to report, in the words of the agent's skill file.

export const RUN_LIMITS = { calls: 60, failedRenders: 2, errors: 6, hardStopAfter: 5 };

export const RENDERS = ['generate_image', 'edit_image', 'cast', 'variations', 'scene_views', 'storyboard', 'blockout', 'generate_video', 'edit_video', 'finish'];
const BATCH_MS = 5000;

// THE AGENT'S SKILL FILE as the harness reads it. The method is everything before the first
// `## step:`; each step is a text the harness says to the agent. Slots fill in one pass, so words
// put into a slot are never read as slots themselves.
export const agentSkill = (file) => {
  const parts = String(file).replace(/^---\n[\s\S]*?\n---\s*/, '').split(/^## step: (.+)$/m);
  const steps = new Map();
  for (let i = 1; i < parts.length; i += 2) steps.set(parts[i].trim(), parts[i + 1].trim());
  return {
    method: parts[0].trim(),
    say: (step, vars = {}) => {
      if (!steps.has(step)) throw new Error(`The agent's skill file has no "## step: ${step}" section.`);
      return steps.get(step).replace(/\{(\w+)\}/g, (whole, key) => (key in vars ? String(vars[key]) : whole));
    },
  };
};

// THE FILM'S STATE as it rides with a director's message: short lines of data built from what
// list_project answers. Names, ids, numbers and statuses only: the script's text, a shot's text and
// every prompt stay behind list_project and read_result. Long lists keep their first entries
// (results come newest first) and end with how many were left out. Every shot is one short line, in
// shot order; a film with more shots than the cap lists those with no picked take first.
export const STATE_CAPS = { steps: 20, elements: 20, shots: 150, gone: 5, results: 30, unfinished: 10, blockouts: 10, title: 60 };
const UNFINISHED = ['running', 'failed'];
export const filmStateLines = (film = {}, caps = STATE_CAPS) => {
  const short = (text) => { const t = String(text || '').replace(/\s+/g, ' ').trim(); return t.length > caps.title ? `${t.slice(0, caps.title)}…` : t; };
  const capped = (list, max) => (list.length > max ? [...list.slice(0, max), `(+${list.length - max})`] : list);
  const words = String(film.script || '').trim().split(/\s+/).filter(Boolean).length;
  const elements = film.cast_and_world || [];
  const shots = film.shots || [];
  const results = film.results || [];
  const finished = (type) => results.filter((r) => r.type === type && !UNFINISHED.includes(r.status));
  const lines = [`film: ${short(film.name)}`, `script: ${words ? `${words} words` : 'none'}`];
  lines.push(`cast_and_world: ${elements.length}`);
  capped(elements.map((el) => `- ${short(el.name)} | ${el.kind} | plate ${el.plate || 'none'}`), caps.elements).forEach((l) => lines.push(l));
  lines.push(`shots: ${shots.length}`);
  const takeOf = (sh) => (sh.take ? `${sh.take} ${sh.picked ? 'picked' : 'newest'}` : 'none');
  const lineOf = (sh) => `- ${[sh.shot, ...(sh.planned ? [short(sh.title), `${sh.seconds} s`, `sheet ${sh.sheet ? 'yes' : 'no'}`] : []), ...(sh.blockout ? [`blockout ${sh.blockout}`] : []), `take ${takeOf(sh)}`].join(' | ')}`;
  const listed = shots.length > caps.shots ? [...shots.filter((sh) => !sh.picked), ...shots.filter((sh) => sh.picked)] : shots;
  capped(listed.map(lineOf), caps.shots).forEach((l) => lines.push(l));
  capped(shots.filter((sh) => sh.gone_from_cast_and_world).map((sh) => `gone_from_cast_and_world, shot ${sh.shot}: ${short(sh.gone_from_cast_and_world)}`), caps.gone).forEach((l) => lines.push(l));
  lines.push(`results: ${results.length}`);
  ['image', 'video', 'audio'].forEach((type) => { const list = finished(type); if (list.length) lines.push(`- ${type}: ${capped(list.map((r) => r.name), caps.results).join(', ')}`); });
  const blockouts = finished('plan');
  if (blockouts.length) lines.push(`- blockout: ${capped(blockouts.map((r) => `${r.name} (${r.shot || short(r.label)})`), caps.blockouts).join(', ')}`);
  if (film.plan) {
    lines.push(`plan: ${short(film.plan.title)} | ${film.plan.state}`);
    capped(film.plan.steps.map((x) => `- ${[x.n, x.tool, x.state, (x.made || []).join(', '), short(x.error)].filter(Boolean).join(' | ')}`), caps.steps).forEach((l) => lines.push(l));
  }
  UNFINISHED.forEach((status) => { const list = results.filter((r) => r.status === status); if (list.length) lines.push(`- ${status}: ${capped(list.map((r) => `${r.name} (${r.type})`), caps.unfinished).join(', ')}`); });
  return lines;
};

// A connection that dropped says nothing about the call: the same call can work a moment later.
export const isNetworkError = (message) => /fetch failed|socket|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|TLS connection|network|timed out|terminated/i.test(String(message));

// `say` reads a step of the agent's skill file.
export const createRunRules = (say, limits = RUN_LIMITS) => {
  const report = () => say('stop-and-report');
  let calls = 0;
  let errors = 0;
  let proposed = false;
  const failed = new Set();
  const seen = new Map();
  const blocked = new Map();
  const closedSources = new Map();
  const videosIn = (params = {}) => [params.source, ...(params.video_refs || [])].filter(Boolean).map((n) => String(n).toUpperCase());
  const namesFailed = (out) => [out, ...(out?.results || [])].filter((r) => r?.status === 'failed' && r.name).map((r) => r.name);

  return {
    // A reason to refuse this call, or nothing. A refusal is not counted as work done.
    before: (tool, params) => {
      calls += 1;
      if (calls > limits.calls) return `This run reached its limit of ${limits.calls} tool calls. ${report()}`;
      if (errors >= limits.errors) return `This run has had ${errors} tool errors. ${report()}`;
      // A plan is read before it runs: the message that proposes one never starts it.
      if (tool === 'plan' && params?.action === 'run' && proposed) return say('plan-is-read-first');
      if (blocked.has(tool)) return `${tool} is closed for this run: ${blocked.get(tool)} ${report()}`;
      // A source that was refused stays refused: another route to the same result is not an answer.
      const closed = videosIn(params).find((n) => closedSources.has(n));
      if (RENDERS.includes(tool) && closed) return `${closed} was refused: ${closedSources.get(closed)} ${say('no-other-route')} ${report()}`;
      if (RENDERS.includes(tool) && failed.size >= limits.failedRenders) return `${failed.size} renders failed in this run (${[...failed].join(', ')}). ${report()}`;
      return '';
    },
    // Only what this run rendered counts: a render's own answer, or wait on it. Reading the film
    // lists renders that failed before this run, and those say nothing about it.
    after: (tool, out, params) => { if (tool === 'plan' && params?.action === 'propose') proposed = true; if (RENDERS.includes(tool) || tool === 'wait') namesFailed(out).forEach((n) => failed.add(n)); },
    // The same refusal twice means nothing changed for it to work: that tool closes for the run.
    // The call limit still bounds a connection that stays down.
    error: (tool, message, params) => {
      if (isNetworkError(message)) return;
      errors += 1;
      if (RENDERS.includes(tool)) videosIn(params).forEach((n) => { if (message.startsWith(n)) closedSources.set(n, message); });
      // Calls made together fail together: the same refusal within one batch is one mistake, and
      // the model gets to read it before a repeat counts.
      // A plan proposed again is another plan: only the same steps refused twice close it.
      const key = `${tool}:${message}${tool === 'plan' ? JSON.stringify(params?.steps ?? null) : ''}`;
      const first = seen.get(key);
      if (first !== undefined && Date.now() - first > BATCH_MS) blocked.set(tool, message);
      if (first === undefined) seen.set(key, Date.now());
    },
    // Past this the model is ignoring refusals, and the run is ended from outside.
    mustAbort: () => calls > limits.calls + limits.hardStopAfter,
    stats: () => ({ calls, errors, failed: [...failed] }),
  };
};
