// FILMAGENT AS A PI EXTENSION: the film tools, the / commands and the workbenches, registered the way
// Pi expects, so the session can list them and any Pi harness can load them.

export const FILM_COMMANDS = [
  { name: 'previz', description: 'Open the Scene view; /previz @P1 renders that layout' },
  { name: 'edit', description: 'Mark a picture or a video and say what changes' },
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
  if (r.type === 'plan') throw new Error(`${r.name} is a plan. Edit its schematic, or plan again.`);
  if (r.status === 'running' || r.status === 'failed') throw new Error(`${r.name} is ${r.status === 'running' ? 'still rendering' : 'a failed render'}.`);
  return r;
};

// `tools` are the agent's film tools, each { name, description, parameters }. `execute(tool, params)`
// runs one and answers with Pi's tool result content. `openScene()` switches the right side to the Scene
// view. `openEdit(word, words)` opens the Edit workbench:
// for a picture it resolves with { name, mention, words, marked }, for a video with { kind: 'video',
// name, mention, marks, map }, or with { cancelled: true }. `cancelWork`
// lets go of whatever waits on the director, and `onReset` hears that a new session has begun.
export const filmAgentExtension = ({ tools, execute, openEdit, onError, openScene = () => {}, cancelWork = () => {}, onReset = () => {} }) => (pi) => {
  tools.forEach((t) => pi.registerTool({
    name: t.name,
    label: t.name,
    description: t.description,
    parameters: t.parameters,
    execute: async (id, params) => ({ content: await execute(t, params), details: undefined }),
  }));
  pi.registerTool({
    name: 'open_edit',
    label: 'open_edit',
    description: "Open the Edit workbench on a picture or a video, so the director can mark what changes and say what it becomes. Waits for them. A picture answers with their words and any marks picture: then call edit_image. A video answers with a region map and a note per colour: then write_prompt for video_edit and edit_video. Use it when words can't show where.",
    parameters: { type: 'object', properties: { source: { type: 'string', description: 'The picture or video, e.g. R1, T3 or @Morwen.' }, words: { type: 'string', description: 'What they have said so far, unchanged.' } }, required: ['source'] },
    execute: async (id, params) => ({ content: [{ type: 'text', text: JSON.stringify(await openEdit(params.source, params.words || '')) }], details: undefined }),
  });
  pi.registerTool({
    name: 'open_scene',
    label: 'open_scene',
    description: "Open the Scene view for the director to lay out a scene from above: who stands where, how they move, the cameras. It opens empty unless they have a layout in progress. Use it when they ask for previz. It returns at once; when they press Render previz the take starts by itself and you are told its name.",
    parameters: { type: 'object', properties: {} },
    execute: async () => { openScene(); return { content: [{ type: 'text', text: 'The Scene view is open. The director lays the scene out there; tell them to press Render previz when it is ready.' }], details: undefined }; },
  });
  // /previz opens the Scene view. /previz @P1 renders that layout: the harness starts it, so no model
  // decides how, and the agent is handed the take to wait for and describe.
  pi.registerCommand('previz', {
    description: describe('previz'),
    handler: async (args) => {
      const m = /@?\b([Pp]\d+)\b/.exec(String(args || ''));
      if (!m) { openScene(); return; }
      const plan = m[1].toUpperCase();
      const frames = !/\b(without|no)\b[^.]*\bframes?\b/i.test(args);
      const render = tools.find((t) => t.name === 'previz_video');
      try {
        if (!render) throw new Error('previz_video is not one of the film tools.');
        const [first] = await execute(render, { plan, frames });
        const out = JSON.parse(first.text);
        await pi.sendUserMessage(`The previz of @${plan} is rendering as ${out.name}${frames ? ', with its layout frames' : ', from the prompt only'}. Wait for ${out.name}, look at it, and tell me in a few lines whether people and cameras are where the layout puts them.`);
      } catch (e) { onError(`The previz of ${plan} did not start: ${e.message}`); }
    },
  });
  pi.registerCommand('edit', {
    description: describe('edit'),
    handler: async (args) => {
      const m = /^(\S*)\s*([\s\S]*)$/.exec(String(args || '').trim());
      try {
        const out = await openEdit(m[1], m[2]);
        if (out.cancelled) return;
        if (out.kind === 'video') {
          await pi.sendUserMessage([
            `Edit @${out.mention} in the areas marked on @${out.map}, a region map: each colour marks one change, black stays as it is.`,
            ...out.marks.map((k) => `- ${k.color}: ${k.note}${k.ref ? ` (it looks like @${k.ref})` : ''}`),
          ].join('\n'));
          return;
        }
        await pi.sendUserMessage([`Edit @${out.mention}: ${out.words}`, out.marked ? `Attached: ${out.marked} (the picture with their marks).` : ''].filter(Boolean).join('\n\n'));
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
