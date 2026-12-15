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
import { lookPassBrief, previzRenderModel, sceneGaps, scenePrompt } from './core/previz';
import { PASSES, layoutPass } from './core/layout';
import { MAX_SECONDS as LAYOUT_MAX_SECONDS, MIN_SECONDS as LAYOUT_MIN_SECONDS, PLATED, camerasOf, normalizeScene } from './scene/format';
import { blockToken, shotFacts } from './scene/geometry';
import { characterVariations, finishDraft, locationVariations } from './core/operations';
import { DRAFT_MODE, IMAGE_MODEL_OPTIONS, MIN_SHOT_SECONDS, VIDEO_MODEL_OPTIONS, clampShotSeconds, clampSizeForModel, defaultImageModelKey, defaultVideoModelKey, draftFinalsOf, getModel, getRuntime, videoTraits } from './suiteConfig';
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
  tool('storyboard', "Draw each shot's storyboard, so the director sees how the shot might look before anything is filmed. From a shot's newest FilmJam layout: every camera's frames as the layout renders them on one sheet, then each frame drawn again as a marker sketch (or the look named) with the plates of who and what is in it, on a second sheet. A shot with no layout yet is drawn from its shot list: one marker sketch per beat. With shot, draws that one shot. Returns when it is done.", { ...PROJECT, shot: str('The one shot to draw, e.g. "020". Leave out for every shot.'), style: str('The look, if they named one. Left out, boards are marker sketches.'), note: str("The director's note on the drawing."), image_model: IMAGE_MODEL }, ['project']),
  tool('previz_video', "Make a previz video from a FilmJam layout: where everyone stands, how they move and how each camera frames them, as a grey blockout draft with no sound. Returns at once; use wait.", { ...PROJECT, plan: str('The plan holding the layout, e.g. P2.'), shot: str('The shot it is for, e.g. "020". Left out, it stays in its layout\'s shot.'), blockout: { type: 'boolean', description: 'Send the blockout video of the layout with the prompt. On unless told otherwise.' }, prompt: str('A prompt already written for this layout by a dry run, to render unchanged.'), dry_run: { type: 'boolean', description: 'Only write the prompt: nothing is rendered or saved.' }, label: str('What it is.'), director_asked_retry: { type: 'boolean', description: 'Only when the director asked to render inputs that already failed.' } }, ['project', 'plan']),
  tool('look_pass', "Turn a finished previz take into the real shot with the plates its FilmJam layout gives people and objects: an edit of the take that keeps every path, camera and cut, each coloured shape becoming its plate. Shapes with no plate are named. Always 1080p MOV. Returns at once; use wait.", { ...PROJECT, source: str('The previz take, e.g. T4.'), plates: { type: 'object', description: "Looks as an object: each key a shape's name in the layout, each value the picture it becomes, by name (e.g. C2), over the ones the layout holds; an empty value drops that look. Only the ones the director listed." }, prompt: str('A prompt already written for this take by a dry run, to render unchanged.'), dry_run: { type: 'boolean', description: 'Only write the prompt: nothing is rendered.' }, label: str('What it is.') }, ['project', 'source']),
  tool('layout_scene', "One pass over a shot's FilmJam layout, from the shot's own words and its newest layout, the director's hand changes included: place adds the pieces, the movers and the things where the shot starts; moves cuts the text into beats and blocks every move, replacing the moves and removing the cameras; cameras covers the beats, replacing the cameras, each placed by code against the blocking. Each pass is kept as a new plan from the one before and FilmJam opens on it. Returns only what the pass added. Renders nothing.", { ...PROJECT, shot: str('The shot, e.g. "020".'), pass: { type: 'string', enum: PASSES, description: 'The one layer to add or redo.' }, note: str("The director's note, if any.") }, ['project', 'shot', 'pass']),
  tool('save_scene', 'Keep a layout from FilmJam in the film as a new plan. Renders nothing.', { ...PROJECT, scene: { type: 'object', description: 'The layout.' }, from: str('The plan it was changed from, if any.'), shot: str('The shot it is for, e.g. "020". Left out, it stays in the shot of the plan it was changed from; a new layout opens the next shot.') }, ['project', 'scene']),
  tool('grab_frame', 'Take one frame of a video as a picture in the film, from the master, to use as a reference. Renders nothing.', { ...PROJECT, name: str('The video, e.g. T3.'), at: { type: 'number', description: 'Seconds into it.' }, last: { type: 'boolean', description: 'Its last frame instead.' } }, ['project', 'name']),
  tool('edit_image', "Edit a picture from the director's words, optionally with their drawn marks. The new version sits beside the picture it edits. Returns when it is done.", { ...PROJECT, source: str('The picture to edit, e.g. R1.'), marked: str('The copy with their red marks on it, if they drew any.'), instruction: str("The director's words, unchanged."), label: str('What it is.') , image_model: IMAGE_MODEL }, ['project', 'source', 'instruction']),
  tool('generate_video', 'Start a new take from a prompt and references. In the prompt, cite each reference by its name, e.g. @R1, @T3 or @A1, or by @ and the Cast & World name it is the plate of: every name cited must be in refs, video_refs or audio_refs, and code numbers them for the model. Returns at once; use wait.', { ...PROJECT, prompt: str('The prompt.'), refs: names('Reference pictures, in citation order.'), video_refs: names('Reference videos, in citation order.'), audio_refs: names('Reference sounds, in citation order: a voice, music, ambience or an effect the take uses.'), seconds: { type: 'number', description: 'Length in seconds.' }, ratio: str('e.g. 16:9, 9:16, adaptive.'), model: VIDEO_MODEL, quality: { type: 'string', enum: ['draft', 'final'], description: 'draft is 480p and can be finished later, on a model that drafts. final is the finished take now.' }, resolution: str('For a final: one the model renders finals at. Left out, 1080p on a model with MOV finals, else the model\'s own.'), audio: { type: 'boolean', description: 'Generate sound. Defaults to on.' }, label: str('What it is.'), shot: str('The shot it is for, e.g. "020". Left out, a rework stays in its parent\'s shot and a new take opens the next shot.'), parent: str('The result this one reworks, if any.'), director_asked_retry: { type: 'boolean', description: 'Only when the director asked to render inputs that already failed.' } }, ['project', 'prompt', 'seconds', 'quality']),
  tool('edit_video', 'Start an edit of a video: only what the prompt names changes. It must read as an instruction and cite the source by its name, e.g. @T3; cite pictures by name too, each in refs. Length and shape follow the source. Always 1080p MOV: there is no draft edit. Returns at once; use wait.', { ...PROJECT, source: str('The video to edit, e.g. T3.'), prompt: str('The instruction.'), refs: names('Pictures the edit uses, in citation order.'), model: EDIT_MODEL, label: str('What it is.'), director_asked_retry: { type: 'boolean', description: 'Only when the director asked to render inputs that already failed.' } }, ['project', 'source', 'prompt']),
  tool('finish', 'Start the full-resolution final of a draft: the same picture, MOV. Returns at once; use wait.', { ...PROJECT, name: str('The draft.'), resolution: str('1080p or 4K.') }, ['project', 'name']),
  tool('wait', `Wait for renders to end, up to ${WAIT_LIMIT_S} seconds at a time. Name only renders a tool has returned. Call again for what is still running.`, { ...PROJECT, names: names('The renders.') }, ['project', 'names']),
  tool('look', "Check a finished result: one call sees it (a video as frames across its length) with the reference pictures it was made from and its prompt, and answers in words: what it shows, whether each reference holds, what the prompt asked that it lacks, and plain faults. It sees no motion and hears no sound. A video also comes back with its technical facts, its volume and its own URL. There is no need to look at references before a render: write_prompt sees them.", { ...PROJECT, name: str('Its name.'), at: { type: 'array', items: { type: 'number' }, description: 'Seconds to see frames at, instead of across its length.' }, question: str('What to check in particular, if anything.') }, ['project', 'name']),
  tool('label', 'Organise results: set a label, add or remove tags, or move them to a shot. Renders nothing.', { ...PROJECT, names: names('The results.'), label: str('Its label.'), shot: str('The shot they are for, e.g. "020". Empty takes them out of their shot.'), add_tags: names('Tags to add.'), remove_tags: names('Tags to remove.') }, ['project', 'names']),
  tool('cancel', 'Stop renders still running: those this server makes stop now; a video Ark has not begun stops at Ark, one it has begun finishes there and is not recorded. Only when the director asked.', { ...PROJECT, names: names('The running results, e.g. T4.') }, ['project', 'names']),
  tool('set_shot_text', "Set a shot's text in the director's words: what the layout passes read. The script stays as it is, and breaking it down again keeps these words. Renders nothing.", { ...PROJECT, shot: str('The shot, e.g. "020".'), text: str('Its text.') }, ['project', 'shot', 'text']),
  tool('archive', 'Take results or Library files out of sight, or bring them back. Renders nothing.', { ...PROJECT, ids: names('Version ids.'), urls: names('Library files that are not results of the film.'), archived: { type: 'boolean' } }, ['project', 'archived']),
  tool('forget_media', 'A file was deleted: take it out of the unplaced pool, and say what else still uses it. With ids, take archived results out of the film for good and say which files nothing uses any more.', { ...PROJECT, url: str('The file.'), ids: names('Archived version ids.') }, ['project']),
  tool('merge_film', 'Bring a Studio tab\'s copy of the film into the saved film, creating it if it is new.', { ...PROJECT, name: str('Its name, if it is new.'), studio: { type: 'object', description: 'The film as the tab holds it.' } }, ['project', 'studio']),
  tool('write_prompt', "Write the prompt for a render under its model's prompt spec: a new video, an edit of a video, or a picture. Give a brief: the director's words unchanged where they describe what happens, and what you add, citing references by name. Pass the prompt it returns unchanged to generate_video, edit_video or generate_image; to change it, write it again. Renders nothing.", { ...PROJECT, for: { type: 'string', enum: ['video', 'video_edit', 'image'] }, brief: str("What the render shows: the director's words unchanged, and what you add."), refs: names('Reference pictures, in citation order.'), video_refs: names('Reference videos, for a new video.'), audio_refs: names('Reference sounds, for a new video.'), source: str('The video an edit changes.'), model: str('The model it renders on, only when the director named one.') }, ['project', 'for', 'brief']),
  tool('enhance_prompt', "Rewrite a video prompt under the model's prompt skill, for the director to read before anything renders. Citations, dialogue and events stay. Renders nothing.", { ...PROJECT, prompt: str('The prompt.'), refs: names('Reference pictures.'), video_refs: names('Reference videos.'), audio_refs: names('Reference sounds.'), model: VIDEO_MODEL }, ['project', 'prompt']),
  tool('assemble', "Join each shot's picked take (newest where none is picked), in shot order, into one cut. Answers with the order it used. Renders nothing.", { ...PROJECT, without_missing: { type: 'boolean', description: 'Only when the director agreed to leave out shots with no take yet.' } }, ['project']),
  tool('settle_renders', 'Record every render of this film that has ended.', PROJECT, ['project']),
  tool('results', 'The film for the preview.', PROJECT, ['project']),
  tool('read_transcript', 'The session as saved.', PROJECT, ['project']),
  tool('save_transcript', 'Save the session.', { ...PROJECT, transcript: { type: 'array', items: { type: 'object' } } }, ['project', 'transcript']),
];

