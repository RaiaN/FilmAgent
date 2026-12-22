// FILMAGENT AS A PI EXTENSION: the film tools, the / commands and the workbenches, registered the way
// Pi expects, so the session can list them and any Pi harness can load them.

// What the director can type: only what cannot be said to the agent, because it is about the session
// itself. Everything else is a sentence, or a control on what it is about.
export const FILM_COMMANDS = [
  { name: 'reset', description: 'Start the session over. The film stays as it is' },
];
const describe = (name) => FILM_COMMANDS.find((c) => c.name === name).description;

// Pi's custom UI is for its terminal. A workbench in a browser works like Pi's dialogs instead: a
// request goes out, and whoever asked waits until the answer comes back. One is open at a time:
// the right side shows one, so a new request ends the one before it, and its asker is told.
export const REPLACED = 'A newer Edit request took its place.';
export const createWorkbenches = ({ emit }) => {
  const waiting = new Map();
  let count = 0;
  const end = (id, value) => {
    const resolve = waiting.get(id);
    waiting.delete(id);
    emit({ type: 'workbench_done', id });
    resolve(value);
  };
  return {
    ask: (request) => new Promise((resolve) => {
      [...waiting.keys()].forEach((id) => end(id, { cancelled: true, reason: REPLACED }));
      count += 1;
      const id = `wb${count}`;
      waiting.set(id, resolve);
      emit({ type: 'workbench', id, ...request });
    }),
    answer: (id, value) => { if (waiting.has(id)) end(id, value); },
    cancelAll: () => [...waiting.keys()].forEach((id) => end(id, { cancelled: true })),
  };
};

// The picture or video a word means, or why it can't be edited.
export const resultToEdit = (results, word) => {
  const key = String(word || '').replace(/^@/, '').toLowerCase();
  if (!key) throw new Error('Say which picture or video: /edit @R1 or /edit @T3');
  const r = results.find((x) => x.name.toLowerCase() === key || String(x.mention || '').toLowerCase() === key);
  if (!r) throw new Error(`Nothing in this film is called @${word.replace(/^@/, '')}.`);
  if (r.type === 'plan') throw new Error(`${r.name} is a blockout. Change it with blockout, or in FilmBlock.`);
  if (r.type === 'audio') throw new Error(`${r.name} is a sound. The Edit workbench takes a picture or a video.`);
  if (r.status === 'running' || r.status === 'failed') throw new Error(`${r.name} is ${r.status === 'running' ? 'still rendering' : 'a failed render'}.`);
  return r;
};

// `tools` are the agent's film tools, each { name, description, parameters }. `execute(tool, params)`
// runs one and answers with Pi's tool result content. `openBlockout(name)` shows a blockout in
// FilmBlock; `renderBlockout(name, camera)` has FilmBlock film one and resolves with the clip's result.
// `openEdit(word, words)` opens the Edit workbench:
// for a picture it resolves with { name, mention, words, marked }, for a video with { kind: 'video',
// name, mention, marks, map }, or with { cancelled: true }. `cancelWork`
// lets go of whatever waits on the director, and `onReset` hears that a new session has begun.
// `say(step, slots)` reads a step of the agent's skill file: what the harness tells the agent.
// `state()` answers with the film's state as the agent is told it: an Edit request is the director's
// message too, so it carries the film as it is when they send it.
// The blockout a tool's answer names, when it answered with one.
const blockoutOf = (content) => { try { const out = JSON.parse(content?.[0]?.text || ''); return /^P\d+$/.test(out?.name || '') ? out.name : null; } catch { return null; } };

export const filmAgentExtension = ({ tools, execute, openEdit, onError, say, state = async () => '', openBlockout = () => {}, renderBlockout = async () => { throw new Error('Filming a blockout needs the FilmAgent tab.'); }, cancelWork = () => {}, onReset = () => {} }) => (pi) => {
  tools.forEach((t) => pi.registerTool({
    name: t.name,
    label: t.name,
    description: t.description,
    parameters: t.parameters,
    execute: async (id, params) => {
      const content = await execute(t, params);
      // a blockout is made for the director to see and adjust: FilmBlock opens on it
      if (t.name === 'blockout') { const name = blockoutOf(content); if (name) openBlockout(name); }
      return { content, details: undefined };
    },
  }));
  pi.registerTool({
    name: 'open_edit',
    label: 'open_edit',
    description: "Open the Edit workbench on a picture or a video, so the director can mark what changes and say what it becomes. Waits for them. A picture answers with their words and any marks picture: then call edit_image. A video answers with a region map and a note per colour: then write_prompt for video_edit and edit_video. Use it when words can't show where.",
    parameters: { type: 'object', properties: { source: { type: 'string', description: 'The picture or video, by its name, e.g. R1 or T3, or @ and a Cast & World name.' }, words: { type: 'string', description: 'What they have said so far, unchanged.' } }, required: ['source'] },
    execute: async (id, params) => ({ content: [{ type: 'text', text: JSON.stringify(await openEdit(params.source, params.words || '')) }], details: undefined }),
  });
  pi.registerTool({
    name: 'render_blockout',
    label: 'render_blockout',
    description: "Film a blockout through its camera: a plain clip with no sound, kept as a take of its shot, to use in video_refs of the real take. FilmBlock renders it as its Shading shows the scene, coloured, grey or as a depth map, so nothing is generated. Returns when it is done, with who is who in it, by colour or from left to right, and the length the take it is for should have.",
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'The blockout, e.g. P3.' }, camera: { type: 'string', description: "One of its cameras, by name. Left out, the clip cuts between cameras as the blockout does." } }, required: ['name'] },
    execute: async (id, params) => ({ content: [{ type: 'text', text: JSON.stringify(await renderBlockout(params.name, params.camera || '')) }], details: undefined }),
  });
  // The Edit control on a picture or a video sends /edit; it is not in the typed list.
  pi.registerCommand('edit', {
    description: 'Mark a picture or a video and say what changes',
    handler: async (args) => {
      const m = /^(\S*)\s*([\s\S]*)$/.exec(String(args || '').trim());
      try {
        const out = await openEdit(m[1], m[2]);
        if (out.cancelled) return;
        if (out.kind === 'video') {
          const asked = [
            say('edit-video', { mention: out.mention, map: out.map }),
            ...out.marks.map((k) => say(k.ref ? 'edit-video-mark-ref' : 'edit-video-mark', { color: k.color, note: k.note, ref: k.ref })),
          ].join('\n');
          await pi.sendUserMessage([asked, await state()].filter(Boolean).join('\n\n'));
          return;
        }
        await pi.sendUserMessage([say('edit-picture', { mention: out.mention, words: out.words }), out.marked ? say('edit-picture-marked', { marked: out.marked }) : '', await state()].filter(Boolean).join('\n\n'));
      } catch (e) { onError(e.message); }
    },
  });
  pi.registerCommand('reset', {
    description: describe('reset'),
    handler: async (args, ctx) => {
      cancelWork();
      ctx.abort();
      await ctx.waitForIdle();
      await ctx.newSession();
      onReset();
    },
  });
};
