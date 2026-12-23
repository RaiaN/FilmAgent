// FILM TOOLS — what an agent's hands and eyes can do to a film, whichever harness runs the agent.
// Each tool is a plain async function over the project's one state, the same film Studio shows:
// pictures, videos and sounds are versions with short names (R1, T1, A1), kept in Cast & World, on shots, or
// unplaced until they are given a place, and everything added or made also goes in the Library.
// Every prompt that renders is written by write_prompt under the model's own prompt spec, so the
// agent never carries a spec itself. What must hold whatever the agent decides is checked here: nothing is dropped or swapped, a prompt cites only what it was given, an edit cites
// its source, and inputs that already failed are not rendered again unless the director asked.
import { AsyncLocalStorage, AsyncResource } from 'async_hooks';
import { startTake } from './core/shoot';
import { runWithConcurrency } from './core/parallel';
import { composeShotAction, editShotAction } from './core/shot';
import { CAST_ROLE, castDraftFromParsed, castPlanFromIdea, lengthOff, plateEdit, storyboardKeyframe, sheetSeconds, boardBeat, boardFrame, boardLabels } from './core/storyboard';
import { CLIP_LOOKS, FPS as BLOCKOUT_FPS, MAX_SECONDS as BLOCKOUT_SECONDS, camerasOf, emptyScene, peopleOf as shapesOf, referenceOf, secondsOf } from './filmblock/film';
import { packScene, unpackScene } from './filmblock/files';
import { cameraAt } from './filmblock/model';
import { characterVariations, finishDraft, locationVariations } from './core/operations';
import { DRAFT_MODE, IMAGE_MODEL_OPTIONS, MIN_SHOT_SECONDS, VIDEO_MODEL_OPTIONS, clampShotSeconds, clampSizeForModel, defaultImageModelKey, defaultVideoModelKey, draftFinalsOf, getModel, getRuntime, videoTraits } from './suiteConfig';
import { styleOf } from './medium';
import { ELEMENT_KINDS, addVersion, allVersions, containersOf, emptyStudio, findShot, goneRefs, goneRefsMessage, loadStudio, namedText, newElement, newScene, newShot, patchVersion, pickVersion, rejectVersion, scriptHash, uid, updateContainer, usedOf, withFilmStyle } from './studio/model';
import { mergeStudio, nameVersions, withRemovals } from './studio/sync';
import { applyShotList } from './studio/layout';
import { asCode, betweenCode, codesOf, compareCodes, nextCode, pickTake, shotsOf, stampCodes, takeOfCode } from './studio/codes';
import { shotList } from './core/shotList';
import { parseScript } from './core/scriptForm';
import { writeScreenplay } from './core/story';
import { promptStep, requireSkillLine } from './skills';
import { DASHES, describeAsset, mentionSlug, resolveMention } from './studio/assets';
import { ASSET_SPEC } from './assetSpec';
import { isNetworkError } from './agentRules.mjs';
import { MAX_COUNT, PLAN_TOOLS, asItStands, checkPlan, hasPlan, isChoice, phaseOf, planEffects, planLines, platesOf, standOf, stepNamed } from './plan/plan';
import { createPlanRunner } from './plan/run';
import { isLocalMediaUrl } from './mediaUrl';

// FilmAgent's models are Project settings' own lists. A model with a MOV master drafts at 480p and
// finishes as that master; the others render a finished MP4 at once. Edits are MOV masters, so they
// run on the models that render one.
const VIDEO_KEYS = VIDEO_MODEL_OPTIONS.map((o) => o.key);
const MASTER_KEYS = VIDEO_KEYS.filter((k) => (videoTraits(k).movAt || []).length);
const videoName = (k) => VIDEO_MODEL_OPTIONS.find((o) => o.key === k)?.label || k;
// What a video model renders, for the tool's reader: 'seedance25 = Seedance 2.5: up to 30 s, 480p drafts, MOV finals at 1080p or 4K'.
const videoFacts = (k) => {
  const t = videoTraits(k);
  const master = (t.movAt || []).length;
  return `${k} = ${videoName(k)}: up to ${t.maxSeconds} s, ${draftFinalsOf(k).length ? `${DRAFT_MODE.resolution} drafts, ` : 'no drafts, '}${master ? `MOV finals at ${t.movAt.join(' or ')}` : `MP4 finals at ${t.res.join(', ')}`}`;
};
const IMAGE_KEYS = IMAGE_MODEL_OPTIONS.map((o) => o.key);
// The image model a drawing tool runs on: the one asked for, else the film's default.
const IMAGE_MODEL = { type: 'string', enum: IMAGE_KEYS, description: "Image model, only when the director named one for this: seedream55 = Seedream 5.5, seedreamPro = 5.0 Pro. Left out, the film's image model." };
const VIDEO_MODEL = { type: 'string', enum: VIDEO_KEYS, description: `Video model, only when the director named one for this. ${VIDEO_KEYS.map(videoFacts).join('. ')}. Left out, the film's video model.` };
const EDIT_MODEL = { type: 'string', enum: MASTER_KEYS, description: "Video model for the edit, only when the director named one for this. Left out, the film's video model." };
const DRAFT_RES = DRAFT_MODE.resolution;
const FINAL_RES = '1080p';
const LOOK_POINTS = [0.05, 0.25, 0.45, 0.65, 0.85, 0.98];
const WAIT_LIMIT_S = 240;
const FRAME_S = 0.05;
const BLOCKOUT_DEFAULT_S = 5;
const POLL_MS = 4000;
const ROUND_GRACE_MS = 20000; // WAIT_LIMIT_S plus this stays well under the 300 s HTTP timeouts
const SAVE_ATTEMPTS = 6;
const ASSET_REGISTRATIONS_AT_ONCE = 4;
const UNPLACED = { at: 'unplaced' };
const BY = 'filmcode';
// Work done in this server (pictures, cast, storyboards) runs in its memory: a restart ends it. Each
// running version names the server it runs in, so one left over from before a restart is known dead.
const SERVER = globalThis.filmToolsServer || (globalThis.filmToolsServer = `s-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
const RUNNING = () => ({ status: 'running', server: SERVER });
// A finished result whose save to the film failed (the store was unreachable): its fields wait here,
// by version id, and the next settle pass writes them. Without this it would show as running for ever.
const unsaved = globalThis.filmUnsaved || (globalThis.filmUnsaved = new Map());
// Every call builds its own tools, so what holds a film's settle passes to one at a time is kept by
// the server, by project id: the agent's wait, the session's watcher and Studio all meet here.
const settling = globalThis.filmSettling || (globalThis.filmSettling = new Map());
// The plans going on this server, by project id.
const planRuns = globalThis.filmPlanRuns || (globalThis.filmPlanRuns = new Map());
// A film's passes run one after another. A caller joins a pass over the same renders that has not
// begun, so the film it reads is never older than the call; one already running is waited out and a
// new pass follows it, which finds what that one landed already recorded.
const passInTurn = (id, key, pass) => {
  const q = settling.get(id) || { tail: Promise.resolve(), queued: new Map() };
  settling.set(id, q);
  if (q.queued.has(key)) return q.queued.get(key);
  const run = q.tail.then(() => { q.queued.delete(key); return pass(); });
  q.queued.set(key, run);
  const tail = run.catch(() => {});
  q.tail = tail;
  tail.then(() => { if (q.tail === tail) settling.delete(id); });
  return run;
};
// How many finished renders one settle pass lands at a time.
const LAND_PARALLEL = 4;
const eachOf = async (list, limit, work) => {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (next < list.length) { const i = next; next += 1; out[i] = await work(list[i]); } // eslint-disable-line no-await-in-loop
  }));
  return out;
};

const str = (description) => ({ type: 'string', description });
const names = (description) => ({ type: 'array', items: { type: 'string' }, description });
const PROJECT = { project: str('The project id.') };
const tool = (name, description, properties, required = []) => ({ type: 'function', name, description, parameters: { type: 'object', properties, required } });

export const FILM_TOOLS = [
  tool('ensure_project', 'Make sure the film exists.', { ...PROJECT, name: str('Its name, if it is new and the director named it.') }, ['project']),
  tool('add_media', "Bring the director's image, video or sound (mp3 or wav) into the film and the Library. It gets a name: R1 for a picture, T1 for a video, A1 for a sound.", { ...PROJECT, data_url: str('The file as a base64 data URL.'), url: str('Or a http(s) or media-store URL.'), label: str('What it is, in a few words.') }, ['project']),
  tool('list_project', "The film in full: the script's text, Cast & World, its shots in order (each by its number, with its title, length, text and the take its cut uses), and every picture and video with its name, status, shot, place, parent and tags. Optionally only one tag.", { ...PROJECT, tag: str('Only results with this tag.') }, ['project']),
  tool('read_result', 'One result in full, with the prompt and references it was made from.', { ...PROJECT, name: str('Its name, e.g. T3.') }, ['project', 'name']),
  tool('read_skill', 'Read a craft skill: how to prompt a model or how to edit. With no id, lists the skills.', { id: str('A skill id, e.g. sd25-pe or sd-editing.') }),
  tool('search_library', "Search this film's Library: every picture, video and sound it has used, including from Canvas. Returns items you can bring in with use_from_library.", { ...PROJECT, query: str('Words in the name. Empty lists the newest.'), kind: { type: 'string', enum: ['image', 'video', 'audio'] } }, ['project']),
  tool('use_from_library', 'Bring a Library item into this film. It gets a name here.', { ...PROJECT, id: str('The Library item id.') }, ['project', 'id']),
  tool('add_shot', 'Add a shot to the shot list: after the last one, or after the shot named in after. It answers with its shot number. Renders nothing. Shoot it with generate_video and that shot.', { ...PROJECT, title: str('Its title.'), seconds: { type: 'number', description: 'Its length in seconds, if known.' }, text: str("What the shot is, in the director's words."), shot: str('Its shot number, only when the director gave one, e.g. "025".'), after: str('The shot it comes after, e.g. "020". It gets a number between that one and the next.') }, ['project', 'title']),
  tool('place', 'Give a result its place in the film: a picture to someone or something in Cast & World (it becomes their plate), a video to a shot. A new name in element adds them to Cast & World.', { ...PROJECT, name: str('The result, e.g. R1.'), element: str('Who or what the picture is, by name.'), kind: { type: 'string', enum: ELEMENT_KINDS }, description: str('A short description, for a new element.'), shot: str('For a video: the shot it is for, e.g. "020".') }, ['project', 'name']),
  tool('pick', "Make a picture the plate of its element, or a take the one its shot's cut uses. Only when the director asked.", { ...PROJECT, name: str('The result.') }, ['project', 'name']),
  tool('reject', 'Reject a result. Only when the director asked.', { ...PROJECT, name: str('The result.') }, ['project', 'name']),
  tool('generate_image', 'Make a picture from a prompt, optionally from pictures in the film. Cite a picture in the prompt by its name, e.g. @R1, or by @ and the Cast & World name it is the plate of; it must be in refs. Returns when it is done.', { ...PROJECT, prompt: str('The prompt.'), refs: names('Pictures it is made from, in order.'), model: IMAGE_MODEL, size: str('e.g. 2K, or WxH. seedream55 renders up to 3840x2160 (4K as WxH) and up to 10 refs; seedreamPro caps at 2048x2048.'), label: str('What it is.') }, ['project', 'prompt']),
  tool('write_screenplay', "Write a screenplay from the director's idea and make it the film's script. Their earlier text stays as a version. Returns when it is done.", { ...PROJECT, idea: str("The idea, the director's words unchanged."), note: str("The director's note, if any.") }, ['project', 'idea']),
  tool('set_script', "Keep the director's own script as the film's script, unchanged.", { ...PROJECT, script: str("The script, the director's words unchanged.") }, ['project', 'script']),
  tool('shot_list', "Break a screenplay down into its shots, one for each heading, and lay the film out from it: the shots, and everyone and everywhere it names, waiting for plates. Uses the film's script unless given one. Returns when it is done.", { ...PROJECT, script: str("The screenplay, the director's words unchanged."), note: str("The director's note, if any."), seconds: { type: 'number', description: 'The length the director asked for, per shot, if any.' }, replace: { type: 'boolean', description: 'Only when the director agreed to break down a film that already has shots: a shot whose heading stays keeps its number and takes, and nothing made is deleted.' } }, ['project']),
  tool('scene_views', "Draw the camera views a shot needs, each an edit of the place's plate so every view is the same room in the same light. Returns when it is done.", { ...PROJECT, scene_id: str('The shot, e.g. "020".') , image_model: IMAGE_MODEL }, ['project', 'scene_id']),
  tool('cast', "Cast the film: plan the characters, places and props from the script or the director's words, and draw a plate for each in Cast & World under their names. A character gets a frontal face plate and a full-body sheet. Anyone already plated is left alone. Returns when it is done.", { ...PROJECT, brief: str("Who or what to cast, the director's words unchanged. Leave out to cast from the film's script."), note: str("The director's note, if any."), names: names('Exactly who and what to draw, under exactly these names. Nothing else is drawn.') , image_model: IMAGE_MODEL }, ['project']),
  tool('variations', "More pictures of one element, each an edit of its plate so identity and place hold: background plates of a location (other angles, times, weather), looks of a character (costume, age). With no plate yet, one is drawn from the description first and becomes the plate. New ones sit beside the plate. Returns when it is done.", { ...PROJECT, element: str('Who or where, by their Cast & World name.'), kind: { type: 'string', enum: ELEMENT_KINDS, description: 'Only if the element is new.' }, description: str('What it looks like, for an element with no plate.'), direction: str("What should differ, the director's words unchanged."), count: { type: 'integer', minimum: 1, maximum: 8, description: 'How many. Defaults to 4.' } , image_model: IMAGE_MODEL }, ['project', 'element']),
  tool('storyboard', "Draw each shot's storyboard, so the director sees how the shot might look before anything is filmed. From a shot's newest blockout: its cameras' frames as FilmBlock renders them on one sheet, then each frame drawn again as a marker sketch (or the look named) with the plates of who and what is in it, on a second sheet. A shot with no blockout yet is drawn from its shot list: one marker sketch per beat. With shot, draws that one shot. Returns when it is done.", { ...PROJECT, shot: str('The one shot to draw, e.g. "020". Leave out for every shot.'), style: str('The look, if they named one. Left out, boards are marker sketches.'), note: str("The director's note on the drawing."), image_model: IMAGE_MODEL }, ['project']),
  tool('blockout', "Build a shot's blockout: a 3D scene in FilmBlock with the place in plain shapes, a figure for each person, their moves and the camera, from the shot's own words, reference pictures and clips, and the director's direction. With from, changes that blockout as the direction says. FilmBlock opens on it. Returns when it is done, with who each colour stands for.", { ...PROJECT, shot: str('The shot, e.g. "020". Left out, a new blockout opens the next shot, and a changed one stays in its shot.'), refs: names('Pictures and videos to build it from: the place, the staging, the framing, a camera move.'), direction: str("The director's words, unchanged."), from: str('The blockout to change, e.g. P3. Left out, a new one is built.'), seconds: { type: 'number', description: `Its length, only when the director gave one: up to ${BLOCKOUT_SECONDS} s. Left out, the shot's length, else that of the first video in refs, else ${BLOCKOUT_DEFAULT_S} s.` } }, ['project']),
  tool('save_blockout', "Keep a blockout as FilmBlock has it. One nothing was made from yet is updated; otherwise the change becomes a new one, made from it. Renders nothing.", { ...PROJECT, name: str('The blockout it is a change of, if any.'), scene: str("The scene's file in the media store."), frames: { type: 'array', items: { type: 'object' }, description: 'Its pictures: [{ url, at, camera }], the first through its own camera.' }, shot: str('For a new one, the shot it is for. Left out, it opens the next shot.') }, ['project', 'scene']),
  tool('save_blockout_video', 'Keep the clip FilmBlock rendered from a blockout as a take of its shot. Renders nothing.', { ...PROJECT, name: str('The blockout.'), url: str('The clip in the media store.'), seconds: { type: 'number', description: "The clip's length." }, camera: str('The camera it was filmed with, by name.'), step: str('The key of the plan step it is for, if any.'), look: { type: 'string', enum: Object.keys(CLIP_LOOKS), description: 'What it was rendered as. Left out, lit.' } }, ['project', 'name', 'url', 'seconds']),
  tool('grab_frame', 'Take one frame of a video as a picture in the film, from the master, to use as a reference. Renders nothing.', { ...PROJECT, name: str('The video, e.g. T3.'), at: { type: 'number', description: 'Seconds into it.' }, last: { type: 'boolean', description: 'Its last frame instead.' } }, ['project', 'name']),
  tool('edit_image', "Edit a picture from the director's words, optionally with their drawn marks. The new version sits beside the picture it edits. Returns when it is done.", { ...PROJECT, source: str('The picture to edit, e.g. R1.'), marked: str('The copy with their red marks on it, if they drew any.'), instruction: str("The director's words, unchanged."), label: str('What it is.') , image_model: IMAGE_MODEL }, ['project', 'source', 'instruction']),
  tool('generate_video', 'Start a new take from a prompt and references. In the prompt, cite each reference by its name, e.g. @R1, @T3 or @A1, or by @ and the Cast & World name it is the plate of: every name cited must be in refs, video_refs or audio_refs, and code numbers them for the model. Returns at once; use wait.', { ...PROJECT, prompt: str('The prompt.'), refs: names('Reference pictures, in citation order.'), video_refs: names('Reference videos, in citation order.'), audio_refs: names('Reference sounds, in citation order: a voice, music, ambience or an effect the take uses.'), seconds: { type: 'number', description: 'Length in seconds.' }, ratio: str('e.g. 16:9, 9:16, adaptive.'), model: VIDEO_MODEL, quality: { type: 'string', enum: ['draft', 'final'], description: 'draft is 480p and can be finished later, on a model that drafts. final is the finished take now.' }, resolution: str('For a final: one the model renders finals at. Left out, 1080p on a model with MOV finals, else the model\'s own.'), audio: { type: 'boolean', description: 'Generate sound. Defaults to on.' }, label: str('What it is.'), shot: str('The shot it is for, e.g. "020". Left out, a rework stays in its parent\'s shot and a new take opens the next shot.'), parent: str('The result this one reworks, if any.'), director_asked_retry: { type: 'boolean', description: 'Only when the director asked to render inputs that already failed.' } }, ['project', 'prompt', 'seconds', 'quality']),
  tool('edit_video', 'Start an edit of a video: only what the prompt names changes. It must read as an instruction and cite the source by its name, e.g. @T3; cite pictures by name too, each in refs. Length and shape follow the source. Always 1080p MOV: there is no draft edit. Returns at once; use wait.', { ...PROJECT, source: str('The video to edit, e.g. T3.'), prompt: str('The instruction.'), refs: names('Pictures the edit uses, in citation order.'), model: EDIT_MODEL, label: str('What it is.'), director_asked_retry: { type: 'boolean', description: 'Only when the director asked to render inputs that already failed.' } }, ['project', 'source', 'prompt']),
  tool('finish', 'Start the full-resolution final of a draft: the same picture, MOV. Returns at once; use wait.', { ...PROJECT, name: str('The draft.'), resolution: str('1080p or 4K.') }, ['project', 'name']),
  tool('wait', `Wait for renders to end, up to ${WAIT_LIMIT_S} seconds at a time. Name only renders a tool has returned. Call again for what is still running.`, { ...PROJECT, names: names('The renders.') }, ['project', 'names']),
  tool('look', "Check a finished result: one call sees it (a video as frames across its length) with the reference pictures it was made from and its prompt, and answers in words: what it shows, whether each reference holds, what the prompt asked that it lacks, and plain faults. It sees no motion and hears no sound. A video also comes back with its technical facts, its volume and its own URL. There is no need to look at references before a render: write_prompt sees them.", { ...PROJECT, name: str('Its name.'), at: { type: 'array', items: { type: 'number' }, description: 'Seconds to see frames at, instead of across its length.' }, question: str('What to check in particular, if anything.') }, ['project', 'name']),
  tool('label', 'Organise results: set a label, add or remove tags, or move them to a shot. Renders nothing.', { ...PROJECT, names: names('The results.'), label: str('Its label.'), shot: str('The shot they are for, e.g. "020". Empty takes them out of their shot.'), add_tags: names('Tags to add.'), remove_tags: names('Tags to remove.') }, ['project', 'names']),
  tool('cancel', 'Stop renders still running: those this server makes stop now; a video Ark has not begun stops at Ark, one it has begun finishes there and is not recorded. Only when the director asked.', { ...PROJECT, names: names('The running results, e.g. T4.') }, ['project', 'names']),
  tool('set_shot_text', "Set a shot's text in the director's words: what a blockout is built from. The script stays as it is, and breaking it down again keeps these words. Renders nothing.", { ...PROJECT, shot: str('The shot, e.g. "020".'), text: str('Its text.') }, ['project', 'shot', 'text']),
  tool('archive', 'Take results or Library files out of sight, or bring them back. Renders nothing.', { ...PROJECT, ids: names('Version ids.'), urls: names('Library files that are not results of the film.'), archived: { type: 'boolean' } }, ['project', 'archived']),
  tool('forget_media', 'A file was deleted: take it out of the unplaced pool, and say what else still uses it. With ids, take archived results out of the film for good and say which files nothing uses any more.', { ...PROJECT, url: str('The file.'), ids: names('Archived version ids.') }, ['project']),
  tool('merge_film', 'Bring a Studio tab\'s copy of the film into the saved film, creating it if it is new.', { ...PROJECT, name: str('Its name, if it is new.'), studio: { type: 'object', description: 'The film as the tab holds it.' } }, ['project', 'studio']),
  tool('write_prompt', "Write the prompt for a render under its model's prompt spec: a new video, an edit of a video, or a picture. Give a brief: the director's words unchanged where they describe what happens, and what you add, citing references by name. Pass the prompt it returns unchanged to generate_video, edit_video or generate_image; to change it, write it again. Renders nothing.", { ...PROJECT, for: { type: 'string', enum: ['video', 'video_edit', 'image'] }, brief: str("What the render shows: the director's words unchanged, and what you add."), refs: names('Reference pictures, in citation order.'), video_refs: names('Reference videos, for a new video.'), audio_refs: names('Reference sounds, for a new video.'), source: str('The video an edit changes.'), model: str('The model it renders on, only when the director named one.') }, ['project', 'for', 'brief']),
  tool('enhance_prompt', "Rewrite a video prompt under the model's prompt skill, for the director to read before anything renders. Citations, dialogue and events stay. Renders nothing.", { ...PROJECT, prompt: str('The prompt.'), refs: names('Reference pictures.'), video_refs: names('Reference videos.'), audio_refs: names('Reference sounds.'), model: VIDEO_MODEL }, ['project', 'prompt']),
  tool('assemble', "Join each shot's picked take (newest where none is picked), in shot order, into one cut. Answers with the order it used. Renders nothing.", { ...PROJECT, without_missing: { type: 'boolean', description: 'Only when the director agreed to leave out shots with no take yet.' } }, ['project']),
  tool('plan', "Plan a task that takes several steps, for the director to read in the chat, switch steps off and on, and run. Code runs it: steps that don't depend on each other at the same time, and each finished step waits for the director's review before the next one uses what it made. The review is part of every step, never a step of its own. propose checks the steps and saves them; nothing renders. run starts the plan, goes on with one that stopped or failed, or gives the director's approval of what waits for their review. stop starts nothing new: what has begun ends and is kept. switch turns one step on or off.", {
    ...PROJECT,
    action: { type: 'string', enum: ['propose', 'run', 'stop', 'switch'] },
    title: str("What the director asked for, in a few of their words."),
    steps: {
      type: 'array',
      description: 'For propose: the steps, in order.',
      items: {
        type: 'object',
        properties: {
          n: { type: 'integer', description: 'Its number, from 1. In a plan that changes another, after the last finished step.' },
          tool: { type: 'string', enum: Object.keys(PLAN_TOOLS) },
          args: { type: 'object', description: `That tool's own arguments. What step 3 makes is "$3" in a field and @$3 in a text; whoever a cast step draws is cited by name. generate_video, edit_video and generate_image take brief instead of prompt, and the prompt is written from it when the step runs, and count, up to ${MAX_COUNT}, for several from one prompt: the director picks one of them, and "$3" is the one they picked.` },
          after: { type: 'array', items: { type: 'integer' }, description: 'Steps it must wait for that its arguments do not name.' },
        },
        required: ['n', 'tool', 'args'],
      },
    },
    delivers: { type: 'array', items: { type: 'integer' }, description: 'For propose: the steps whose results the director asked for. Left out, the last one.' },
    revises: { type: 'boolean', description: 'For propose: this changes the plan the film has. Its finished steps stay, these steps replace the rest, and a plan under way goes on with them at once.' },
    step: { type: 'integer', description: 'For switch, the step. For run, the step the director approves.' },
    on: { type: 'boolean', description: 'For switch.' },
    picked: names('For run: the one the director picked, where a step made several.'),
  }, ['project', 'action']),
  tool('set_plan', "What the app tells a plan: that FilmBlock could not film a step's blockout, or that the plan is put away.", { ...PROJECT, step: { type: 'integer' }, error: str('Why the clip was not made.'), close: { type: 'boolean' } }, ['project']),
  tool('settle_renders', 'Record every render of this film that has ended.', PROJECT, ['project']),
  tool('results', 'The film for the preview.', PROJECT, ['project']),
  tool('read_transcript', 'The session as saved.', PROJECT, ['project']),
  tool('set_look', 'Keep what the film is made in, and its look.', { ...PROJECT, medium: str('What it is made in; empty: from the script.'), style: str('Its look, in words.') }, ['project']),
  tool('save_teaser', "Save the Concept tab's teaser.", { ...PROJECT, teaser: { type: 'object' } }, ['project', 'teaser']),
  tool('use_teaser', 'Take what the director chose from the teaser into the film: its look, its people, things and places as plates in Cast & World, its pictures, or the teaser as a video.', { ...PROJECT, medium: str('What the film is made in.'), style: str("The film's look."), items: { type: 'array', items: { type: 'object', properties: { kind: { type: 'string', enum: [...ELEMENT_KINDS, 'picture', 'video'] }, name: str('Who or what it is, or its label.'), url: str('The file in the media store.'), description: str('What it is, in words.'), seconds: { type: 'number' }, width: { type: 'integer' }, height: { type: 'integer' } }, required: ['kind', 'name', 'url'] } } }, ['project', 'items']),
  tool('save_transcript', 'Save the session.', { ...PROJECT, transcript: { type: 'array', items: { type: 'object' } } }, ['project', 'transcript']),
];