const typeOf = (v) => (v.kind === 'take' || v.kind === 'cut' ? 'video' : v.kind === 'plate' ? 'image' : v.kind === 'plan' ? 'plan' : v.kind === 'audio' ? 'audio' : null);
// What a result is, in the words a refusal uses.
const A = { image: 'a picture', video: 'a video', plan: 'a plan', audio: 'a sound' };
const KIND_OF = { image: 'plate', video: 'take', audio: 'audio' };
const mediaOf = (v) => v.cacheUrl || v.url;
const media = (s) => containersOf(s).flatMap(({ ref, c, label, scope }) => (c?.versions || []).map((v) => ({ ref, v, c, label, scope }))).sort((a, b) => (b.v.at || 0) - (a.v.at || 0)).filter((x) => typeOf(x.v));
const byName = (s, id) => media(s).find((x) => x.v.id === id)?.v.name || null;
const originOf = (v) => (v.footage || v.by === 'you' ? 'you' : v.final ? 'final' : v.edit ? 'edit' : 'generated');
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

export const createFilmTools = ({ api, client, probe, skills, origin = '', withFilm = (picks, fn) => fn(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() }) => {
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
            film = stampCodes(nameVersions(next));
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
    list.push({ fn, resolve, reject, asCaller: AsyncResource.bind((run) => run()) });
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
  const writeVideo = async (s, brief, list, clips, roster, model, heard = []) => {
    const numbered = citeNumbers(brief, resolver(s), { images: list, videos: clips, audios: heard });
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
    if (askedAgain) return;
    const before = media(s).find((x) => x.v.status === 'failed' && x.v.fingerprint === fingerprint);
    if (before) fail(`${before.v.name} failed on exactly these inputs: ${before.v.error}. Tell the director; only they can ask for it again.`);
  };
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
  // A video or layout made from something stays in its shot (in none, when that was cleared); made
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

  // THE BOARDS: each shot drawn from its newest FilmJam layout, or the one shot named. The layout's
  // frames go on a sheet as they are (the schematic board); then each frame is drawn again in the
  // board's look with the plates the layout gives its people and things and the shot's place, and
  // those go on the storyboard. A shot with no layout yet is drawn from its shot list's beats. Each shot is drawn on its own: one that fails says why, and the
  // others are drawn all the same. Two shots at a time, two frames of each.
  const BOARDS_AT_ONCE = 2;
  const FRAMES_AT_ONCE = 2;
  const plateOf = (e) => e.versions?.find((v) => v.id === e.picked && !['running', 'failed', 'rejected'].includes(v.status)) || null;
  const placeOf = (s, sh) => {
    const own = (sh.elementIds || []).map((id) => s.elements.find((e) => e.id === id)).filter(Boolean);
    return own.map((e) => (e.viewOf ? s.elements.find((x) => x.id === e.viewOf) : e)).find((e) => e?.kind === 'location')
      || s.elements.find((e) => e.kind === 'location' && !e.viewOf && e.name === sh.sheet?.place) || null;
  };
  // a shot's newest layout: of plans made in the same moment, the one made last
  const layoutOf = (s, code) => {
    const all = media(s).filter((x) => x.v.kind === 'plan' && x.v.scene && x.v.shot === code && !['running', 'failed', 'rejected'].includes(x.v.status));
    return all.filter((x) => (x.v.at || 0) === (all[0]?.v.at || 0)).pop()?.v || null;
  };
  const shotBoards = async ({ project, s, listed, shot, style, note, imageModel }) => {
    const targets = shot !== undefined ? listed.filter((x) => x.code === codeNamed(shot)) : listed;
    if (!targets.length) fail(`Shot ${codeNamed(shot)} is not in the shot list. Its shots: ${listed.map((x) => x.code).join(', ') || 'none'}.`);
    const sheetFor = (labels) => (urls, grey = false) => api.post('/api/film/scene-frames', { sheet: urls.map((url, i) => ({ url, label: labels[i] })), ...(grey ? { grey } : {}) });
    // A shot with no layout yet, or none with a camera, is drawn from its shot list: one frame per beat.
    const fromText = async (t) => {
      const sheet = t.record.sh?.sheet;
      const beats = sheet?.beats || [];
      if (!beats.length) fail(`Shot ${t.code} has no layout and no beats in the shot list to draw from.`);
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
      // a layout with no camera yet has no frames to draw from
      const layout = layoutOf(s, t.code);
      if (!layout || !camerasOf(normalizeScene(layout.scene)).length) { rows[n] = await fromText(t); return; }
      const scene = normalizeScene(layout.scene);
      const cams = camerasOf(scene);
      const { frames } = await api.post('/api/film/scene-frames', { scene });
      const names = boardLabels(frames.map((f, i) => i > 0 && f.camera === frames[i - 1].camera));
      const labels = frames.map((f, i) => {
        const move = cams.find((c) => c.id === f.camera)?.move;
        return [names[i], move && move !== 'static' ? move.toUpperCase() : ''].filter(Boolean).join(' ');
      });
      // the text of a frame's beat: its camera's first beat at the start, its last at the end
      const beatOf = (f) => {
        const ns = cams.find((c) => c.id === f.camera)?.beats || [];
        const n = f.phase === 'end' ? ns[ns.length - 1] : ns[0];
        return (scene.beats || []).find((b) => b.n === n)?.text || '';
      };
      const sheet = sheetFor(labels);
      const base = { kind: 'plate', parent: layout.id, tags: ['storyboard'], shot: t.code };
      const schematic = await drawn(project, { ...base, label: `Schematic board · shot ${t.code}`, prompt: '', refs: [] }, async () => ({ url: (await sheet(frames.map((f) => f.url))).url }), () => ({ panels: frames.length }));
      // The plates: each shape's from the layout, then the shot's place; one picture once.
      const shapes = scene.elements.filter((e) => PLATED.includes(e.type));
      const plated = shapes.filter((e) => e.plate).map((e) => ({ e, v: pictures(s, [String(e.plate).replace(/^@/, '')])[0] }));
      const place = placeOf(s, t.record.sh);
      const placePlate = place && plateOf(place);
      const plates = [...new Map([...plated.map((x) => x.v), ...(placePlate ? [placePlate] : [])].map((v) => [v.id, v])).values()];
      const refOf = (v) => (v ? plates.findIndex((p) => p.id === v.id) + 1 : 0);
      const drawnShapes = shapes.map((e) => ({ color: e.color, shape: blockToken(e), name: e.name, ref: refOf(plated.find((x) => x.e === e)?.v) }));
      const board = await drawn(project, { ...base, label: `Storyboard · shot ${t.code}`, prompt: '', refs: plates.map((v) => v.name), model: imageModel }, async () => {
        const looks = [];
        await runWithConcurrency(frames.map((f, i) => async () => {
          const out = await boardFrame({ frame: f.url, shapes: drawnShapes, place: { title: place?.name || scene.title, ref: refOf(placePlate) }, action: beatOf(f), references: plates.map(mediaOf), style, note, imageModel }, ctx);
          looks[i] = out.cacheUrl || out.url;
        }), FRAMES_AT_ONCE);
        // the board's own look has no colour: code keeps it so
        return { url: (await sheet(looks, !String(style || '').trim())).url };
      }, () => ({ panels: frames.length, ...(shapes.some((e) => !e.plate) ? { no_plate: shapes.filter((e) => !e.plate).map((e) => e.name) } : {}) }));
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

  // One pass over a shot's layout, from the shot's words and its newest layout; kept as a new plan.
  const layoutOnePass = async ({ project, asked, pass, note = '' }) => {
    const { studio: s } = await load(project);
    const hit = plannedShot(s, asked);
    const sh = hit.exact ? hit.record.sh : null;
    if (!sh) fail(`No shot ${asked}: say its number, e.g. "020".`);
    const sc = hit.record.sc;
    const text = String(sh.quote || '').trim() || fail(`Shot ${sh.code} has no text of its own.`);
    // a plate is held by the word @ uses for it, as the FilmJam picker holds it
    const atWord = (e) => { const x = plateOf(e) && media(s).find((m) => m.v.id === plateOf(e).id); return x ? describeAsset(s, x).mention : null; };
    const cast = s.elements.filter((e) => !e.viewOf && (e.kind === 'character' || e.kind === 'prop')).map((e) => ({ name: e.name, kind: e.kind, description: e.desc || '', ...(atWord(e) ? { plate: atWord(e) } : {}) }));
    const before = layoutOf(s, sh.code);
    const title = String(sc.title || '').trim();
    if (!(Number(sh.seconds) > 0)) fail(`Shot ${sh.code} has no length in seconds.`);
    const seconds = Math.min(LAYOUT_MAX_SECONDS, Math.max(LAYOUT_MIN_SECONDS, Math.round(Number(sh.seconds))));
    const out = await layoutPass({ pass, text, scene: before?.scene || null, cast, place: sc.place || '', seconds, title, note }, ctx);
    const scene = normalizeScene(out.scene);
    const cams = camerasOf(scene);
    const had = new Set((before?.scene?.elements || []).map((e) => e.id));
    const pic = await api.post('/api/film/scene-frames', { scene, plan: true });
    const made = await addNew(project, { kind: 'plan', status: 'review', label: title, scene, shot: sh.code, url: pic.url, width: pic.width, height: pic.height, tags: ['previz', 'layout'], ...(before ? { parent: before.id } : {}), text: [title, `${scene.elements.filter((e) => e.type === 'character').map((e) => `${e.name} (${e.color})`).join(', ') || 'nobody'}; ${(scene.beats || []).length} beats; ${cams.length} camera${cams.length === 1 ? '' : 's'}`].filter(Boolean).join(': ') });
    return {
      name: made.name,
      shot: sh.code,
      pass,
      ...(before ? { from: before.name } : {}),
      ...(pass === 'place' ? { placed: [...new Set(scene.elements.filter((e) => e.type !== 'camera' && !had.has(e.id)).map((e) => e.name))] } : {}),
      ...(pass === 'moves' ? { beats: (scene.beats || []).length, moved: scene.elements.filter((e) => e.type === 'character' && e.moves.length).map((e) => e.name) } : {}),
      ...(pass === 'cameras' ? { cameras: cams.map((c) => ({ n: c.order, name: c.name, beats: c.beats })) } : {}),
      ...(Number(sh.seconds) !== seconds ? { seconds_changed: `The shot says ${sh.seconds} s; a layout runs ${LAYOUT_MIN_SECONDS} to ${LAYOUT_MAX_SECONDS} s, so it is ${seconds} s.` } : {}),
      ...(out.dropped?.length ? { cameras_removed: out.dropped } : {}),
      ...(out.problems.length ? { problems: out.problems } : {}),
    };
  };

  const TOOLS = {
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
          return { shot: code, title, planned, ...(sh ? { seconds: sh.seconds, text: namedText(s, sh.motion), ...(goneRefs(s, sh.motion).length ? { gone_from_cast_and_world: goneRefsMessage(goneRefs(s, sh.motion)) } : {}) } : {}), sheet, ...(layoutOf(s, code) ? { layout: layoutOf(s, code).name } : {}), take: used?.v.name || null, ...(used ? { picked: used.picked } : {}) };
        }),
        results: media(s).filter((x) => !x.v.archived && (!tag || (x.v.tags || []).includes(tag))).map((x) => brief(s, x)),
      };
    },

    read_result: async ({ project, name }) => {
      const { studio: s } = await load(project);
      const x = find(s, name);
      return { ...brief(s, x), prompt: namedPrompt(s, x.v), refs: x.v.refs || [], video_refs: x.v.video_refs || [], ...(x.v.audio_refs?.length ? { audio_refs: x.v.audio_refs } : {}), model: x.v.model, ratio: x.v.ratio, ...(x.v.plan ? { plan: x.v.plan } : {}), ...(x.v.scene ? { scene: x.v.scene, text: x.v.text } : {}) };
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
      const fullNote = [s.style ? await stepWith('cast', 'cast-style', 'style', s.style) : '', note, exactly].filter(Boolean).join('\n');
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
      const style = !s.style || String(plan.style).toLowerCase().includes(s.style.toLowerCase()) ? plan.style : [s.style, plan.style].filter(Boolean).join('. ');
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

    // The storyboard: each shot drawn from its layout, or from its shot list before it has one.
    storyboard: async ({ project, shot, style = '', note = '', image_model }) => {
      const { studio: s } = await load(project);
      const listed = shotsOf(s).filter((x) => x.planned);
      if (!listed.length) fail('The film has no shot list: break the script down into shots first.');
      return shotBoards({ project, s, listed, shot, style, note, imageModel: imageModelFor(image_model) });
    },

    // A scene's layout → its computed facts → a prompt written from the facts, and the blockout video
    // drawn from the layout → a Seedance draft. The scene is kept as a plan, and the take hangs from it.
    previz_video: async ({ project, plan: planName, blockout: withBlockout = true, prompt: written = '', dry_run: dryRun = false, label = '', shot: asked, director_asked_retry = false }) => {
      if (!planName) fail('Give the plan that holds the layout, e.g. P2.');
      const named = asked === undefined ? null : codeNamed(asked);
      const { studio: s } = await load(project);
      const holder = find(s, planName).v;
      if (holder.kind !== 'plan' || !holder.scene) fail(`${holder.name} holds no layout.`);
      const scene = normalizeScene(holder.scene);
      if (!camerasOf(scene).length) fail(`${holder.name} has no camera yet: cover it first.`);
      const facts = shotFacts(scene);
      // One model writes the prompt's spec, clamps the length and renders: the film's, which must draft.
      const model = previzRenderModel();
      // A prompt already written for this layout (a dry run) is the one that renders; it is
      // checked like a new one, and refused, not rewritten, if it leaves anything out.
      let prompt = String(written || '').trim();
      if (prompt) {
        const gaps = sceneGaps(prompt, facts);
        if (gaps.length) fail(`The prompt leaves out ${gaps.join('; ')}. Write it again for this layout.`);
        if (withBlockout !== prompt.includes('@Video1')) fail(withBlockout ? 'That prompt was written without the blockout video. Write it again with it.' : 'That prompt cites the blockout video, which is not being sent. Write it again without it.');
      }
      const write = () => scenePrompt({ facts, blockout: withBlockout, modelKey: model }, ctx);
      if (dryRun) return { prompt: prompt || await write() };
      // What must hold before anything is drawn for a render: the take's length, and that these
      // inputs have not failed already.
      const checked = (text) => {
        const seconds = clampShotSeconds(model, scene.seconds);
        const fingerprint = fingerprintOf({ previz: holder.name, prompt: text, blockout: !!withBlockout, seconds });
        refuseFailed(s, fingerprint, director_asked_retry);
        return { seconds, fingerprint };
      };
      let passed = prompt ? checked(prompt) : null;
      // The blockout is drawn while the prompt is written, and goes to the Asset Library as soon as
      // it exists.
      const drawing = withBlockout ? api.post('/api/film/scene-frames', { scene, blockout: true }) : null;
      const preserving = drawing ? drawing.then((clip) => api.post('/api/film/preserve', { url: clip.url, name: `${holder.name} blockout` })) : null;
      const begun = [drawing, preserving].filter(Boolean);
      begun.forEach((p) => p.catch(() => {}));
      if (!passed) {
        try {
          prompt = await write();
          passed = checked(prompt);
        } catch (e) {
          await Promise.allSettled(begun);
          throw e;
        }
      }
      const { seconds, fingerprint } = passed;
      const video = drawing ? await drawing : null;
      const base = { kind: 'take', shot: named || shotOfSource(holder.id), label: label || scene.title || 'Previz', prompt, parent: holder.id, refs: [], video_refs: [], model, seconds, ratio: scene.ratio, res: DRAFT_RES, isDraft: true, tags: ['previz'], fingerprint, ...(video ? { blockout: video.url } : {}) };
      const out = await start(project, base, async () => {
        const clip = video ? await preserving : null;
        if (video && !clip.assetId) throw new Error(`The blockout video could not be added to the Asset Library${clip.assetError ? `: ${clip.assetError}` : ''}. Nothing was rendered.`);
        return startTake({
          motion: prompt, refUrls: [], refRoles: [], durationSec: seconds, resolution: DRAFT_RES, ratio: scene.ratio, generateAudio: false, modelKey: model, draft: true, videoRefUrls: clip ? [`asset://${clip.assetId}`] : [],
        }, [], ctx);
      }, UNPLACED);
      return { ...out, scene: holder.name, blockout: !!video, prompt };
    },

    // The look pass: the previz take's own layout says which plate each shape becomes. The brief is
    // written under the edit prompt skill like any edit, and every plate and its shape's colour must
    // come through; then it renders as an edit of the take.
    look_pass: async ({ project, source, plates: given = {}, prompt: written = '', dry_run: dryRun = false, label = '' }) => {
      const { studio: s } = await load(project);
      const [src] = videos(s, [source]);
      const holder = media(s).find((x) => x.v.id === src.parent)?.v;
      if (!holder || holder.kind !== 'plan' || !holder.scene) fail(`${src.name} is not a previz from a FilmJam layout.`);
      // plates are the look, not the layout: the board's current ones count for the take's elements
      const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
      const asked = Object.entries(given || {}).map(([word, plate]) => {
        const hit = holder.scene.elements.filter((e) => e.id === word || same(e.name, word));
        if (hit.length !== 1) fail(hit.length ? `${hit.length} shapes in ${holder.name} are called ${word}: give their ids.` : `Nothing in ${holder.name} is called ${word}.`);
        return [hit[0].id, String(plate || '').trim().replace(/^@/, '')];
      });
      const scene = normalizeScene({ ...holder.scene, elements: holder.scene.elements.map((e) => {
        const set = asked.find(([id]) => id === e.id);
        if (!set) return e;
        const { plate, ...rest } = e;
        return set[1] ? { ...rest, plate: set[1] } : rest;
      }) });
      const { brief, plates, plated } = await lookPassBrief({ scene, source: src.name });
      if (!plates.length) fail(`No one and nothing in ${holder.name} has a plate. Give people and objects their plates on the FilmJam board first.`);
      const model = editModelOf();
      const cap = videoTraits(model).refCap;
      if (plates.length > cap) fail(`${holder.name} gives ${plates.length} plates; an edit takes ${cap} at most.`);
      const refs = pictures(s, plates).map((v) => v.name);
      const named = (t) => String(t).replace(CITATION, (whole, word) => { try { return `@${find(s, word).v.name}`; } catch { return whole; } });
      const missing = (t) => {
        const text = named(t);
        return [...refs.filter((r) => !new RegExp(`@${r}\\b`).test(text)).map((r) => `@${r}`), ...[...new Set(plated.map((e) => e.color))].filter((c) => !new RegExp(`\\b${c}\\b`, 'i').test(text))];
      };
      let prompt = String(written || '').trim();
      if (prompt) {
        const gone = missing(prompt);
        if (gone.length) fail(`The prompt leaves out ${gone.join(', ')}. Write it again for ${src.name}.`);
      } else {
        prompt = (await TOOLS.write_prompt({ project, for: 'video_edit', brief, refs, source: src.name, model })).prompt;
        const gone = missing(prompt);
        if (gone.length) fail(`The written prompt left out ${gone.join(', ')}. Nothing was rendered.`);
      }
      if (dryRun) return { prompt, refs, plan: holder.name };
      const out = await TOOLS.edit_video({ project, source: src.name, prompt, refs, model, label: label || `${holder.label || scene.title || 'Previz'} look` });
      return { ...out, plan: holder.name, refs, prompt };
    },

    // One pass over a shot's FilmJam layout, kept as a new plan from the one before: place, then moves,
    // then cameras. Each reads the shot's words and the newest layout (hand-made changes included) and
    // adds its layer. Anyone and anything of the film's cast may stand in it, with their plates.
    layout_scene: async ({ project, shot, pass, note = '' }) => layoutOnePass({ project, asked: shot, pass, note }),

    // A layout drawn in FilmJam, kept as a plan of its own; a changed layout hangs from
    // the plan it was changed from, so takes made from the earlier one still show what they were.
    save_scene: async ({ project, scene: given, from, shot: asked }) => {
      const scene = normalizeScene(given);
      const named = asked === undefined ? null : codeNamed(asked);
      const { studio: s } = await load(project);
      const parent = from ? find(s, from).v : null;
      const cams = camerasOf(scene);
      const pic = await api.post('/api/film/scene-frames', { scene, plan: true });
      const made = await addNew(project, { kind: 'plan', status: 'review', label: scene.title || '', scene, url: pic.url, width: pic.width, height: pic.height, tags: ['previz'], ...(parent ? { parent: parent.id } : {}), shot: named || (parent ? shotOfSource(parent.id) : openShot), text: [scene.title, `${scene.elements.filter((e) => e.type === 'character').map((e) => `${e.name} (${e.color})`).join(', ') || 'nobody'}; ${cams.length} camera${cams.length > 1 ? 's' : ''}`].filter(Boolean).join(': ') });
      return { name: made.name, shot: made.shot || '' };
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
      await change(project, (film) => [list.reduce((acc, x) => land(acc, find(acc, x.v.name).ref, x.v.id, { status: 'failed', error: 'Cancelled.' }), film), null]);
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
      const row = (x) => ({ ...brief(s, x), ...describeAsset(s, x), shot: x.v.shot || '', at: x.v.at, id: x.v.id, url: mediaOf(x.v) || '', format: x.v.format || (/\.mov(\?|$)/i.test(mediaOf(x.v) || '') ? 'mov' : ''), prompt: x.v.prompt || '', tags: x.v.tags || [], poster: x.v.posterUrl || '', ...(x.v.playUrl ? { playUrl: x.v.playUrl } : {}), ...(x.v.text ? { text: x.v.text } : {}), ...(x.v.scene ? { scene: x.v.scene } : {}) });
      return {
        name: p.title || p.name,
        results: media(s).filter((x) => !x.v.archived).map(row),
        // the film's shots in order: the planned ones and the ones anything carries
        shots: shotsOf(s).map(({ code, title, planned, sheet, record }) => ({ code, title, planned, sheet, text: record ? String(record.sh.quote || '') : '' })),
        // out of sight until brought back or deleted
        archived: media(s).filter((x) => x.v.archived).map(row),
        archived_media: Object.entries(s.archivedMedia || {}).filter(([, n]) => n.archived).map(([u]) => u),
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

  return {
    call: async (name, args = {}) => {
      const fn = TOOLS[name];
      if (!fn) fail(`No tool ${name}. Tools: ${Object.keys(TOOLS).join(', ')}.`);
      // A call works inside its film's picks in Project settings: the planner and its effort, and
      // the image and video model wherever the call names none.
      const readAt = savesOf(args.project);
      const found = args.project ? await read(args.project) : null;
      const p = found?.project;
      return callScope.run({ film: args.project ? { id: args.project, found, saves: readAt } : null }, () => withFilm({ planner: p?.planner, effort: p?.reasoningEffort, image: p?.imageModel, video: p?.videoModel }, () => fn(args)));
    },
  };
};