const typeOf = (v) => (v.kind === 'take' || v.kind === 'cut' ? 'video' : v.kind === 'plate' ? 'image' : v.kind === 'plan' ? 'plan' : v.kind === 'audio' ? 'audio' : null);
// What a result is, in the words a refusal uses.
const A = { image: 'a picture', video: 'a video', plan: 'a plan', audio: 'a sound' };
const KIND_OF = { image: 'plate', video: 'take', audio: 'audio' };
const mediaOf = (v) => v.cacheUrl || v.url;
// A plan that holds a flat layout instead of a blockout: nothing opens one, so the tools leave it out.
const isFlatLayout = (v) => v.kind === 'plan' && !!v.scene && !v.form;
const media = (s) => containersOf(s).flatMap(({ ref, c, label, scope }) => (c?.versions || []).map((v) => ({ ref, v, c, label, scope }))).sort((a, b) => (b.v.at || 0) - (a.v.at || 0)).filter((x) => typeOf(x.v) && !isFlatLayout(x.v));
const byName = (s, id) => media(s).find((x) => x.v.id === id)?.v.name || null;
const originOf = (v) => (v.footage || v.by === 'you' ? 'you' : v.final ? 'final' : v.edit ? 'edit' : 'generated');
// Who each colour of a blockout stands for, as data: 'Maya blue, Tom red'.
const peopleWords = (people) => people.map((p) => `${p.name} ${p.colour}`).join(', ');
const brief = (s, x) => {
  const { v, label: where } = x;
  const about = describeAsset(s, x);
  return {
  name: v.name,
  about: `${about.title} (${about.detail})`,
  ...(about.mention !== v.name ? { also_called: `@${about.mention}` } : {}),
  type: typeOf(v),
  by: originOf(v),
  status: v.status,
  ...(v.shot ? { shot: v.shot } : {}),
  place: where,
  ...(v.label ? { label: v.label } : {}),
  ...(v.parent && byName(s, v.parent) ? { parent: byName(s, v.parent) } : {}),
  ...(v.res ? { res: v.res } : {}),
  ...(v.seconds ? { seconds: v.seconds } : {}),
  ...(v.people?.length ? { people: peopleWords(v.people) } : {}),
  ...(v.lineup?.length ? { left_to_right: v.lineup } : {}),
  ...(v.takeSeconds ? { use_for_a_take_of_seconds: v.takeSeconds } : {}),
  ...(v.draft ? { can_finish: true } : {}),
  ...(v.tags?.length ? { tags: v.tags } : {}),
  ...(v.error ? { error: v.error } : {}),
  };
};
// @ and an element's name is that element's current plate.
const plateNamed = (s, word) => {
  const { name, error } = resolveMention(s, word);
  if (error) fail(error);
  return name || null;
};
const fingerprintOf = (x) => JSON.stringify(x);
const fail = (message) => { throw new Error(message); };
// Words the brief quotes (a line someone says, a sign's text) survive a written prompt as written.
const quotedIn = (text) => [...String(text).matchAll(/["“]([^"”]{3,})["”]|\{([^}]{3,})\}/g)].map((m) => (m[1] || m[2]).trim()).filter((q) => q.split(/\s+/).length >= 2);
const flat = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const toNumber = (t) => String(t).replace(/\[\s*Image\s+(\d+)\s*\]/gi, '@Image$1').replace(/@\s*video\s*(\d+)/gi, '@Video$1').replace(/@\s*audio\s*(\d+)/gi, '@Audio$1');
const imageModelFor = (picked) => (!picked ? defaultImageModelKey() : IMAGE_KEYS.includes(picked) ? picked : fail(`No image model ${picked}. Models: ${IMAGE_KEYS.join(', ')}.`));
const queues = new Map();
const oneAtATime = (id, work) => {
  const run = (queues.get(id) || Promise.resolve()).then(work, work);
  queues.set(id, run.catch(() => {}));
  return run;
};
// Changes to a film that wait for its next save, by project: they go out together, as one save.
const waiting = new Map();
// A call reads its film once for its Project settings; the first read the tool makes is that copy,
// unless the tools have saved the film since: saves are counted by project.
const callScope = new AsyncLocalStorage();
const saves = new Map();
const savesOf = (id) => saves.get(id) || 0;
const countSave = (id) => saves.set(id, savesOf(id) + 1);

// Prompts cite references by name, so adding, dropping or reordering them can't make a citation mean
// a different picture. The numbers the models read are made here, from this render's own lists.
const NUMBERED = /(?:@|\[|\()\s*(?:image|video|audio)\s?\d+/i;
const CITATION = /@([\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)/gu;
// A name typed with a typographic dash is the same name.
const plainDashes = (t) => String(t).replace(DASHES, '-');
// The prompt skill lists the assets a render leaves unused. A render's assets are its references, so a
// line there naming someone outside them points at nothing the model is given: it goes.
const UNUSED = /(【Unused Assets】[^\n]*)\n?([\s\S]*?)(?=\n\s*【|$)/;
const dropUnusedOutside = (prompt, inRender) => String(prompt).replace(UNUSED, (whole, head, body) => {
  const kept = body.split('\n').filter((line) => [...line.matchAll(CITATION)].every(([, word]) => inRender(word)));
  return kept.some((l) => l.trim()) ? `${head}\n${kept.join('\n')}` : '';
}).replace(/\n{3,}/g, '\n\n').trim();
export const citeNumbers = (given, resolve, { images = [], videos = [], audios = [], imageTag = (n) => `@Image${n}` }) => {
  const prompt = plainDashes(given);
  const numbered = NUMBERED.exec(prompt);
  if (numbered) fail(`Cite references by name, like @R1, not "${numbered[0]}".`);
  const ids = new Set([...images, ...videos, ...audios].map((v) => v.id));
  const inRender = (word) => { try { return ids.has(resolve(word).id); } catch { return false; } };
  return dropUnusedOutside(prompt, inRender).replace(CITATION, (whole, word) => {
    const { id, name } = resolve(word);
    const image = images.findIndex((v) => v.id === id);
    if (image >= 0) return imageTag(image + 1);
    const video = videos.findIndex((v) => v.id === id);
    if (video >= 0) return `@Video${video + 1}`;
    const audio = audios.findIndex((v) => v.id === id);
    if (audio >= 0) return `@Audio${audio + 1}`;
    return fail(`The prompt cites ${whole} (${name}), which is not a reference of this render. Add it to the references, or rewrite that part of the prompt.`);
  });
};
// An edit routes as one by citing its source. That citation is the fixed token code can check in any
// language; that the prompt reads as an instruction is the edit prompt step's to hold.
export const checkEditPrompt = (prompt) => {
  if (!/@video\s?1\b/i.test(prompt)) fail('An edit must cite its source by name, e.g. @T3. Without it Seedance renders something new.');
};

// The film with the medium and the look given; one that is not given stays.
const styled = (s, given) => { const set = Object.entries(given).filter(([, v]) => v !== undefined); return set.length ? { ...s, ...Object.fromEntries(set.map(([k, v]) => [k, String(v).trim()])), styleAt: Date.now() } : s; };

export const createFilmTools = ({ api, client, probe, skills, origin = '', files = null, withFilm = (picks, fn) => fn(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() }) => {
  const ctx = { client };
  // A step that carries words of the director's or the planner's: they go in after the step is
  // read, exactly as they are.
  const stepWith = async (skill, step, slot, words, facts = {}) => (await promptStep(skill, step, { ...facts, [slot]: '@@WORDS@@' })).split('@@WORDS@@').join(words);
  // The film's video model, as Project settings picked it.
  // An edit renders on a model with a MOV master: the one named, else the film's.
  const editModelOf = (key = defaultVideoModelKey()) => (MASTER_KEYS.includes(key) ? key : fail(VIDEO_KEYS.includes(key) ? `An edit is a MOV master, and ${videoName(key)} renders none. Edit on: ${MASTER_KEYS.join(', ')}.` : `No video model ${key}. Models: ${MASTER_KEYS.join(', ')}.`));

  const read = async (id) => {
    if (!id) fail('Name the project.');
    try {
      const j = await api.get(`/api/film/cloud?action=load&id=${encodeURIComponent(id)}`);
      return { project: j.project, revision: j.revision, studio: stampCodes(nameVersions(loadStudio(j.project.studio))) };
    } catch (e) {
      if (/No cloud save/.test(e.message)) return null;
      throw e;
    }
  };
  const latest = async (id) => (await read(id)) || fail(`There is no film ${id}.`);
  // The film as the call read it for its settings, once; after that, and after any change, a new read.
  const peek = async (id) => {
    const scope = callScope.getStore();
    if (!scope?.film || scope.film.id !== id) return read(id);
    const { found, saves: readAt } = scope.film;
    scope.film = null;
    return readAt === savesOf(id) ? found : read(id);
  };
  const load = async (id) => (await peek(id)) || fail(`There is no film ${id}.`);
  // What a change adds while a plan's step runs carries the step's key.
  const ofStep = (before, after, step) => {
    const had = new Set(allVersions(before).map((x) => x.v.id));
    return allVersions(after).filter((x) => !had.has(x.v.id)).reduce((acc, x) => patchVersion(acc, x.ref, x.v.id, { step }), after);
  };
  // One save for every change waiting on this film: read it, make each change in the order asked on
  // what the one before left, save on what was read. A change that fails answers its own caller and
  // the rest go on without it. A Studio tab saving first is not a failure of anything: the changes
  // are made again on the newer copy. A film left as it was read is not saved. Changes asked for
  // while the film is being read join this save; later ones wait for the next.
  const commit = async (id) => {
    let batch = null;
    const taken = () => { if (!batch) { batch = waiting.get(id) || []; waiting.delete(id); } return batch; };
    try {
      for (let i = 0; i < SAVE_ATTEMPTS && (!batch || batch.length); i += 1) {
        // eslint-disable-next-line no-await-in-loop
        const { project, revision, studio } = await latest(id);
        taken();
        let film = studio;
        const made = new Map();
        batch = batch.filter((entry) => {
          try {
            const [next, out] = entry.asCaller(() => entry.fn(film));
            film = stampCodes(nameVersions(entry.step ? ofStep(film, next, entry.step) : next));
            made.set(entry, [out, film]);
            return true;
          } catch (e) {
            entry.reject(e);
            return false;
          }
        });
        if (!batch.length) return;
        const unchanged = JSON.stringify(film) === JSON.stringify(studio);
        // eslint-disable-next-line no-await-in-loop
        const saved = unchanged ? {} : await api.post('/api/film/cloud', { project: { ...project, studio: film }, writer: 'tools', baseRevision: revision }, { allow: [409] });
        if (!saved.conflict && saved.error) fail(saved.error);
        if (!saved.conflict) {
          if (!unchanged) countSave(id);
          batch.forEach((entry) => {
            const [out, named] = made.get(entry);
            try { entry.resolve(typeof out === 'function' ? entry.asCaller(() => out(named)) : out); } catch (e) { entry.reject(e); }
          });
          return;
        }
      }
      if (batch.length) fail(`Film ${id} kept changing while saving it.`);
    } catch (e) {
      taken().forEach((entry) => entry.reject(e));
    }
  };
  // A change to the film. `fn` takes the film and returns [the film, what to answer]; it can run
  // more than once, so it only computes.
  const change = (id, fn) => new Promise((resolve, reject) => {
    const scope = callScope.getStore();
    if (scope) scope.film = null;
    const list = waiting.get(id) || [];
    waiting.set(id, list);
    list.push({ fn, resolve, reject, step: scope?.step, asCaller: AsyncResource.bind((run) => run()) });
    if (list.length === 1) oneAtATime(id, () => commit(id));
  });
  const byWord = (s) => s.elements.filter((e) => e.picked && byName(s, e.picked)).map((e) => `@${mentionSlug(e.name)}`);
  const find = (s, name) => media(s).find((x) => x.v.name === String(name).replace(/^@/, '').toUpperCase() || x.v.name === plateNamed(s, name)) || fail(`No result ${name}. The film has: ${media(s).map((x) => x.v.name).join(', ') || 'nothing yet'}${byWord(s).length ? `; and by name: ${byWord(s).join(', ')}` : ''}.`);
  const resolver = (s) => (word) => { const { v } = find(s, word); return { id: v.id, name: v.name }; };
  // A prompt as its render's names, whichever way it was stored.
  const namedPrompt = (s, v) => String(v.prompt || '')
    .replace(/@image\s?(\d+)/gi, (whole, n) => { const name = (v.refs || [])[n - 1]; return name ? `@${name}` : whole; })
    .replace(/@video\s?(\d+)/gi, (whole, n) => { const name = (v.edit ? [byName(s, v.parent)] : v.video_refs || [])[n - 1]; return name ? `@${name}` : whole; })
    .replace(/@audio\s?(\d+)/gi, (whole, n) => { const name = (v.audio_refs || [])[n - 1]; return name ? `@${name}` : whole; });
  const ready = (x) => {
    if (x.v.status === 'running' || x.v.status === 'failed' || x.v.status === 'rejected') fail(`${x.v.name} is ${x.v.status}.`);
    return x.v;
  };
  const pictures = (s, list = []) => list.map((n) => {
    const x = find(s, n);
    if (typeOf(x.v) !== 'image') fail(`${x.v.name} is ${A[typeOf(x.v)]}, not a picture.`);
    return ready(x);
  });
  const videos = (s, list = []) => list.map((n) => {
    const x = find(s, n);
    if (typeOf(x.v) !== 'video') fail(`${x.v.name} is ${A[typeOf(x.v)]}, not a video.`);
    return ready(x);
  });
  const sounds = (s, list = []) => list.map((n) => {
    const x = find(s, n);
    if (typeOf(x.v) !== 'audio') fail(`${x.v.name} is ${A[typeOf(x.v)]}, not a sound.`);
    return ready(x);
  });
  // What the model takes of reference sound: how many clips, how long each and together, and how many
  // references of every type in one render.
  const fitSounds = (model, clips, others) => {
    if (!clips.length) return;
    const cap = videoTraits(model).audioRefs;
    if (!cap) fail(`${videoName(model)} takes no reference sound here. Models that do: ${VIDEO_KEYS.filter((k) => videoTraits(k).audioRefs).join(', ')}.`);
    if (clips.length > cap.clips) fail(`${model} takes ${cap.clips} sounds at most, not ${clips.length}.`);
    const [lo, hi] = ASSET_SPEC.audio.seconds;
    const off = clips.find((v) => !(v.seconds >= lo && v.seconds <= hi));
    if (off) fail(`${off.name} is ${off.seconds || 0} s. A reference sound runs ${lo} to ${hi} s.`);
    const total = Math.round(clips.reduce((n, v) => n + v.seconds, 0) * 100) / 100;
    if (total > cap.seconds) fail(`The sounds run ${total} s together (${clips.map((v) => `${v.name} ${v.seconds} s`).join(', ')}). ${model} takes ${cap.seconds} s of reference sound in all.`);
    if (clips.length + others > cap.assets) fail(`${model} takes ${cap.assets} references in all, not ${clips.length + others}.`);
  };
  // A written prompt keeps every reference the brief cites and every word it quotes: one corrective
  // ask, then nothing is written. `run` takes what to add to the brief and returns the prompt in
  // numbers (@Image1, @Video1).
  // What a prompt in numbers lost of the brief: its citations and the words it quotes.
  const lostOf = (numbered, brief) => {
    const cites = [...new Set([...numbered.matchAll(/@(Image|Video|Audio)(\d+)/g)].map((m) => m[0]))];
    const quotes = quotedIn(brief);
    return (t) => [...cites.filter((c) => !new RegExp(`${c}\\b`, 'i').test(t)), ...quotes.filter((q) => !flat(t).includes(flat(q))).map((q) => `"${q}"`)];
  };
  const writtenPrompt = async (numbered, brief, run, named = (t) => t) => {
    const lostIn = lostOf(numbered, brief);
    let out = await run('');
    let lost = lostIn(out);
    if (lost.length) { out = await run(`\n\n${await stepWith('prompt-writing', 'keep', 'lost', lost.join(', '))}`); lost = lostIn(out); }
    if (!String(out).trim()) fail('The written prompt came back empty.');
    if (lost.length) fail(`The written prompt dropped ${named(lost.join(', '))}. Nothing was written: write it again.`);
    return out;
  };
  const withNames = (text, list, clips, heard = []) => String(text)
    .replace(/@Image\s*(\d+)/gi, (whole, n) => (list[n - 1] ? `@${list[n - 1].name}` : whole))
    .replace(/@Video\s*(\d+)/gi, (whole, n) => (clips[n - 1] ? `@${clips[n - 1].name}` : whole))
    .replace(/@Audio\s*(\d+)/gi, (whole, n) => (heard[n - 1] ? `@${heard[n - 1].name}` : whole));
  // The film's people, as its shot list names them: who a character cue in a text can be.
  const peopleOf = (s) => s.shotList?.people || [];
  // What a blockout's clip is to the take made from it, and who is who in it: by colour, or by where
  // they stand in a clip without colours.
  const clipWords = async (v, n) => {
    const look = CLIP_LOOKS[v.look || 'lit'].colours ? 'clip-coloured' : v.look === 'depth' ? 'clip-depth' : 'clip-grey';
    const who = v.lineup
      ? await Promise.all(v.lineup.map((m) => promptStep('filmblock', 'clip-lineup', { seconds: String(m.seconds), names: m.names.join(', ') })))
      : v.people?.length ? [await promptStep('filmblock', 'clip-colours', { people: peopleWords(v.people) })] : [];
    return promptStep('filmblock', 'clip', { n: String(n), look: (await promptStep('filmblock', look, {})).trim(), people: who.map((t) => t.trim()).join(' ') });
  };
  const writeVideo = async (s, brief, list, clips, roster, model, heard = []) => {
    const told = await Promise.all(clips.map((v, i) => (v.blockout ? clipWords(v, i + 1) : '')));
    const numbered = [citeNumbers(brief, resolver(s), { images: list, videos: clips, audios: heard }), ...told].map((t) => t.trim()).filter(Boolean).join('\n\n');
    // Compose checks the citations and quoted words of the brief with its own checks, in one pass.
    const lostIn = lostOf(numbered, brief);
    const asNumbers = (o) => toNumber([o.action, o.audio].filter(Boolean).join('\n'));
    const out = await composeShotAction({ text: numbered, references: list.map(mediaOf), roster, modelKey: model, derive: false, people: peopleOf(s), keep: (o) => lostIn(asNumbers(o)) }, ctx)
      .catch((e) => { throw new Error(withNames(e.message, list, clips, heard)); });
    return withNames(asNumbers(out), list, clips, heard);
  };
  const inLibrary = (v, name, projectId) => api.post('/api/film/library?action=add', { url: mediaOf(v), assetId: v.assetId || null, name: v.label || name, kind: typeOf(v), project: projectId });
  // A poster is only the still a card shows before its video plays. A video with none is whole, so a
  // frame that can't be taken never stops a render from being recorded: the card shows without it.
  const poster = async (url) => {
    try {
      const { frames } = await api.post('/api/film/frames', { url, timestamps: [0.5], maxWidth: 480 });
      return frames?.[0]?.url || '';
    } catch { return ''; }
  };
  // Every reference rides as an Asset Library asset; one that can't become one stops the render
  // with its name. Nothing is sent without it.
  // They are added together, and the film takes every new id in one save: the ones that made it are
  // kept even when another did not.
  const assetsOf = async (id, list) => {
    const missing = [...new Map(list.filter((v) => !v.assetId).map((v) => [v.name, v])).values()];
    const made = new Map();
    const failed = new Map();
    await runWithConcurrency(missing.map((v) => async () => {
      try {
        const out = await api.post('/api/film/preserve', { url: mediaOf(v), name: v.name });
        if (!out.assetId) fail(`Could not add ${v.name} to the Asset Library${out.assetError ? `: ${out.assetError}` : ''}. Nothing was rendered.`);
        made.set(v.name, out.assetId);
      } catch (e) {
        failed.set(v.name, e);
      }
    }), ASSET_REGISTRATIONS_AT_ONCE);
    if (made.size) await change(id, (s) => [[...made].reduce((acc, [name, assetId]) => { const x = find(acc, name); return patchVersion(acc, x.ref, x.v.id, { assetId }); }, s), null]);
    const first = missing.find((v) => failed.has(v.name));
    if (first) throw failed.get(first.name);
    return list.map((v) => v.assetId || made.get(v.name));
  };
  const refuseFailed = (s, fingerprint, askedAgain) => {
    if (askedAgain || callScope.getStore()?.again) return;
    const before = media(s).find((x) => x.v.status === 'failed' && !x.v.cancelled && x.v.fingerprint === fingerprint);
    if (before) fail(`${before.v.name} failed on exactly these inputs: ${before.v.error}. Tell the director; only they can ask for it again.`);
  };
  const CANCELLED = { status: 'failed', error: 'Cancelled.', cancelled: true };
  const answerFor = (vid) => (n) => brief(n, media(n).find((x) => x.v.id === vid));
  // A finished render lands only on a version still running: one cancelled meanwhile stays cancelled.
  const land = (film, ref, vid, patch) => (allVersions(film).find((y) => y.v.id === vid)?.v.status === 'running' ? patchVersion(film, ref, vid, patch) : film);
  // `first` is a change the same save makes before the version is added.
  // `base.shot` is the version's shot: a code, or how to find it in the film the save is made on.
  const addNew = (id, base, where = UNPLACED, first = (s) => s) => {
    const vid = uid('v-');
    return change(id, (s) => {
      const film = first(s);
      const { shot, ...row } = base;
      const code = typeof shot === 'function' ? shot(film) : shot;
      return [addVersion(film, where, { id: vid, at: now(), by: BY, tags: [], ...row, ...(code !== undefined ? { shot: code } : {}) }), answerFor(vid)];
    }).then((b) => ({ ...b, vid }));
  };
  // A shot as the caller named it.
  const codeNamed = (shot) => {
    const code = asCode(shot);
    if (!code || code.length > 12 || /\s/.test(code)) fail(`A shot is a short number or name like 020, not "${shot}".`);
    return code;
  };
  // What is made from scratch opens the next free shot.
  const openShot = (film) => nextCode(codesOf(film));
  // A video or blockout made from something stays in its shot (in none, when that was cleared); made
  // from something that never had a shot, it opens the next.
  const shotOfSource = (vid) => (film) => { const code = allVersions(film).find((x) => x.v.id === vid)?.v.shot; return code === undefined ? openShot(film) : code; };
  // A picture made from something in a shot stays in it; any other picture has none.
  const pictureShot = (source) => (source?.shot ? { shot: source.shot } : {});
  // The shot list's record of a code, and where its takes go.
  const recordOf = (s, code) => shotsOf(s).find((x) => x.code === code)?.record || null;
  const takesAt = ({ sc, sh }) => ({ at: 'take', sceneId: sc.id, shotId: sh.id });
  // A shot of the shot list by what the caller called it: its code, or its scene's id, title or
  // place in the list. Two of one title are a question, not a guess. `exact` says the code named it.
  const plannedShot = (s, which) => {
    const word = String(which ?? '').trim();
    const list = shotsOf(s).filter((x) => x.planned);
    const coded = word ? list.find((x) => x.code === asCode(word)) : null;
    if (coded) return { ...coded, exact: true };
    const first = (sc) => list.find((x) => x.record.sc.id === sc.id);
    const called = s.scenes.filter((x) => String(x.title || '').trim().toLowerCase() === word.toLowerCase());
    if (called.length > 1) fail(`${called.length} shots are called ${word}: say which, ${called.map((sc) => first(sc)?.code || s.scenes.indexOf(sc) + 1).join(' or ')}.`);
    const sc = s.scenes.find((x) => x.id === word) || called[0] || s.scenes[Number(word) - 1] || fail(`No shot ${word}. Shots: ${list.map((x) => `${x.code} ${x.title}`.trim()).join(', ') || 'none yet'}.`);
    return first(sc) || { code: '', title: sc.title, record: { sc, sh: null } };
  };
  // Save a finished result's fields; if the film can't be saved, keep them for the next settle pass.
  const keep = async (project, vid, name, patch, save) => {
    try {
      return await save(patch);
    } catch (e) {
      unsaved.set(vid, { project, patch });
      throw new Error(`${name} ended, but it could not be saved to the film (${e.message || e}). It is saved on the next check.`);
    }
  };
  // A render shows from the moment it is asked for: getting its references ready can take minutes.
  const start = async (id, base, starter, where, first) => {
    const made = await addNew(id, { ...base, ...RUNNING() }, where, first);
    const settle = (patch) => change(id, (film) => {
      const x = find(film, made.name);
      return [land(film, x.ref, x.v.id, patch), answerFor(x.v.id)];
    });
    let taskId;
    try {
      ({ taskId } = await starter(made));
    } catch (e) {
      return { ...(await keep(id, made.vid, made.name, { status: 'failed', error: e.message || String(e) }, settle)), refused_by_model: true };
    }
    return keep(id, made.vid, made.name, { taskId }, settle);
  };
  // A take stays where its source is: on the shot, or unplaced.
  const onShot = (ref) => (ref.at === 'take' ? ref : UNPLACED);
  const shotRef = (s, shotId) => {
    const scene = s.scenes.find((sc) => findShot(s, sc.id, shotId)) || fail(`No shot ${shotId}.`);
    return { at: 'take', sceneId: scene.id, shotId };
  };

  // A picture that takes a while: it shows as rendering from the start. `work` answers with the
  // version's finished fields, and `extra` says what else the agent hears about it.
  const drawn = async (id, base, work, extra = () => ({}), where = UNPLACED) => {
    const started = await addNew(id, { ...base, ...RUNNING() }, where);
    const settle = (patch) => change(id, (film) => {
      const x = find(film, started.name);
      const done = land(film, x.ref, x.v.id, patch);
      // The first picture an element gets is its plate.
      return [where.at === 'element' && patch.url && !x.c.picked ? pickVersion(done, x.ref, x.v.id, now()) : done, answerFor(x.v.id)];
    });
    let done;
    try {
      done = await work();
    } catch (e) {
      return keep(id, started.vid, started.name, { status: 'failed', error: e.message || String(e) }, settle);
    }
    const added = await keep(id, started.vid, started.name, { status: 'review', ...done }, settle);
    if (added.status !== 'review') return added;
    await inLibrary({ url: done.url, kind: 'plate', label: base.label }, added.name, id);
    return { ...added, ...extra(done) };
  };

  // THE BOARDS: each shot drawn from its newest blockout, or the one shot named. The blockout's
  // frames go on a sheet as they are (the schematic board); then each frame is drawn again in the
  // board's look with the plates of the people in it and of the shot's place, and those go on the
  // storyboard. A shot with no blockout yet is drawn from its shot list's beats. Each shot is drawn on
  // its own: one that fails says why, and the others are drawn all the same. Two shots at a time, two
  // frames of each.
  const BOARDS_AT_ONCE = 2;
  const FRAMES_AT_ONCE = 2;
  const plateOf = (e) => e.versions?.find((v) => v.id === e.picked && !['running', 'failed', 'rejected'].includes(v.status)) || null;
  const placeOf = (s, sh) => {
    const own = (sh.elementIds || []).map((id) => s.elements.find((e) => e.id === id)).filter(Boolean);
    return own.map((e) => (e.viewOf ? s.elements.find((x) => x.id === e.viewOf) : e)).find((e) => e?.kind === 'location')
      || s.elements.find((e) => e.kind === 'location' && !e.viewOf && e.name === sh.sheet?.place) || null;
  };
  // A blockout: a plan that holds a 3D scene. Of a shot's, the newest.
  const isBlockout = (v) => v.kind === 'plan' && !!v.form && !['running', 'failed', 'rejected'].includes(v.status);
  const blockoutOf = (s, code) => media(s).find((x) => x.v.shot === code && isBlockout(x.v))?.v || null;
  const blockoutNamed = (s, name) => { const { v } = find(s, name); return isBlockout(v) ? v : fail(`${v.name} is not a blockout.`); };
  // Someone or something of Cast & World by the name a scene, a beat or a sentence gives them.
  const elementNamed = (s, name) => { const same = (a) => String(a).trim().toLowerCase() === String(name).trim().toLowerCase(); return s.elements.find((e) => !e.viewOf && (same(e.name) || (e.aka || []).some(same))) || null; };
  const shotBoards = async ({ project, s, listed, shot, style, note, imageModel }) => {
    const targets = shot !== undefined ? listed.filter((x) => x.code === codeNamed(shot)) : listed;
    if (!targets.length) fail(`Shot ${codeNamed(shot)} is not in the shot list. Its shots: ${listed.map((x) => x.code).join(', ') || 'none'}.`);
    const sheetFor = (labels) => (urls, grey = false) => api.post('/api/film/board-sheet', { panels: urls.map((url, i) => ({ url, label: labels[i] })), ...(grey ? { grey } : {}) });
    // A shot with no blockout yet is drawn from its shot list: one frame per beat.
    const fromText = async (t) => {
      const sheet = t.record.sh?.sheet;
      const beats = sheet?.beats || [];
      if (!beats.length) fail(`Shot ${t.code} has no blockout and no beats in the shot list to draw from.`);
      const labels = boardLabels(beats.map((b, i) => i > 0 && b.view === beats[i - 1].view));
      const cast = s.elements.filter((e) => e.kind === 'character' && !e.viewOf);
      const personOf = (name) => cast.find((e) => e.name === name || (e.aka || []).includes(name));
      const place = placeOf(s, t.record.sh);
      const placePlate = place && plateOf(place);
      const seen = [...new Set(beats.flatMap((b) => b.who || []))].map((name) => ({ name, v: plateOf(personOf(name) || {}) }));
      const plates = [...new Map([...seen.map((x) => x.v).filter(Boolean), ...(placePlate ? [placePlate] : [])].map((v) => [v.id, v])).values()];
      const refOf = (v) => (v ? plates.findIndex((p) => p.id === v.id) + 1 : 0);
      const board = await drawn(project, { kind: 'plate', tags: ['storyboard'], shot: t.code, label: `Storyboard · shot ${t.code}`, prompt: '', refs: plates.map((v) => v.name), model: imageModel }, async () => {
        const looks = [];
        await runWithConcurrency(beats.map((b, i) => async () => {
          const out = await boardBeat({
            from: (sheet.views || []).find((v) => v.name === b.view)?.from || '',
            people: (b.who || []).map((name) => ({ name, ref: refOf(seen.find((x) => x.name === name)?.v) })),
            place: { title: place?.name || sheet.place || '', ref: refOf(placePlate) },
            action: b.action, looksAt: b.looksAt, references: plates.map(mediaOf), style, note, imageModel,
          }, ctx);
          looks[i] = out.cacheUrl || out.url;
        }), FRAMES_AT_ONCE);
        // the board's own look has no colour: code keeps it so
        return { url: (await sheetFor(labels)(looks, !String(style || '').trim())).url };
      }, () => ({ panels: beats.length, from: 'shot list' }));
      return { board };
    };
    const rows = [];
    await runWithConcurrency(targets.map((t, n) => async () => { try {
      const plan = blockoutOf(s, t.code);
      if (!plan) { rows[n] = await fromText(t); return; }
      const frames = plan.frames || [];
      if (!frames.length) fail(`${plan.name} has no pictures yet: open it in FilmBlock, which takes them.`);
      const labels = boardLabels(frames.map((f, i) => i > 0 && f.camera === frames[i - 1].camera));
      // what happens in a frame: the beat its moment falls in, else the shot's own text
      const beats = t.record?.sh?.sheet?.beats || [];
      const length = beats.reduce((n, b) => n + (Number(b.seconds) || 0), 0);
      const actionAt = (at) => {
        if (!length) return String(t.record?.sh?.quote || plan.text || '');
        let left = Math.min(0.999, Math.max(0, at / (plan.seconds || 1))) * length;
        return beats.find((b) => { left -= Number(b.seconds) || 0; return left < 0; }).action;
      };
      const sheet = sheetFor(labels);
      const base = { kind: 'plate', parent: plan.id, tags: ['storyboard'], shot: t.code };
      const schematic = await drawn(project, { ...base, label: `Schematic board · shot ${t.code}`, prompt: '', refs: [] }, async () => ({ url: (await sheet(frames.map((f) => f.url))).url }), () => ({ panels: frames.length }));
      // The plates: of everyone the blockout holds, then the shot's place; one picture once.
      const seen = (plan.people || []).map((p) => ({ ...p, v: plateOf(elementNamed(s, p.name) || {}) }));
      const place = t.record?.sh ? placeOf(s, t.record.sh) : null;
      const placePlate = place && plateOf(place);
      const plates = [...new Map([...seen.map((x) => x.v).filter(Boolean), ...(placePlate ? [placePlate] : [])].map((v) => [v.id, v])).values()];
      const refOf = (v) => (v ? plates.findIndex((p) => p.id === v.id) + 1 : 0);
      // who and what each picture shows, looking through its camera at its moment
      const { Stage } = await import('./filmblock/stage');
      const scene = await unpackScene(plan.form, sceneFile);
      const stage = new Stage();
      const ids = new Map(shapesOf(scene).map((x) => [x.name, x.id]));
      const shapesAt = frames.map((f) => {
        const n = scene.start + Math.round(f.at * scene.fps);
        stage.sync(scene, null, n);
        const camera = cameraAt(scene, n);
        return seen.map((x) => ({ color: x.colour, figure: x.figure, name: x.name, ref: refOf(x.v), side: stage.shows(camera, ids.get(x.name)) })).filter((x) => x.side);
      });
      const board = await drawn(project, { ...base, label: `Storyboard · shot ${t.code}`, prompt: '', refs: plates.map((v) => v.name), model: imageModel }, async () => {
        const looks = [];
        await runWithConcurrency(frames.map((f, i) => async () => {
          const out = await boardFrame({ frame: f.url, shapes: shapesAt[i], place: { title: place?.name || '', ref: refOf(placePlate) }, action: actionAt(f.at), references: plates.map(mediaOf), style, note, imageModel }, ctx);
          looks[i] = out.cacheUrl || out.url;
        }), FRAMES_AT_ONCE);
        // the board's own look has no colour: code keeps it so
        return { url: (await sheet(looks, !String(style || '').trim())).url };
      }, () => ({ panels: frames.length, from: plan.name, ...(seen.some((x) => !x.v) ? { no_plate: seen.filter((x) => !x.v).map((x) => x.name) } : {}) }));
      rows[n] = { schematic, board };
    } catch (e) { rows[n] = { shot: t.code, status: 'failed', error: e.message || String(e) }; } }), BOARDS_AT_ONCE);
    return { boards: rows };
  };

  // One pass over the renders still running: `only` these names, or everything the agent started.
  // A check that fails leaves its render running for the next pass, and the Library comes first, so
  // a render recorded in the film is always in the Library too. Renders that ended together land
  // together and are recorded in one save. Answers with how many still run and the film as the pass
  // left it.
  const settlePass = async (id, only) => {
    const waiting = [...unsaved].filter(([, w]) => w.project === id);
    if (waiting.length) {
      await change(id, (film) => [waiting.reduce((acc, [vid, w]) => { const x = allVersions(acc).find((y) => y.v.id === vid); return x ? land(acc, x.ref, vid, w.patch) : acc; }, film), null]);
      waiting.forEach(([vid]) => unsaved.delete(vid));
    }
    const { studio: s } = await load(id);
    const asked = only && only.map((n) => find(s, n).v.name);
    const mine = (x) => x.v.status === 'running' && (asked ? asked.includes(x.v.name) : x.v.by !== 'board');
    const open = media(s).filter((x) => mine(x) && x.v.taskId);
    // Work this server never ran, with no render at Ark to ask after, ended with the server that ran it.
    const ended = media(s).filter((x) => mine(x) && !x.v.taskId && x.v.by !== 'board' && x.v.server !== SERVER)
      .map((x) => ({ id: x.v.id, patch: { status: 'failed', error: 'It stopped when the server restarted. Make it again.' } }));
    const dead = ended.length;
    // What one render's status makes of its version: the fields to record, or nothing while it runs.
    const check = async (x) => {
      const st = await api.get(`/api/seedance-status?taskId=${encodeURIComponent(x.v.taskId)}`, { allow: [404, 500, 502, 503, 504] });
      if (st.status === 'succeeded' && st.video_url) {
        const [posterUrl] = await Promise.all([
          poster(st.video_cache_url || st.video_url),
          inLibrary({ ...x.v, url: st.video_url, cacheUrl: st.video_cache_url || null }, x.v.name, id),
        ]);
        return {
          status: 'review', url: st.video_url, cacheUrl: st.video_cache_url || null, lastFrameUrl: st.last_frame_cache_url || st.last_frame_url || null, posterUrl: posterUrl || x.v.posterUrl || '',
          format: /\.mov(\?|$)/i.test(st.video_url) ? 'mov' : 'mp4',
          ...(x.v.isDraft ? { draft: { taskId: x.v.taskId, modelKey: x.v.model, at: now() } } : {}),
        };
      }
      if (['failed', 'expired', 'cancelled'].includes(st.status)) return { status: 'failed', error: st.error?.message || st.error || `The render ${st.status}.` };
      if (!st.status && /not.?found/i.test(JSON.stringify(st.details || ''))) return { status: 'failed', error: 'Ark no longer has this render.' };
      return null;
    };
    const checks = await eachOf(open, LAND_PARALLEL, async (x) => {
      try {
        return { patch: await check(x) };
      } catch (e) {
        return isNetworkError(e.message) ? {} : { error: e };
      }
    });
    checks.forEach((c, i) => { if (c.patch) ended.push({ id: open[i].v.id, patch: c.patch }); });
    // Something else may have recorded it since this pass read the film.
    let film = s;
    if (ended.length) {
      film = await change(id, (read) => [ended.reduce((acc, e) => {
        const x = media(acc).find((y) => y.v.id === e.id);
        return x?.v.status === 'running' ? patchVersion(acc, x.ref, e.id, e.patch) : acc;
      }, read), (saved) => saved]);
    }
    // A 10-bit master can't play in a browser: its copy to watch is made ahead, so it is ready before
    // anyone opens it. One that fails here is asked for again by the player when the take is opened,
    // and the player says why if it fails there.
    ended.filter((e) => e.patch.format === 'mov').forEach((e) => {
      api.post('/api/film/preview', { url: e.patch.cacheUrl || e.patch.url })
        .then(({ url }) => change(id, (film) => {
          const x = media(film).find((y) => y.v.id === e.id);
          return [x ? patchVersion(film, x.ref, e.id, { playUrl: url }) : film, null];
        }))
        .catch(() => {});
    });
    const broken = checks.find((c) => c.error);
    if (broken) throw broken.error;
    return { running: open.length - (ended.length - dead), film };
  };
  const settle = (id, only) => passInTurn(id, only ? JSON.stringify(only) : '', () => settlePass(id, only));

  // THE BLOCKOUT. What the planner is told of the film: the shot's words, who is in it, its place with
  // its plate, and the references as pictures. Everyone the shot list puts in the shot must be there.
  const blockoutWords = (step, slots) => promptStep('filmblock', step, slots);
  const mentions = (text, name) => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(text);
  const sceneFile = { put: files?.keep, getText: async (url) => (await files.read(url)).toString('utf8'), getBase64: async (url) => (await files.read(url)).toString('base64') };
  // What the film keeps of a scene beside its file.
  const factsOf = (scene) => {
    const people = shapesOf(scene).map(({ name, colour, figure }) => ({ name, colour, figure }));
    const cams = camerasOf(scene);
    return { seconds: secondsOf(scene), people, text: `${peopleWords(people) || 'nobody'}; ${cams.length} camera${cams.length === 1 ? '' : 's'}` };
  };
  const buildBlockout = async ({ project, asked, refs, direction, from, seconds: given }) => {
    const { studio: s } = await load(project);
    const prior = from ? blockoutNamed(s, from) : null;
    const code = asked === undefined ? prior?.shot || null : codeNamed(asked);
    const record = code ? recordOf(s, code) : null;
    const sh = record?.sh || null;
    const quote = String(sh?.quote || '').trim();
    // the shot list's plan of the shot: its landmarks, its cameras and who does what in each. A text
    // the director changed since stands alone.
    const plan = sh && !sh.edited ? namedText(s, sh.motion).trim() : '';
    const text = quote || plan;
    const words = String(direction || '').trim();
    // the cameras the plan cuts between; the director's own words may ask for other ones
    const cameras = plan && !words ? (sh.sheet?.beats || []).filter((b, i, all) => !i || b.view !== all[i - 1].view).length : 0;
    if (prior && !words && !refs.length) fail(`Say what changes in ${prior.name}.`);
    if (!prior && !text && !words && !refs.length) fail('Say what to block out: a shot with a text, a reference, or a direction.');
    const picked = refs.map((n) => { const x = find(s, n); const v = ready(x); if (!['image', 'video'].includes(typeOf(v))) fail(`${v.name} is ${A[typeOf(v)]}: a blockout is built from pictures and videos.`); return v; });
    const clip = picked.find((v) => typeOf(v) === 'video');
    const seconds = Number(given) || prior?.seconds || Number(sh?.seconds) || clip?.seconds || BLOCKOUT_DEFAULT_S;
    if (!(seconds >= 1 && seconds <= BLOCKOUT_SECONDS)) fail(`A blockout runs 1 to ${BLOCKOUT_SECONDS} s, not ${seconds}.`);
    const place = sh ? placeOf(s, sh) : null;
    const placePlate = place && plateOf(place);
    const attached = [...picked, ...(!prior && placePlate && !picked.some((v) => v.id === placePlate.id) ? [placePlate] : [])];
    const seen = await Promise.all(attached.map((v) => referenceOf({ name: v.name, type: typeOf(v), url: mediaOf(v), poster: v.posterUrl, seconds: v.seconds }, (q) => api.post('/api/film/frames', q))));
    const { planBlockout } = await import('./filmblock/blockout');
    const shotText = quote && plan ? await blockoutWords('shot-planned', { shot: quote, plan }) : text || await blockoutWords('no-shot-text');
    const people = [...new Set((sh?.sheet?.beats || []).flatMap((b) => b.who || []).map((n) => elementNamed(s, n)?.name || n))];
    let ask;
    if (prior) ask = await blockoutWords('blockout-change', { shot: shotText, direction: words || await blockoutWords('as-references') });
    else {
      const inWords = s.elements.filter((e) => !e.viewOf && ['character', 'prop'].includes(e.kind) && !people.includes(e.name) && [text, words].some((t) => mentions(t, e.name))).map((e) => e.name);
      const cast = await Promise.all([...people, ...inWords].map((name) => blockoutWords('cast-line', { name, about: elementNamed(s, name)?.desc || '' })));
      const where = place ? await blockoutWords(placePlate ? 'place-plated' : 'place-named', { name: place.name, about: place.desc || '', plate: placePlate?.name || '' }) : sh?.sheet?.place || await blockoutWords('no-place');
      ask = await blockoutWords('blockout', { shot: shotText, place: where, cast: cast.map((l) => l.trim()).join('\n') || await blockoutWords('no-cast'), seconds: String(seconds), frames: String(Math.round(seconds * BLOCKOUT_FPS)), direction: words || await blockoutWords('no-direction') });
    }
    const title = String(record?.sh.title || record?.sc.title || '').trim();
    const out = await planBlockout({
      scene: prior ? await unpackScene(prior.form, sceneFile) : emptyScene(title, seconds),
      isNew: !prior,
      direction: ask,
      people: prior ? [] : people,
      cameras: prior ? 0 : cameras,
      cast: s.elements.filter((e) => !e.viewOf && e.kind === 'character').map((e) => e.name),
      refs: seen,
      words: blockoutWords,
      ask: async ({ system, prompt, images }) => (await ctx.client.reason({ prompt, systemPrompt: system, images, modelId: getModel('reasoner'), reasoningEffort: getRuntime().reasoningEffort })).content,
    });
    const facts = factsOf(out.scene);
    const made = await addNew(project, { kind: 'plan', status: 'review', label: prior?.label || title || words.slice(0, 60), form: await packScene(out.scene, sceneFile.put), ...facts, tags: ['blockout'], refs: picked.map((v) => v.name), prompt: words, ...(prior ? { parent: prior.id } : {}), shot: code || (prior ? shotOfSource(prior.id) : openShot) });
    return { name: made.name, shot: made.shot || '', ...(prior ? { from: prior.name } : {}), seconds: facts.seconds, people: facts.people.map(({ name, colour }) => ({ name, colour })), cameras: camerasOf(out.scene).map((c) => c.name), about: out.message, ...(out.not_in_picture.length ? { not_in_picture: out.not_in_picture } : {}), ...(out.hidden.length ? { subject_hidden: out.hidden } : {}), ...(out.floating.length ? { not_standing: out.floating } : {}), ...(out.leftOut.length ? { left_out: out.leftOut } : {}), ...(out.fewer ? { fewer_cameras: out.fewer } : {}) };
  };

  // THE PLAN: saved in the film, checked before the director reads it, and run by code (plan/run.js).
  const planOf = (id, s) => (hasPlan(s.plan) ? asItStands(s.plan, planRuns.has(id), platesOf(s)) : null);
  const planSaid = (id, s, full = false) => { const plan = planOf(id, s); const effects = planEffects(plan, platesOf(s)); return { title: plan.title, state: phaseOf(plan, effects), steps: planLines(plan, effects, full) }; };
  const planHere = (id, s) => planOf(id, s) || fail('The film has no plan.');
  // A stopped plan cancels what ModelArk has not begun. A cancel that does not go through leaves its
  // render to finish, like one that has begun.
  const cancelQueued = async (project, wanted) => {
    const { studio: s } = await latest(project);
    const open = wanted.map((n) => find(s, n)).filter((x) => x.v.status === 'running' && x.v.taskId);
    const gone = (await Promise.all(open.map(async (x) => ((await api.post('/api/film/cancel', { taskId: x.v.taskId }).catch(() => ({}))).cancelled ? x.v.id : null)))).filter(Boolean);
    if (gone.length) await change(project, (film) => [gone.reduce((acc, vid) => land(acc, allVersions(acc).find((x) => x.v.id === vid).ref, vid, CANCELLED), film), null]);
  };
  const runner = createPlanRunner({
    read: async (id) => (await latest(id)).studio,
    change,
    call: (name, args, scope) => callTool(name, args, scope),
    settle: async (id, list) => (await settle(id, list)).film,
    cancelQueued,
    isNetworkError,
    sleep,
    now,
    runs: planRuns,
  });
  const PLAN = {
    propose: async ({ project, title = '', steps, delivers, revises = false }) => {
      const { studio: s } = await load(project);
      const old = planOf(project, s);
      const phase = old && phaseOf(old, planEffects(old, platesOf(s)));
      if (revises && !old) fail('The film has no plan to change: propose it without revises.');
      if (!revises && ['running', 'stopping'].includes(phase)) fail(`The plan "${old.title}" is running. Change it with revises, or stop it first.`);
      if (!revises && !String(title).trim()) fail('Give the plan a title: what the director asked for.');
      // What waited for review has had it: this change is the director's answer.
      const kept = revises ? old.steps.filter((x) => ['done', 'running', 'review'].includes(x.state)).map((x) => (x.state === 'review' ? { ...x, state: 'done' } : x)) : [];
      const film = {
        results: media(s).map((x) => ({ name: x.v.name, mention: describeAsset(s, x).mention, type: typeOf(x.v), status: x.v.status, board: (x.v.tags || []).includes('storyboard'), draft: !!x.v.draft })),
        elements: Object.entries(platesOf(s)).map(([name, plate]) => ({ name, plate })),
        limits: (model = defaultVideoModelKey()) => { const t = videoTraits(model); return { name: videoName(model), min: MIN_SHOT_SECONDS, max: t.maxSeconds, refs: t.refCap, drafts: draftFinalsOf(model).length > 0, finals: (t.movAt || []).length ? t.movAt : t.res }; },
      };
      const checked = checkPlan({ steps, delivers, kept, film, filmTools: FILM_TOOLS });
      if (checked.problems.length) fail(checked.problems.join('\n'));
      const plan = { id: revises ? old.id : uid('plan-'), title: String(title).trim() || old.title, at: now(), going: !!old?.going && revises, delivers: checked.delivers, steps: [...kept, ...checked.steps.map((x) => ({ ...x, key: uid('step-') }))] };
      const put = () => change(project, (film_) => [{ ...film_, plan }, plan.id]);
      // The director asked for the change while it was under way: it goes on with it.
      if (plan.going) await runner.start(project, put);
      else await put();
      return planSaid(project, (await latest(project)).studio);
    },

    switch: async ({ project, step: n, on }) => {
      if (typeof on !== 'boolean') fail('Say on: true or false.');
      const { studio: s } = await load(project);
      const { id } = planHere(project, s);
      const put = () => change(project, (film) => {
        const plan = planHere(project, film);
        const step = stepNamed(plan, n) || fail(`The plan has no step ${n}. It has ${plan.steps.map((x) => x.n).join(', ')}.`);
        if (['done', 'review', 'running'].includes(step.state)) fail(`Step ${n} is ${step.state === 'running' ? 'running' : 'done'}.`);
        return [{ ...film, plan: { ...plan, at: now(), steps: plan.steps.map((x) => (x.n === n ? { ...x, on, state: 'waiting', error: '' } : x)) } }, id];
      });
      if (planHere(project, s).going) await runner.start(project, put);
      else await put();
      return planSaid(project, (await latest(project)).studio);
    },

    // Starting, going on after a stop or a failure, and the director's word on what waits for review.
    run: async ({ project, step: n, picked = [] }) => {
      const { studio: s } = await load(project);
      const plan = planHere(project, s);
      const effects = planEffects(plan, platesOf(s));
      const phase = phaseOf(plan, effects);
      if (phase === 'done') fail('Every step of the plan is done.');
      const waiting = plan.steps.filter((x) => standOf(plan, effects, x) === 'review');
      const names_ = picked.map((name) => find(s, name).v.name);
      const approved = n !== undefined ? waiting.filter((x) => x.n === n) : names_.length ? waiting.filter((x) => names_.some((name) => x.results.includes(name))) : phase === 'review' || plan.going ? waiting : [];
      if (n !== undefined && !approved.length) fail(`Step ${n} is not waiting for the director's review.`);
      if (names_.length && !approved.length) fail(waiting.length ? `The choice is from ${waiting.flatMap((x) => x.results).join(', ')}, not ${names_.join(', ')}.` : 'The plan is not waiting for a choice.');
      const answers = new Map(approved.map((x) => {
        const there = x.results.filter((name) => { const r = media(s).find((y) => y.v.name === name); return r && !r.v.archived && r.v.status !== 'rejected'; });
        if (!isChoice(x) || there.length < 2) return [x.n, there];
        if (names_.length !== 1) fail(`Which one? ${there.join(', ')}.`);
        return [x.n, x.results.includes(names_[0]) ? names_ : fail(`The choice is from ${x.results.join(', ')}, not ${names_[0]}.`)];
      }));
      // What they chose is the film's choice too: a shot's take, someone's plate.
      for (const name of names_.filter((w) => approved.some((x) => isChoice(x) && x.results.includes(w)))) {
        const x = find(s, name);
        if ((x.v.kind === 'take' && x.v.shot && !x.v.blockout) || x.ref.at === 'element') await TOOLS.pick({ project, name }); // eslint-disable-line no-await-in-loop
      }
      await runner.start(project, () => change(project, (film) => {
        const { lost: _lost, ...current } = planHere(project, film);
        if (current.id !== plan.id) fail('The plan changed: read it again.');
        const next = (x) => {
          if (answers.has(x.n)) return { ...x, state: 'done', picked: answers.get(x.n) };
          // What failed is tried again because the director asked, on a prompt written anew.
          if (!answers.size && x.state === 'failed') return { ...x, state: 'waiting', again: true, prompt: '', error: '' };
          return x;
        };
        return [{ ...film, plan: { ...current, going: true, at: now(), steps: current.steps.map(next) } }, current.id];
      }));
      return planSaid(project, (await latest(project)).studio);
    },

    // Nothing new starts. The steps at work cancel what is still in the queue, and keep the rest.
    stop: ({ project }) => change(project, (film) => {
      const plan = planHere(project, film);
      return [{ ...film, plan: { ...plan, going: false, at: now() } }, (s) => planSaid(project, s)];
    }),
  };

  const TOOLS = {
    plan: (args) => (PLAN[args.action] || fail(`No action ${args.action}. Actions: ${Object.keys(PLAN).join(', ')}.`))(args),

    set_plan: ({ project, step: n, error, close = false }) => change(project, (film) => {
      const plan = planHere(project, film);
      if (close) {
        if (['running', 'stopping'].includes(phaseOf(plan, planEffects(plan, platesOf(film))))) fail('The plan is running. Stop it first.');
        return [{ ...film, plan: { at: now(), steps: [] } }, { closed: true }];
      }
      if (!stepNamed(plan, n) || !error) fail('Say which step, and why.');
      return [{ ...film, plan: { ...plan, at: now(), steps: plan.steps.map((x) => (x.n === n ? { ...x, clipError: String(error) } : x)) } }, { step: n }];
    }),

    ensure_project: async ({ project, name }) => {
      if (await peek(project)) return { project };
      const given = String(name || '').trim();
      await api.post('/api/film/cloud', { project: { id: project, name: given, title: given, studio: emptyStudio() }, writer: 'tools', baseRevision: null });
      return { project, created: true };
    },

    add_media: async ({ project, data_url, url, label = '' }) => {
      if (!data_url === !url) fail('Give the file as data_url or url, one of them.');
      await load(project);
      const staged = data_url
        ? await api.post('/api/film/upload', { dataUrl: data_url, name: label })
        : await api.post('/api/film/preserve', { url, name: label });
      const source = staged.cacheUrl || staged.url || url;
      const facts = await probe(source);
      if (!KIND_OF[facts.type]) fail('Only pictures, videos and sounds can be added.');
      if (facts.type === 'audio' && !ASSET_SPEC.audio.formats.includes(facts.format)) fail(`A sound is an mp3 or wav file, not ${facts.format || 'this format'}.`);
      const added = await addNew(project, { url: source, assetId: staged.assetId || null, label, kind: KIND_OF[facts.type], by: 'you', footage: facts.type === 'video', status: 'review', seconds: facts.seconds || null, ...(facts.type === 'audio' ? {} : { width: facts.width, height: facts.height }), ...(facts.type === 'video' ? { posterUrl: await poster(source) } : {}) });
      await api.post('/api/film/library?action=add', { url: source, assetId: staged.assetId || null, name: label || added.name, kind: facts.type, project });
      return { ...added, facts, ...(staged.assetId ? {} : { not_usable_as_reference: staged.assetError || 'It is not in the Asset Library.' }) };
    },

    list_project: async ({ project, tag }) => {
      const { project: p, studio: s } = await load(project);
      return {
        name: p.title || p.name,
        script: s.script || '',
        cast_and_world: s.elements.map((el) => ({ id: el.id, name: el.name, kind: el.kind, description: el.desc, plate: byName(s, el.picked) })),
        shots: shotsOf(s).map(({ code, title, planned, sheet, record }) => {
          const used = takeOfCode(s, code);
          const sh = record?.sh;
          return { shot: code, title, planned, ...(sh ? { seconds: sh.seconds, text: namedText(s, sh.motion), ...(goneRefs(s, sh.motion).length ? { gone_from_cast_and_world: goneRefsMessage(goneRefs(s, sh.motion)) } : {}) } : {}), sheet, ...(blockoutOf(s, code) ? { blockout: blockoutOf(s, code).name } : {}), take: used?.v.name || null, ...(used ? { picked: used.picked } : {}) };
        }),
        results: media(s).filter((x) => !x.v.archived && (!tag || (x.v.tags || []).includes(tag))).map((x) => brief(s, x)),
        ...(planOf(project, s) ? { plan: planSaid(project, s, true) } : {}),
      };
    },

    read_result: async ({ project, name }) => {
      const { studio: s } = await load(project);
      const x = find(s, name);
      return { ...brief(s, x), prompt: namedPrompt(s, x.v), refs: x.v.refs || [], video_refs: x.v.video_refs || [], ...(x.v.audio_refs?.length ? { audio_refs: x.v.audio_refs } : {}), model: x.v.model, ratio: x.v.ratio, ...(x.v.plan ? { plan: x.v.plan } : {}), ...(isBlockout(x.v) ? { text: x.v.text } : {}) };
    },

    read_skill: async ({ id } = {}) => {
      const list = await skills();
      if (!id) return { skills: list.map((x) => ({ id: x.id, description: x.description })) };
      const hit = list.find((x) => x.id === id);
      if (!hit) fail(`No skill ${id}. Skills: ${list.map((x) => x.id).join(', ')}.`);
      return { id, text: hit.text };
    },

    search_library: async ({ project, query = '', kind }) => {
      const { items = [] } = await api.get(`/api/film/library?project=${encodeURIComponent(project)}&film=1`);
      const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
      const hits = items.filter((it) => (!kind || it.kind === kind) && words.every((w) => String(it.name || '').toLowerCase().includes(w)));
      return { items: hits.slice(0, 40).map((it) => ({ id: it.id, name: it.name, kind: it.kind })), total: hits.length };
    },

    use_from_library: async ({ project, id }) => {
      const { items = [] } = await api.get(`/api/film/library?project=${encodeURIComponent(project)}&film=1`);
      const it = items.find((x) => x.id === id) || fail(`No Library item ${id}.`);
      const { studio: s } = await load(project);
      const there = media(s).find((x) => mediaOf(x.v) === it.url);
      if (there) return brief(s, there);
      const facts = await probe(it.url);
      if (!KIND_OF[facts.type]) fail('Only pictures, videos and sounds can be added.');
      return addNew(project, { url: it.url, assetId: it.assetId || null, label: it.name, kind: KIND_OF[facts.type], by: 'you', footage: facts.type === 'video', status: 'review', seconds: facts.seconds || null, libraryId: it.id });
    },

    // A shot added by hand is filed under a scene of its own, as the shot list files each of its
    // shots, at its place in shot order.
    add_shot: ({ project, title, seconds, text = '', shot: asked, after }) => {
      if (!String(title || '').trim()) fail('Give the shot a title.');
      const named = asked === undefined ? null : codeNamed(asked);
      return change(project, (s) => {
        const codes = codesOf(s);
        if (named && recordOf(s, named)) fail(`The shot list already has shot ${named}.`);
        const code = named || (after !== undefined ? betweenCode(codes, codeNamed(after)) : nextCode(codes));
        const shot = { ...newShot({ title, seconds, motion: text }), code };
        const before = s.scenes.reduce((n, sc, i) => (sc.shots.some((sh) => compareCodes(sh.code, code) < 0) ? i + 1 : n), 0);
        const scenes = [...s.scenes.slice(0, before), { ...newScene(title, { text }), shots: [shot] }, ...s.scenes.slice(before)];
        return [{ ...s, scenes }, { shot: code, title: shot.title, seconds: shot.seconds }];
      });
    },

    // Placing moves a version out of the unplaced pool. A picture becomes its element's plate.
    place: ({ project, name, element, kind, description = '', shot }) => {
      if (!element === !shot) fail('Say where it goes: element or shot, one of them.');
      return change(project, (s) => {
        const x = find(s, name);
        if (x.ref.at !== 'unplaced') fail(`${x.v.name} already has its place: ${x.label}.`);
        const without = updateContainer(s, UNPLACED, (c) => ({ ...c, versions: c.versions.filter((v) => v.id !== x.v.id) }));
        if (shot) {
          if (typeOf(x.v) !== 'video') fail(`${x.v.name} is ${A[typeOf(x.v)]}: a shot takes videos.`);
          const code = codeNamed(shot);
          const record = recordOf(s, code);
          const moved = { ...x.v, shot: code, shotAt: now() };
          return [record ? addVersion(without, takesAt(record), moved) : patchVersion(s, x.ref, x.v.id, { shot: code, shotAt: now() }), answerFor(x.v.id)];
        }
        if (typeOf(x.v) !== 'image') fail(`${x.v.name} is ${A[typeOf(x.v)]}: Cast & World takes pictures.`);
        const known = s.elements.find((e) => e.name.toLowerCase() === String(element).trim().toLowerCase());
        if (!known && !ELEMENT_KINDS.includes(kind)) fail(`${element} is new: say its kind (${ELEMENT_KINDS.join(', ')}).`);
        const el = known || newElement({ kind, name: element, desc: description });
        const ref = { at: 'element', id: el.id };
        const withElement = known ? without : { ...without, elements: [...without.elements, el] };
        return [pickVersion(addVersion(withElement, ref, x.v), ref, x.v.id, now()), answerFor(x.v.id)];
      });
    },

    // A take is picked for its shot, wherever it sits; a picture for the element it is a plate of.
    pick: ({ project, name }) => change(project, (s) => {
      const x = find(s, name);
      if (x.v.kind === 'take') {
        if (!x.v.shot) fail(`${x.v.name} is in no shot yet: say which shot it is for first.`);
        ready(x);
        return [pickTake(s, x, now()), answerFor(x.v.id)];
      }
      if (x.ref.at === 'unplaced') fail(`${x.v.name} has no place yet: place it first.`);
      ready(x);
      return [pickVersion(s, x.ref, x.v.id, now()), answerFor(x.v.id)];
    }),

    reject: ({ project, name }) => change(project, (s) => {
      const x = find(s, name);
      const rejected = rejectVersion(s, x.ref, x.v.id, now());
      return [x.v.kind === 'take' ? patchVersion(rejected, x.ref, x.v.id, { pickAt: now() }) : rejected, answerFor(x.v.id)];
    }),

    generate_image: async ({ project, prompt, refs = [], model: picked, size = '2K', label = '' }) => {
      if (!String(prompt || '').trim()) fail('The prompt is empty.');
      const model = imageModelFor(picked);
      const { studio: s } = await load(project);
      const list = pictures(s, refs);
      const sent = citeNumbers(prompt, resolver(s), { images: list, imageTag: (n) => `[Image ${n}]` });
      const base = { kind: 'plate', label, prompt, refs: list.map((v) => v.name), model };
      return drawn(project, base, async () => {
        const out = await api.post('/api/film/imagine', { prompt: sent, referenceImages: list.map(mediaOf), size: clampSizeForModel(model, size), model: getModel(model), optimizePrompt: false });
        return { url: out.cacheUrl || out.url };
      });
    },

    write_screenplay: async ({ project, idea, note = '' }) => {
      if (!String(idea || '').trim()) fail('Say what the film is.');
      const text = await writeScreenplay({ idea, note }, ctx);
      await change(project, (s) => {
        const before = String(s.script || '').trim();
        const kept = before && before !== text ? { ...s, brief: { ...s.brief, versions: [{ id: uid('v-'), at: now(), by: 'you', kind: 'script', status: 'kept', text: before, title: 'Your brief' }, ...s.brief.versions] } } : s;
        return [{ ...kept, script: text, scriptAt: now() }, null];
      });
      return { script: text };
    },

    // The director's script, as they wrote it.
    set_script: ({ project, script = '' }) => change(project, (s) => [{ ...s, script: String(script), scriptAt: now() }, { saved: true }]),

    // What the film is made in, and its look, as the director set them.
    set_look: ({ project, medium, style }) => change(project, (s) => [styled(s, { medium, style }), { saved: true }]),

    // The Concept tab's teaser, saved whole by the tab that edits it. An older copy never replaces a newer one.
    save_teaser: ({ project, teaser }) => change(project, (s) => [(s.teaser?.at || 0) > (teaser?.at || 0) ? s : { ...s, teaser }, { saved: true }]),

    // What the director chose from the teaser, in one save. Someone or something the film has takes the
    // picture as its plate and keeps the ones before it; a file the film holds already is not added twice.
    use_teaser: async ({ project, medium, style, items = [] }) => {
      const stray = items.find((x) => !isLocalMediaUrl(x.url));
      if (stray) fail(`The picture of ${stray.name} is not in the media store.`);
      const rows = await Promise.all(items.map(async (x) => ({ ...x, vid: uid('v-'), ...(x.kind === 'video' ? { posterUrl: await poster(x.url) } : {}) })));
      const out = await change(project, (s) => {
        const isNew = (film, x) => !media(film).some((m) => mediaOf(m.v) === x.url);
        const film = rows.reduce((acc, x) => {
          const base = { id: x.vid, at: now(), by: BY, tags: ['teaser'], label: x.name, status: 'review', url: x.url, cacheUrl: x.url, refs: [] };
          if (x.kind === 'video') return isNew(acc, x) ? addVersion(acc, UNPLACED, { ...base, kind: 'cut', posterUrl: x.posterUrl, seconds: x.seconds, width: x.width, height: x.height, format: 'mp4' }) : acc;
          const plate = { ...base, kind: 'plate', ...(x.description ? { prompt: x.description } : {}) };
          if (x.kind === 'picture') return isNew(acc, x) ? addVersion(acc, UNPLACED, plate) : acc;
          const known = elementNamed(acc, x.name);
          const el = known || newElement({ kind: x.kind, name: x.name, desc: x.description });
          const ref = { at: 'element', id: el.id };
          const withEl = known ? acc : { ...acc, elements: [...acc.elements, el] };
          const there = (el.versions || []).find((v) => mediaOf(v) === x.url);
          return pickVersion(there ? withEl : addVersion(withEl, ref, plate), ref, there ? there.id : x.vid, now());
        }, styled(s, { medium, style }));
        return [film, (n) => rows.map((x) => { const v = media(n).find((m) => m.v.id === x.vid)?.v; return { name: x.name, url: x.url, kind: v?.kind, result: v?.name || null }; })];
      });
      await Promise.all(out.filter((x) => x.result).map((x) => inLibrary({ url: x.url, kind: x.kind, label: x.name }, x.result, project)));
      return { results: out.map(({ name, result }) => ({ name, result })) };
    },

    // Each shot's picked take (else its newest) in shot order, as one file, and the order it used.
    // Shots with no take yet are named before anything is made, and left out only when asked.
    assemble: async ({ project, without_missing = false }) => {
      const { studio: s } = await load(project);
      const shots = shotsOf(s).map((x) => ({ code: x.code, used: takeOfCode(s, x.code) }));
      const used = shots.filter((x) => x.used);
      const takes = used.map((x) => x.used.v);
      if (!takes.length) fail('No shot has a take yet.');
      const missing = shots.filter((x) => !x.used).map((x) => x.code);
      if (missing.length && !without_missing) fail(`${missing.length} of ${shots.length} shots have no take yet: ${missing.join(', ')}.`);
      const out = await api.post('/api/film/stitch', { shots: takes.map((v) => (isLocalMediaUrl(mediaOf(v)) ? `${origin}${mediaOf(v)}` : mediaOf(v))), name: 'Cut' });
      if (!out.cacheUrl) fail('The assembled cut was not stored.');
      const added = await addNew(project, { kind: 'cut', status: 'review', url: out.cacheUrl, cacheUrl: out.cacheUrl, posterUrl: await poster(out.cacheUrl), label: 'Cut', refs: takes.map((v) => v.name), parent: null }, { at: 'cut' });
      await inLibrary({ url: out.cacheUrl, kind: 'cut', label: 'Cut' }, added.name, project);
      return { ...added, order: used.map((x) => ({ shot: x.code, take: x.used.v.name, picked: x.used.picked })) };
    },

    // The film laid out from its script. Breaking a film down again rebuilds its shot list, so it is
    // asked for by name: a heading that stays keeps its shot, its code and its takes; one that is gone
    // leaves the list, and stays gone when other copies of the film merge in, while its takes stay.
    // A length the director asked for is each scene's target, within what one take can run; a scene that
    // still misses it after one corrective ask is said, not hidden.
    shot_list: async ({ project, script, note = '', seconds, replace = false }) => {
      if (seconds !== undefined && !(Number(seconds) > 0)) fail(`A shot's length is a number of seconds, not ${seconds}.`);
      const [least, most] = sheetSeconds();
      const asked = seconds === undefined ? null : Math.min(most, Math.max(least, Math.round(Number(seconds))));
      const { studio: s } = await load(project);
      // The film keeps the script as it was written; the breakdown reads it without its outer blank lines.
      const written = String(script ?? s.script ?? '');
      const text = written.trim();
      if (!text) fail('There is no script: the film has none and none was given.');
      if (parseScript(text).form !== 'screenplay') fail('Nothing in the script starts with INT. or EXT., so it is not a screenplay: each shot needs its heading.');
      if (s.scenes.length && !replace) fail(`The film already has ${s.scenes.length} shot${s.scenes.length === 1 ? '' : 's'}: breaking it down again rebuilds the shot list from the script. A shot whose heading stays keeps its number and takes, and nothing made is deleted. Only the director can agree to that.`);
      const list = await shotList({ script: text, note, seconds: asked }, ctx);
      // The list names the script it read as the film keeps it.
      const payload = { ...list, scriptHash: scriptHash(written) };
      const changed = [
        asked && asked !== Number(seconds) ? `You asked for ${seconds} s a shot; a shot is one take of ${least} to ${most} s, so each aims at ${asked} s.` : '',
        ...list.scenes.map((sc, i) => (sc.sheet && lengthOff(sc.sheet.seconds, asked) ? `Shot ${i + 1} runs ${sc.sheet.seconds} s, not ${asked} s.` : '')),
      ].filter(Boolean);
      return change(project, (film) => {
        const next = withRemovals(film, { ...applyShotList({ ...film, script: text, scriptAt: now() }, payload), script: written });
        return [next, {
          ...(changed.length ? { seconds_changed: changed.join(' ') } : {}),
          scenes: next.scenes.map((sc, i) => ({ id: sc.id, n: i + 1, title: sc.title, shots: sc.shots.map((sh) => ({ id: sh.id, shot: sh.code, title: sh.title, seconds: sh.seconds })), ...(list.scenes[i].error ? { error: list.scenes[i].error } : {}) })),
          waiting_for_plates: next.elements.filter((e) => !plateOf(e)).map((e) => e.name),
        }];
      });
    },

    // The views a scene's shots need that have no plate yet.
    scene_views: async ({ project, scene_id, image_model }) => {
      const imageModel = imageModelFor(image_model);
      const { studio: s } = await load(project);
      const scene = plannedShot(s, scene_id).record.sc;
      const jobs = scene.shots.flatMap((shot) => (shot.sheet?.viewIds || []).map((id) => s.elements.find((e) => e.id === id)).filter((el) => el && !plateOf(el)).map((el) => ({ shot, el })));
      if (!jobs.length) return { results: [], note: 'Every view of this shot has a plate.' };
      const unplated = [...new Set(jobs.map((j) => s.elements.find((e) => e.id === j.el.viewOf)))].filter((b) => !b || !plateOf(b));
      if (unplated.length) fail(`${unplated.map((b) => b?.name || 'The place').join(', ')} has no plate, and views are drawn from it.`);
      const results = await Promise.all(jobs.map(async ({ shot, el }) => {
        const base = s.elements.find((e) => e.id === el.viewOf);
        const plate = plateOf(base);
        const row = { kind: 'plate', label: el.name, parent: plate.id, refs: [plate.name], tags: ['view'], ...pictureShot(plate) };
        return drawn(project, row, async () => {
          const instruction = await promptStep('camera-views', 'view', { place: base.name, landmarks: shot.sheet.landmarks, from: el.desc });
          const out = await plateEdit({ instruction, refs: [mediaOf(plate)], imageModel }, ctx);
          return { url: out.cacheUrl || out.url, prompt: out.prompt };
        }, () => ({}), { at: 'element', id: el.id });
      }));
      return { results };
    },

    merge_film: async ({ project, name, studio }) => {
      const given = String(name || '').trim();
      if (!(await peek(project))) await api.post('/api/film/cloud', { project: { id: project, name: given, title: given, studio: emptyStudio() }, writer: 'tools', baseRevision: null });
      return change(project, (s) => [mergeStudio(s, loadStudio(studio)), (n) => ({ names: Object.fromEntries(media(n).map((x) => [x.v.id, x.v.name])) })]);
    },

    // Casting as Studio runs it: the plan first, every element waiting for a plate included, then
    // one render per plate. The first plate an element gets becomes its plate; a body sheet rides
    // along on the face's version.
    cast: async ({ project, brief: words = '', note = '', names: wanted = [], image_model }) => {
      const imageModel = imageModelFor(image_model);
      const { studio: s } = await load(project);
      const idea = String(words || s.script || '').trim();
      if (!idea) fail('There is nothing to cast from: the film has no script and no words were given.');
      const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
      const waiting = s.elements.filter((e) => !e.viewOf && e.kind !== 'prop' && !plateOf(e));
      const existing = s.elements.filter((e) => !e.viewOf).map((e) => ({ name: e.name, kind: e.kind, plated: !waiting.includes(e) && !wanted.some((n) => same(n, e.name)) }));
      // Who must come back: the names given, or else everyone waiting for a plate.
      const owed = wanted.length ? wanted : waiting.map((e) => e.name);
      const exactly = wanted.length ? await stepWith('cast', 'cast-names', 'names', wanted.join(', ')) : '';
      const look = styleOf(s);
      const fullNote = [look ? await stepWith('cast', 'cast-style', 'style', look) : '', note, exactly].filter(Boolean).join('\n');
      const kindOf = (c) => CAST_ROLE[String(c.type || c.role || '').trim().toLowerCase()];
      const absent = (out) => owed.filter((n) => !out.arr.some((c) => same(c.name, n)));
      // Everything to be drawn has one of the cast's own types: a plate's shape follows from it.
      const drawnOf = (out) => out.arr.filter((c) => !wanted.length || wanted.some((n) => same(n, c.name)));
      const untyped = (out) => drawnOf(out).filter((c) => !kindOf(c)).map((c) => String(c.name));
      const types = Object.keys(CAST_ROLE).join(', ');
      let plan = await castPlanFromIdea({ idea, existing, note: fullNote }, ctx);
      if (absent(plan).length || untyped(plan).length) {
        const asks = [
          absent(plan).length ? await stepWith('cast', 'cast-left-out', 'names', absent(plan).join(', ')) : '',
          untyped(plan).length ? await stepWith('cast', 'cast-no-type', 'names', untyped(plan).join(', '), { types }) : '',
        ].filter(Boolean);
        plan = await castPlanFromIdea({ idea, existing, note: [fullNote, ...asks].filter(Boolean).join('\n') }, ctx);
      }
      if (absent(plan).length) fail(`Casting left out ${absent(plan).join(', ')}. Nothing was drawn.`);
      if (untyped(plan).length) fail(`Casting gave ${untyped(plan).join(', ')} no type (${types}). Nothing was drawn.`);
      const style = !look || String(plan.style).toLowerCase().includes(look.toLowerCase()) ? plan.style : [look, plan.style].filter(Boolean).join('. ');
      // Asked for by name, only those are drawn.
      const arr = drawnOf(plan).map((c, i) => ({ ...c, id: i }));
      const slots = arr.map((c) => ({ name: String(c.name).slice(0, 80), kind: kindOf(c), vid: uid('v-'), entry: c }));
      const named = await change(project, (film) => {
        const next = slots.reduce((acc, slot) => {
          const known = acc.elements.find((e) => e.kind === slot.kind && same(e.name, slot.name));
          const el = known || newElement({ kind: slot.kind, name: slot.name });
          const withEl = known ? acc : { ...acc, elements: [...acc.elements, el] };
          return addVersion(withEl, { at: 'element', id: el.id }, { id: slot.vid, at: now(), by: BY, tags: ['cast'], kind: 'plate', label: slot.name, ...RUNNING(), style });
        }, film);
        return [next, (n) => Object.fromEntries(slots.map((slot) => [slot.vid, media(n).find((x) => x.v.id === slot.vid).v.name]))];
      });
      const settleSlot = (slot, patch) => change(project, (film) => {
        const x = media(film).find((y) => y.v.id === slot.vid);
        const done = land(film, x.ref, slot.vid, patch);
        return [patch.url && !x.c.picked ? pickVersion(done, x.ref, slot.vid, now()) : done, null];
      });
      const pending = [];
      await castDraftFromParsed({ arr, style, imageModel, max: arr.length }, ctx, {
        onEntry: (entry) => {
          const slot = slots[Number(entry.assetId)];
          const url = entry.cacheUrl || entry.url;
          if (!entry.primary) {
            if (!entry.failed) pending.push(change(project, (film) => [patchVersion(film, media(film).find((y) => y.v.id === slot.vid).ref, slot.vid, (v) => ({ extras: [...(v.extras || []), { url, label: 'body', prompt: entry.prompt }] })), null]));
            return;
          }
          if (entry.failed) { pending.push(settleSlot(slot, { status: 'failed', prompt: entry.prompt, error: entry.error || 'The plate did not render.' })); return; }
          pending.push(inLibrary({ url, kind: 'plate', label: slot.name }, named[slot.vid], project).then(() => settleSlot(slot, { status: 'review', url, prompt: entry.prompt })));
        },
        // Plates that failed already said why: this only reaches the ones still open.
      }).catch((e) => slots.forEach((slot) => pending.push(change(project, (film) => [patchVersion(film, media(film).find((y) => y.v.id === slot.vid).ref, slot.vid, (v) => (v.status === 'running' ? { status: 'failed', error: e.message || String(e) } : {})), null]))));
      await Promise.all(pending);
      const { studio: done } = await load(project);
      // Props in Cast & World with no plate yet: said, so none is missed unseen.
      const unplated = done.elements.filter((e) => e.kind === 'prop' && !e.viewOf && !plateOf(e)).map((e) => e.name);
      return { style, results: slots.map((slot) => brief(done, media(done).find((x) => x.v.id === slot.vid))), ...(unplated.length ? { unplated } : {}) };
    },

    // Studio's variations: the source goes in as [Image 1] and each picture is an edit of it.
    variations: async ({ project, element, kind, description = '', direction = '', count = 4, image_model }) => {
      const imageModel = imageModelFor(image_model);
      if (!String(element || '').trim()) fail('Say who or where.');
      if (!(Number.isInteger(count) && count >= 1 && count <= 8)) fail(`Variations come 1 to 8 at a time, not ${count}.`);
      const key = String(element).replace(/^@/, '').trim().toLowerCase();
      const { studio: s } = await load(project);
      const known = s.elements.find((e) => e.name.toLowerCase() === key || mentionSlug(e.name).toLowerCase() === key);
      if (!known && !ELEMENT_KINDS.includes(kind)) fail(`${element} is new: say its kind (${ELEMENT_KINDS.join(', ')}).`);
      const base = known ? plateOf(known) : null;
      const words = [known?.desc || description, direction].filter(Boolean).join('. ');
      if (!base && !words) fail(`${known?.name || element} has no plate: say what it looks like.`);
      const el = known || newElement({ kind, name: String(element).replace(/^@/, '').trim(), desc: description });
      const ref = { at: 'element', id: el.id };
      const made = Array.from({ length: count }, () => uid('v-'));
      const row = (status, extra = {}) => ({ at: now(), by: BY, tags: ['variation'], kind: 'plate', label: `${el.name} variation`, status, ...(base ? { parent: base.id, refs: [base.name], ...pictureShot(base) } : {}), ...extra });
      await change(project, (film) => {
        const withEl = film.elements.some((e) => e.id === el.id) ? film : { ...film, elements: [...film.elements, el] };
        return [made.reduce((acc, id) => addVersion(acc, ref, row('running', { id, prompt: direction, server: SERVER })), withEl), null];
      });
      const settleOne = (id, patch) => change(project, (film) => [land(film, ref, id, patch), (n) => { const x = media(n).find((y) => y.v.id === id); return x.v.status === patch.status ? x.v.name : null; }]);
      const pending = [];
      const draw = el.kind === 'character' ? characterVariations : locationVariations;
      const out = await draw({ imageUrl: base ? mediaOf(base) : '', direction: base ? (direction || words) : withFilmStyle(s, words), count, imageModel }, ctx, {
        onItem: (item, i) => {
          const url = item.cacheUrl || item.url;
          pending.push(settleOne(made[i], { status: 'review', url, prompt: item.prompt }).then((name) => name && inLibrary({ url, kind: 'plate', label: `${el.name} variation` }, name, project)));
        },
        onFail: (i, message) => pending.push(settleOne(made[i], { status: 'failed', error: message })),
        onAnchor: (a) => {
          const id = uid('v-');
          const url = a.cacheUrl || a.url;
          pending.push(change(project, (film) => [pickVersion(addVersion(film, ref, { ...row('review'), id, url, label: el.name, tags: ['cast'], parent: undefined }), ref, id, now()), (n) => media(n).find((x) => x.v.id === id).v.name]).then((name) => inLibrary({ url, kind: 'plate', label: el.name }, name, project)));
        },
      }).catch((e) => ({ thrown: e.message || String(e) }));
      await Promise.all(pending);
      if (out.thrown) await Promise.all(made.map((id) => settleOne(id, { status: 'failed', error: out.thrown })));
      const { studio: done } = await load(project);
      return { element: el.name, plate: byName(done, done.elements.find((e) => e.id === el.id).picked), results: made.map((id) => brief(done, media(done).find((x) => x.v.id === id))) };
    },

    // The storyboard: each shot drawn from its blockout, or from its shot list before it has one.
    storyboard: async ({ project, shot, style = '', note = '', image_model }) => {
      const { studio: s } = await load(project);
      const listed = shotsOf(s).filter((x) => x.planned);
      if (!listed.length) fail('The film has no shot list: break the script down into shots first.');
      return shotBoards({ project, s, listed, shot, style, note, imageModel: imageModelFor(image_model) });
    },

    // A shot's blockout, built from its words and the references, or one that exists, changed. The one
    // it was changed from stays as it was.
    blockout: async ({ project, shot, refs = [], direction = '', from, seconds }) => buildBlockout({ project, asked: shot, refs, direction, from, seconds }),

    // What was made from a blockout shows it as it was then: a change after that is a new blockout.
    save_blockout: async ({ project, name, scene: form, frames = [], shot }) => {
      const facts = factsOf(await unpackScene(form, sceneFile));
      const shown = { form, formAt: now(), frames: frames.map(({ url, at, camera }) => ({ url, at, camera })), ...(frames[0] ? { url: frames[0].url, width: 1280, height: 720 } : {}), ...facts };
      const { studio: s } = await load(project);
      const prior = name ? blockoutNamed(s, name) : null;
      if (prior && !allVersions(s).some((x) => x.v.parent === prior.id)) {
        return change(project, (film) => { const x = find(film, prior.name); return [patchVersion(film, x.ref, prior.id, shown), { name: prior.name, shot: prior.shot || '' }]; });
      }
      const made = await addNew(project, { kind: 'plan', status: 'review', label: prior?.label || '', tags: ['blockout'], refs: prior?.refs || [], ...shown, ...(prior ? { parent: prior.id, shot: shotOfSource(prior.id) } : { shot: shot === undefined ? openShot : codeNamed(shot) }) });
      return { name: made.name, shot: made.shot || '' };
    },

    // The clip is a reference for the shot's take, and says who its shapes are.
    save_blockout_video: async ({ project, name, url, seconds, camera = '', look = 'lit', step }) => {
      if (!CLIP_LOOKS[look]) fail(`A blockout video is ${Object.keys(CLIP_LOOKS).join(', ')}, not ${look}.`);
      const { studio: s } = await load(project);
      if (step) {
        // two tabs open on the film may both have filmed it: the step has one clip
        const there = media(s).find((x) => x.v.step === step);
        if (there) return brief(s, there);
        callScope.getStore().step = step;
      }
      const plan = blockoutNamed(s, name);
      const label = ['Blockout', plan.label, camera, look === 'lit' ? '' : look].filter(Boolean).join(' · ');
      let who = { people: plan.people || [] };
      if (!CLIP_LOOKS[look].colours) {
        const { Stage } = await import('./filmblock/stage');
        const scene = await unpackScene(plan.form, sceneFile);
        const through = camera ? camerasOf(scene).find((c) => c.name === camera)?.id || fail(`${plan.name} has no camera called ${camera}.`) : null;
        who = { lineup: new Stage().lineup(scene, shapesOf(scene), through).map((m) => ({ seconds: Math.round(m.at * seconds * 10) / 10, names: m.names })) };
      }
      const made = await addNew(project, { kind: 'take', status: 'review', blockout: true, url, posterUrl: await poster(url), seconds, takeSeconds: plan.seconds, ratio: '16:9', width: 1280, height: 720, format: 'mp4', label, look, tags: ['blockout'], ...who, parent: plan.id, refs: [], shot: shotOfSource(plan.id) });
      await inLibrary({ url, kind: 'take', label }, made.name, project);
      return made;
    },

    // The rewrite works in the numbers the skill knows; the director reads names. Whatever the
    // rewrite drops of what was cited gets one corrective ask, then their prompt stands.
    write_prompt: async ({ project, for: kind, brief, refs = [], video_refs = [], audio_refs = [], source, model }) => {
      if (!String(brief || '').trim()) fail('The brief is empty.');
      if (!['video', 'video_edit', 'image'].includes(kind)) fail('Say what the prompt is for: video, video_edit or image.');
      const { studio: s } = await load(project);
      const list = pictures(s, refs);
      const roster = list.map((v, i) => `image ${i + 1}: ${describeAsset(s, find(s, v.name)).title}`);
      // A video a brief cites is either the one an edit changes or a reference of a new video, and each has
      // its own field. A brief that cites one outside those fields is told both ways to say which.
      const givenVideos = new Set(videos(s, kind === 'video_edit' ? [source].filter(Boolean) : kind === 'video' ? video_refs : []).map((v) => v.id));
      const stray = [...plainDashes(brief).matchAll(CITATION)].map(([, word]) => { try { return find(s, word).v; } catch { return null; } }).find((v) => v && typeOf(v) === 'video' && !givenVideos.has(v.id));
      if (stray && kind !== 'video_edit') fail(`The brief cites @${stray.name}, a video. To change ${stray.name}, write the prompt with for: video_edit and source: ${stray.name}. To use it as a reference of a new video, write it with for: video and ${stray.name} in video_refs.`);
      if (kind === 'image') {
        const key = imageModelFor(model);
        const numbered = citeNumbers(brief, resolver(s), { images: list });
        const SLOT = '@@BRIEF@@';
        const systemPrompt = await promptStep('image-prompt', 'write', { refCount: String(list.length), skill: await requireSkillLine(key) });
        const prompt = await writtenPrompt(numbered, brief, async (extra) => {
          const { content } = await ctx.client.reason({ prompt: (await promptStep('image-prompt', 'write-user', { refRoster: roster.join('\n') || await promptStep('image-prompt', 'no-pictures'), text: SLOT })).split(SLOT).join(numbered + extra), systemPrompt, images: list.map(mediaOf), modelId: getModel('reasoner'), reasoningEffort: getRuntime().reasoningEffort });
          return toNumber(String(content || '').replace(/^```\w*\s*|\s*```$/g, '').trim());
        }, (t) => withNames(t, list, []));
        return { prompt: withNames(prompt, list, []), model: key };
      }
      const key = model || defaultVideoModelKey();
      if (!VIDEO_KEYS.includes(key)) fail(`No video model ${key}. Models: ${VIDEO_KEYS.join(', ')}.`);
      if (kind === 'video_edit') {
        editModelOf(key);
        if (!source) fail('Say which video the edit changes: source.');
        const [src] = videos(s, [source]);
        const numbered = citeNumbers(brief, resolver(s), { images: list, videos: [src] });
        const prompt = await writtenPrompt(numbered, brief, async (extra) => {
          const out = await editShotAction({ text: numbered + extra, master: { url: mediaOf(src), duration: src.seconds, label: src.name }, references: list.map(mediaOf), roster, modelKey: key }, ctx);
          return toNumber([out.action, out.audio].filter(Boolean).join('\n'));
        }, (t) => withNames(t, list, [src]));
        return { prompt: withNames(prompt, list, [src]), model: key };
      }
      const clips = videos(s, video_refs);
      const heard = sounds(s, audio_refs);
      fitSounds(key, heard, list.length + clips.length);
      return { prompt: await writeVideo(s, brief, list, clips, roster, key, heard), model: key };
    },

    // The director's own prompt, rewritten under the model's skill for them to read first.
    enhance_prompt: async ({ project, prompt, refs = [], video_refs = [], audio_refs = [], model = defaultVideoModelKey() }) => {
      if (!String(prompt || '').trim()) fail('The prompt is empty.');
      const { studio: s } = await load(project);
      const list = pictures(s, refs);
      const roster = list.map((v, i) => `image ${i + 1}: ${describeAsset(s, find(s, v.name)).title}`);
      return { prompt: await writeVideo(s, prompt, list, videos(s, video_refs), roster, model, sounds(s, audio_refs)) };
    },

    grab_frame: async ({ project, name, at, last = false }) => {
      const { studio: s } = await load(project);
      const [v] = videos(s, [name]);
      const seconds = v.seconds || (await probe(mediaOf(v))).seconds || 0;
      const t = last ? Math.max(0, seconds - FRAME_S) : Number(at);
      if (!(t >= 0 && t <= seconds)) fail(`${v.name} runs ${seconds} s: there is no frame at ${at}.`);
      const { frames } = await api.post('/api/film/frames', { url: mediaOf(v), timestamps: [t] });
      const url = frames?.[0]?.url || fail(`No frame came back from ${v.name}.`);
      const label = `${v.name} ${last ? 'last frame' : `at ${t.toFixed(1)} s`}`;
      const added = await addNew(project, { kind: 'plate', status: 'kept', url, cacheUrl: url, label, parent: v.id, tags: ['frame'], ...pictureShot(v) });
      await inLibrary({ url, kind: 'plate', label }, added.name, project);
      return added;
    },

    edit_image: async ({ project, source, marked, instruction, label, image_model }) => {
      if (!String(instruction || '').trim()) fail('Say what changes.');
      const imageModel = imageModelFor(image_model);
      const { studio: s } = await load(project);
      const [src] = pictures(s, [source]);
      const [marks] = marked ? pictures(s, [marked]) : [];
      const { ref } = find(s, source);
      const vid = uid('v-');
      // An edited board is still a board of its shot.
      const base = { id: vid, at: now(), by: BY, tags: src.plan ? ['previz'] : (src.tags || []).includes('storyboard') ? ['storyboard'] : [], kind: 'plate', label: label ?? src.label ?? '', prompt: instruction, refs: [src.name, ...(marks ? [marks.name] : [])], parent: src.id, edit: true, model: imageModel, ...(src.plan ? { plan: src.plan } : {}), ...pictureShot(src) };
      await change(project, (film) => [addVersion(film, ref, { ...base, ...RUNNING() }), null]);
      const settle = (patch) => change(project, (film) => {
        const x = media(film).find((y) => y.v.id === vid);
        return [land(film, x.ref, vid, patch), answerFor(vid)];
      });
      let out;
      try {
        out = await storyboardKeyframe({ body: instruction, refs: [mediaOf(marks || src)], imageModel, frameEdit: true, frameEditAnnotated: !!marks }, ctx);
      } catch (e) {
        return keep(project, vid, `The edit of ${src.name}`, { status: 'failed', error: e.message || String(e) }, settle);
      }
      const url = out.cacheUrl || out.url;
      const added = await keep(project, vid, `The edit of ${src.name}`, { status: 'review', url, prompt: out.prompt }, settle);
      if (added.status === 'review') await inLibrary({ url, kind: 'plate', label: base.label }, added.name, project);
      return added;
    },

    generate_video: async ({ project, prompt, refs = [], video_refs = [], audio_refs = [], seconds, ratio = '16:9', model = defaultVideoModelKey(), quality, resolution: askedRes, audio = true, label = '', shot: asked, shot_id, parent, director_asked_retry = false }) => {
      if (!String(prompt || '').trim()) fail('The prompt is empty.');
      if (!VIDEO_KEYS.includes(model)) fail(`No video model ${model}. Models: ${VIDEO_KEYS.join(', ')}.`);
      if (!['draft', 'final'].includes(quality)) fail('Say the quality: draft or final.');
      const traits = videoTraits(model);
      const master = (traits.movAt || []).length > 0;
      if (quality === 'draft' && !draftFinalsOf(model).length) fail(`${videoName(model)} has no draft mode. Ask for quality final, or draft on ${VIDEO_KEYS.filter((k) => draftFinalsOf(k).length).join(', ')}.`);
      const finals = master ? traits.movAt : traits.res;
      const resolution = askedRes || (master ? FINAL_RES : traits.resDefault);
      if (quality === 'final' && !finals.includes(resolution)) fail(`${model} renders finals at ${finals.join(' or ')}, not ${resolution}.`);
      if (!(seconds >= MIN_SHOT_SECONDS && seconds <= traits.maxSeconds)) fail(`${model} renders ${MIN_SHOT_SECONDS} to ${traits.maxSeconds} seconds, not ${seconds}.`);
      if (refs.length > traits.refCap) fail(`${model} takes ${traits.refCap} pictures at most, not ${refs.length}.`);
      const { studio: s } = await load(project);
      const list = pictures(s, refs);
      const clips = videos(s, video_refs);
      const heard = sounds(s, audio_refs);
      fitSounds(model, heard, list.length + clips.length);
      const sent = citeNumbers(prompt, resolver(s), { images: list, videos: clips, audios: heard });
      const parentId = parent ? find(s, parent).v.id : null;
      const parentAt = parent ? find(s, parent).ref : null;
      // The shot it is for: the one named (a planned shot's takes sit on its record), else its parent's,
      // else the next free one. Studio names a shot by its record's id.
      const named = asked === undefined ? null : codeNamed(asked);
      const record = named ? recordOf(s, named) : null;
      const where = shot_id ? shotRef(s, shot_id) : record ? takesAt(record) : !named && parentAt?.at === 'take' ? parentAt : UNPLACED;
      const shot = named || (shot_id ? (film) => findShot(film, where.sceneId, shot_id)?.code : parentId ? shotOfSource(parentId) : openShot);
      const fingerprint = fingerprintOf({ prompt, refs: list.map((v) => v.name), clips: clips.map((v) => v.name), ...(heard.length ? { sounds: heard.map((v) => v.name) } : {}), seconds, ratio, model, quality, resolution });
      refuseFailed(s, fingerprint, director_asked_retry);
      const draft = quality === 'draft';
      const base = { kind: 'take', shot, label, prompt, refs: list.map((v) => v.name), video_refs: clips.map((v) => v.name), ...(heard.length ? { audio_refs: heard.map((v) => v.name) } : {}), model, seconds, ratio, res: draft ? DRAFT_RES : resolution, isDraft: draft, fingerprint, ...(parentId ? { parent: parentId } : {}), ...(where.at === 'take' ? { used: usedOf(s, findShot(s, where.sceneId, where.shotId)) } : {}) };
      return start(project, base, async () => {
        const ids = await assetsOf(project, [...list, ...clips, ...heard]);
        const assetIds = ids.slice(0, list.length);
        const clipIds = ids.slice(list.length, list.length + clips.length);
        const soundIds = ids.slice(list.length + clips.length);
        return startTake({
        motion: sent, refUrls: list.map(mediaOf), refRoles: [], durationSec: seconds, resolution: draft ? DRAFT_RES : resolution, ratio, generateAudio: audio, modelKey: model, draft, outputFormat: draft || !master ? null : 'mov', videoRefUrls: clipIds.map((a) => `asset://${a}`), audioRefUrls: soundIds.map((a) => `asset://${a}`),
      }, assetIds, ctx, { nameOf: (u) => list.find((v) => mediaOf(v) === u)?.name || 'a reference picture' });
      }, where);
    },

    edit_video: async ({ project, source, prompt, refs = [], model: askedModel, label = '', director_asked_retry = false }) => {
      if (!String(prompt || '').trim()) fail('The prompt is empty.');
      const model = editModelOf(askedModel);
      const { studio: s } = await load(project);
      const [src] = videos(s, [source]);
      if (src.seconds && (src.seconds < 4 || src.seconds > 30)) fail(`${src.name} is ${src.seconds} s. An edit takes 4 to 30 s, so it can't be edited as it is.`);
      const list = pictures(s, refs);
      const sent = citeNumbers(prompt, resolver(s), { images: list, videos: [src] });
      checkEditPrompt(sent);
      const fingerprint = fingerprintOf({ source: src.name, prompt, refs: list.map((v) => v.name), model });
      refuseFailed(s, fingerprint, director_asked_retry);
      const base = { kind: 'take', edit: true, shot: shotOfSource(src.id), label, prompt, parent: src.id, refs: list.map((v) => v.name), model, seconds: src.seconds, res: FINAL_RES, fingerprint };
      return start(project, base, async () => {
        const [srcAsset, ...assetIds] = await assetsOf(project, [src, ...list]);
        return startTake({
        motion: sent, refUrls: list.map(mediaOf), refRoles: [], durationSec: 'auto', resolution: FINAL_RES, ratio: null, generateAudio: true, modelKey: model, draft: false, outputFormat: 'mov', videoRefUrls: [`asset://${srcAsset}`],
      }, assetIds, ctx, { nameOf: (u) => list.find((v) => mediaOf(v) === u)?.name || 'a reference picture' });
      }, onShot(find(s, src.name).ref));
    },

    finish: async ({ project, name, resolution = FINAL_RES }) => {
      const { studio: s } = await load(project);
      const { v: d } = find(s, name);
      if (!d.draft?.taskId) fail(`${d.name} is not a finished draft, so there is nothing to finish.`);
      if (now() - d.draft.at >= DRAFT_MODE.ttlMs) fail(`${d.name} is past the 7 days a draft can be finished in. Render it again.`);
      const finals = draftFinalsOf(d.draft.modelKey);
      if (!finals.includes(resolution)) fail(`${d.model} finishes drafts at ${finals.join(' or ')}, not ${resolution}.`);
      const fingerprint = fingerprintOf({ finish: d.name, resolution });
      refuseFailed(s, fingerprint, false);
      const base = { kind: 'take', final: true, shot: shotOfSource(d.id), label: d.label, prompt: d.prompt, parent: d.id, refs: d.refs, ...(d.audio_refs ? { audio_refs: d.audio_refs } : {}), model: d.model, seconds: d.seconds, ratio: d.ratio, res: resolution, fingerprint, ...(d.used ? { used: d.used } : {}), ...(d.posterUrl ? { posterUrl: d.posterUrl } : {}) };
      return start(project, base, () => finishDraft({ draftTaskId: d.draft.taskId, modelKey: d.draft.modelKey, resolution, outputFormat: 'mov' }, ctx), onShot(find(s, d.name).ref));
    },

    settle_renders: async ({ project }) => ({ running: (await settle(project)).running }),

    // Render state lives in the film and Ark decides when a task is over, so a wait can end, or the
    // connection drop, and the next pass picks the same renders up.
    wait: async ({ project, names: list = [] }) => {
      if (!list.length) fail('Name the renders to wait for.');
      const until = now() + WAIT_LIMIT_S * 1000;
      for (;;) {
        let film = null;
        let trouble = '';
        // One round is one settle pass: it reads the film, lands what ended, which can mean storing a
        // video, and answers with the film as it left it. A round never runs past the limit: the
        // caller's connection would be cut. What it was landing still lands.
        const round = settle(project, list).then((pass) => pass.film);
        round.catch(() => {});
        try {
          // eslint-disable-next-line no-await-in-loop
          let timer;
          const late = new Promise((r) => { timer = setTimeout(() => r(null), Math.max(0, until + ROUND_GRACE_MS - now())); });
          film = await Promise.race([round, late]).finally(() => clearTimeout(timer));
          if (!film) return { still_running: list.length, wait_again: true };
        } catch (e) {
          if (!isNetworkError(e.message)) throw e;
          trouble = e.message;
        }
        const left = film ? list.filter((n) => find(film, n).v.status === 'running').length : list.length;
        if (!left || now() >= until) {
          if (!film) return { still_running: left, wait_again: true, connection_trouble: trouble };
          return { results: list.map((n) => brief(film, find(film, n))), ...(left ? { still_running: left, wait_again: true } : {}) };
        }
        // eslint-disable-next-line no-await-in-loop
        await sleep(POLL_MS);
      }
    },

    // One planner call sees the render with the references it was made from and its prompt; the
    // agent gets words back, so no picture rides in its context.
    look: async ({ project, name, at, question }) => {
      const { studio: s } = await load(project);
      const x = find(s, name);
      const { v } = x;
      if (v.status === 'running') fail(`${v.name} is still rendering.`);
      if (v.status === 'failed') return brief(s, x);
      const url = mediaOf(v);
      const facts = await probe(url);
      // A sound is only measured: nothing here can hear it.
      if (typeOf(v) === 'audio') return { ...brief(s, x), facts };
      const refs = (v.refs || []).map((n) => media(s).find((y) => y.v.name === n)).filter((y) => y && typeOf(y.v) === 'image' && mediaOf(y.v));
      let shown = [url];
      let frameTimes = null;
      if (typeOf(v) !== 'image') {
        const seconds = facts.seconds || v.seconds || 0;
        const timestamps = (at?.length ? at : LOOK_POINTS.map((f) => f * seconds)).map((t) => Math.max(0, Math.min(seconds, Number(t))).toFixed(2));
        const { frames } = await api.post('/api/film/frames', { url, timestamps: timestamps.map(Number), maxWidth: 1280 });
        shown = frames.map((f) => f.url);
        frameTimes = frames.map((f) => f.t);
      }
      const roster = [
        ...(frameTimes ? frameTimes.map((t, i) => `image ${i + 1}: ${v.name} at ${t} s`) : [`image 1: ${v.name}`]),
        ...refs.map((y, i) => `image ${shown.length + i + 1}: ${y.v.name}, ${describeAsset(s, y).title}`),
      ];
      const { content } = await ctx.client.reason({
        systemPrompt: await promptStep('look', 'check'),
        prompt: await promptStep('look', 'check-user', {
          result: v.name,
          roster: roster.join('\n'),
          prompt: namedPrompt(s, v) || await promptStep('look', 'no-prompt'),
          question: String(question || '').trim() ? await promptStep('look', 'question', { question }) : await promptStep('look', 'no-question'),
        }),
        images: [...shown, ...refs.map((y) => mediaOf(y.v))],
        modelId: getModel('reasoner'),
        reasoningEffort: getRuntime().reasoningEffort,
      });
      const seen = String(content || '').trim() || fail(`The check of ${v.name} came back empty.`);
      // An edit follows its source: a length that moved is a fact the model should not have to notice.
      const source = v.parent ? media(s).find((y) => y.v.id === v.parent)?.v : null;
      const moved = v.edit && source?.seconds && Math.abs(source.seconds - facts.seconds) >= 0.1;
      return { ...brief(s, x), facts, ...(typeOf(v) === 'image' ? {} : { video_url: url, frames_at: frameTimes }), checked_with: refs.map((y) => y.v.name), seen, ...(moved ? { length_differs_from_source: `${v.name} is ${facts.seconds} s, ${source.name} is ${source.seconds} s.` } : {}) };
    },

    label: ({ project, names: list = [], label, shot, add_tags = [], remove_tags = [] }) => {
      if (!list.length) fail('Name the results.');
      // An empty shot takes them out of theirs.
      const moved = shot === undefined ? {} : { shot: String(shot).trim() ? codeNamed(shot) : '', shotAt: now() };
      return change(project, (s) => {
        const next = list.reduce((acc, n) => {
          const x = find(acc, n);
          return patchVersion(acc, x.ref, x.v.id, { ...(label !== undefined ? { label } : {}), ...moved, tags: [...new Set([...(x.v.tags || []), ...add_tags])].filter((t) => !remove_tags.includes(t)), labelAt: now() });
        }, s);
        return [next, (n) => ({ results: list.map((name) => brief(n, find(n, name))) })];
      });
    },

    cancel: async ({ project, names: wanted = [] }) => {
      if (!wanted.length) fail('Name what to stop.');
      const { studio: s } = await load(project);
      const list = wanted.map((n) => find(s, n));
      const busy = list.filter((x) => x.v.status !== 'running');
      if (busy.length) fail(`${busy.map((x) => `${x.v.name} is ${x.v.status}`).join(', ')}: only running renders stop.`);
      const notes = {};
      for (const x of list) {
        if (!x.v.taskId) { notes[x.v.name] = 'stopped'; continue; } // eslint-disable-line no-continue
        // eslint-disable-next-line no-await-in-loop
        const r = await api.post('/api/film/cancel', { taskId: x.v.taskId });
        notes[x.v.name] = r.cancelled ? 'stopped at Ark' : `Ark was already making it (${r.error}): it finishes there and is not recorded`;
      }
      await change(project, (film) => [list.reduce((acc, x) => land(acc, find(acc, x.v.name).ref, x.v.id, CANCELLED), film), null]);
      return { cancelled: notes };
    },

    set_shot_text: ({ project, shot: asked, text }) => change(project, (s) => {
      const words = String(text || '').trim() || fail('Say the shot\'s text.');
      const hit = plannedShot(s, asked);
      if (!hit.exact) fail(`No shot ${asked} in the shot list.`);
      const { sc, sh } = hit.record;
      return [{ ...s, scenes: s.scenes.map((x) => (x.id !== sc.id ? x : { ...x, shots: x.shots.map((y) => (y.id === sh.id ? { ...y, quote: words, edited: true } : y)) })) }, { shot: sh.code, text: words }];
    }),

    // A Library file the film has not taken in has no version to mark, so the film keeps its own note
    // of it, with when, for merging.
    archive: ({ project, ids = [], urls = [], archived }) => change(project, (s) => {
      const next = ids.reduce((acc, id) => {
        const x = allVersions(acc).find((y) => y.v.id === id);
        return x ? patchVersion(acc, x.ref, id, { archived: !!archived }) : acc;
      }, s);
      const noted = { ...(next.archivedMedia || {}), ...Object.fromEntries(urls.map((u) => [u, { archived: !!archived, at: now() }])) };
      return [urls.length ? { ...next, archivedMedia: noted } : next, { archived: ids.length + urls.length }];
    }),

    forget_media: ({ project, url, ids = [] }) => change(project, (s) => {
      if (ids.length) {
        const hit = allVersions(s).filter((x) => ids.includes(x.v.id));
        const live = hit.filter((x) => !x.v.archived);
        if (live.length) fail(`${live.map((x) => x.v.name).join(', ')} ${live.length === 1 ? 'is' : 'are'} not archived. Archive first.`);
        const next = hit.reduce((acc, x) => updateContainer(acc, x.ref, (c) => ({ ...c, versions: c.versions.filter((v) => v.id !== x.v.id), ...(c.picked === x.v.id ? { picked: null } : {}) })), s);
        const used = new Set(allVersions(next).flatMap((x) => [x.v.url, x.v.cacheUrl]).filter(Boolean));
        const files = [...new Set(hit.flatMap((x) => [x.v.url, x.v.cacheUrl]).filter(Boolean))].filter((u) => !used.has(u));
        return [{ ...next, removed: { ...(next.removed || {}), ...Object.fromEntries(hit.map((x) => [x.v.id, now()])) } }, { removed: hit.length, files }];
      }
      if (!url) fail('Name the file, or the archived results.');
      const uses = media(s).filter((x) => mediaOf(x.v) === url || x.v.url === url);
      const gone = uses.filter((x) => x.ref.at === 'unplaced').map((x) => x.v.id);
      const next = updateContainer(s, UNPLACED, (c) => ({ ...c, versions: c.versions.filter((v) => !gone.includes(v.id)) }));
      return [{ ...next, removed: { ...(next.removed || {}), ...Object.fromEntries(gone.map((id) => [id, now()])) } }, { removed: gone.length, still_placed: uses.filter((x) => x.ref.at !== 'unplaced').map((x) => x.v.name) }];
    }),

    results: async ({ project }) => {
      const found = await peek(project);
      if (!found) return { name: '', results: [], shots: [], archived: [], archived_media: [], studio: emptyStudio() };
      const { project: p, studio: s } = found;
      const row = (x) => ({ ...brief(s, x), ...describeAsset(s, x), ...(x.v.step ? { step: x.v.step } : {}), shot: x.v.shot || '', at: x.v.at, id: x.v.id, url: mediaOf(x.v) || '', format: x.v.format || (/\.mov(\?|$)/i.test(mediaOf(x.v) || '') ? 'mov' : ''), prompt: x.v.prompt || '', tags: x.v.tags || [], poster: x.v.posterUrl || '', ...(x.v.playUrl ? { playUrl: x.v.playUrl } : {}), ...(x.v.text ? { text: x.v.text } : {}), ...(isBlockout(x.v) ? { form: x.v.form, frames: x.v.frames || [], made: allVersions(s).some((y) => y.v.parent === x.v.id) } : {}), ...(x.v.blockout ? { blockout: true } : {}) });
      return {
        name: p.title || p.name,
        results: media(s).filter((x) => !x.v.archived).map(row),
        // the film's shots in order: the planned ones and the ones anything carries
        shots: shotsOf(s).map(({ code, title, planned, sheet, record }) => ({ code, title, planned, sheet, seconds: Number(record?.sh.seconds) || 0, text: record ? String(record.sh.quote || '') : '' })),
        // out of sight until brought back or deleted
        archived: media(s).filter((x) => x.v.archived).map(row),
        archived_media: Object.entries(s.archivedMedia || {}).filter(([, n]) => n.archived).map(([u]) => u),
        plan: planOf(project, s),
        studio: s,
      };
    },

    read_transcript: async ({ project }) => {
      const found = await peek(project);
      return { transcript: found?.project.session || [] };
    },

    save_transcript: ({ project, transcript = [] }) => oneAtATime(project, async () => {
      for (let i = 0; i < SAVE_ATTEMPTS; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        const { project: p, revision } = await latest(project);
        // eslint-disable-next-line no-await-in-loop
        const saved = await api.post('/api/film/cloud', { project: { ...p, session: transcript }, writer: 'tools', baseRevision: revision }, { allow: [409] });
        if (!saved.conflict && saved.error) fail(saved.error);
        if (!saved.conflict) { countSave(project); return { saved: transcript.length }; }
      }
      return fail(`Film ${project} kept changing while saving it.`);
    }),
  };

  // `scope` is a plan's: { step, again }, the step this call works for, and whether the director asked
  // for it again.
  const callTool = async (name, args = {}, scope = {}) => {
    const fn = TOOLS[name];
    if (!fn) fail(`No tool ${name}. Tools: ${Object.keys(TOOLS).join(', ')}.`);
    // A call works inside its film's picks in Project settings: the planner and its effort, and
    // the image and video model wherever the call names none.
    const readAt = savesOf(args.project);
    const found = args.project ? await read(args.project) : null;
    const p = found?.project;
    return callScope.run({ film: args.project ? { id: args.project, found, saves: readAt } : null, ...scope }, () => withFilm({ planner: p?.planner, effort: p?.reasoningEffort, image: p?.imageModel, video: p?.videoModel }, () => fn(args)));
  };
  return { call: (name, args) => callTool(name, args) };
};
