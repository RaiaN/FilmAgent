import { getModel, getRuntime } from '../suiteConfig';
import { promptStep } from '../skills';
import { parseJson } from './director';
import { MAX_SECONDS, MIN_SECONDS, MOVES, PALETTE, PRESETS, RATIOS, camerasOf, normalizeScene, sceneProblems } from '../scene/format';
// A prop's colour, from the far end of the palette: never grey (set pieces) or white.
const PROP_COLORS = PALETTE.filter((c) => c !== 'grey' && c !== 'white');
import { blockerOf, hfovOf, placeAt, pose, shotFacts } from '../scene/geometry';

// LAYOUT — a blocked scene staged on FilmJam, as a layout artist stages a storyboard. The 1st AD's
// scene sheet says where the cameras stand and what each beat shows; one planner call places the set,
// the people, the cameras and every move in metres. Code makes the shots and their cut order from the
// beats, deals the colours, gives people and props their plates, and checks the staging: everyone a
// shot's beats show must be in that camera's frame. One corrective ask, then what still fails is
// handed back with the layout, for the director to fix on the board.

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const key = (v) => clean(v).normalize('NFC').toLowerCase();
const slug = (v, used) => {
  const base = key(v).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'el';
  let id = base; let n = 2;
  while (used.has(id)) { id = `${base}-${n}`; n += 1; }
  used.add(id);
  return id;
};

// The shots a sheet's beats make: consecutive beats on one view are one shot; a new view is a cut.
export const shotsOfSheet = (sheet) => (sheet?.beats || []).reduce((out, b) => {
  const last = out[out.length - 1];
  if (last && key(last.view) === key(b.view)) { last.beats.push(b); return out; }
  return [...out, { n: out.length + 1, view: clean(b.view), beats: [b] }];
}, []);

// Who a shot shows: the people its beats list as seen (`who`), by the names the sheet was blocked with.
// Where eyes go is not who is seen: a close shot looks at someone out of frame.
const whoOf = (shot) => [...new Set(shot.beats.flatMap((b) => b.who).map(key))];
const namedIn = (shot, people) => { const who = whoOf(shot); return people.filter((p) => who.includes(key(p.name))); };

// The planner's placements → a FilmJam scene. Nothing is guessed: a name, view or move it does not
// know, or a number it leaves out, is a problem to correct.
const toScene = ({ raw, shots, people, props, title, seconds, unknownPerson }) => {
  const problems = [];
  const used = new Set(['cam']);
  const byName = (list, name) => list.find((x) => key(x.name) === key(name));
  const elements = [];
  (raw.set || []).forEach((s) => {
    const preset = PRESETS[key(s.kind)] ? key(s.kind) : null;
    if (!clean(s.name) || !num(s.x) || !num(s.y)) { problems.push(`the set piece ${clean(s.name) || '(no name)'} needs a name, x and y`); return; }
    if (!preset && !(num(s.w) && num(s.d) && num(s.h))) { problems.push(`the set piece ${s.name} needs w, d and h, or a preset kind`); return; }
    if (!num(s.facing)) { problems.push(`the set piece ${s.name} needs a facing`); return; }
    elements.push({ id: slug(s.name, used), type: 'set', name: clean(s.name), color: 'grey', x: s.x, y: s.y, facing: s.facing, ...(preset ? { preset } : {}), ...(num(s.w) && num(s.d) && num(s.h) ? { w: s.w, d: s.d, h: s.h } : {}) });
  });
  const ids = new Map();
  people.forEach((p, k) => {
    const at = byName(raw.people || [], p.name);
    if (!at || !num(at.x) || !num(at.y)) { problems.push(`${p.name} has no place on the plan`); return; }
    if (!num(at.facing)) { problems.push(`${p.name} needs a facing`); return; }
    const id = slug(p.name, used);
    ids.set(key(p.name), id);
    elements.push({ id, type: 'character', name: p.name, color: PALETTE[k % PALETTE.length], x: at.x, y: at.y, facing: at.facing, ...(p.plate ? { plate: p.plate } : {}), moves: [] });
  });
  (raw.people || []).filter((x) => !byName(people, x.name)).forEach((x) => problems.push(unknownPerson(clean(x.name))));
  props.forEach((p, k) => {
    const at = byName(raw.props || [], p.name);
    if (!at || !num(at.x) || !num(at.y) || !(num(at.w) && num(at.d) && num(at.h)) || !num(at.facing)) { problems.push(`the prop ${p.name} needs x, y, w, d, h and facing`); return; }
    elements.push({ id: slug(p.name, used), type: 'prop', name: p.name, color: PROP_COLORS[(PROP_COLORS.length - 1 - k % PROP_COLORS.length) % PROP_COLORS.length], x: at.x, y: at.y, w: at.w, d: at.d, h: at.h, facing: at.facing, ...(p.plate ? { plate: p.plate } : {}) });
  });
  const cams = new Map((raw.cameras || []).map((c) => [key(c.view), c]));
  const moves = new Map(people.map((p) => [key(p.name), []]));
  shots.forEach((shot) => {
    const c = cams.get(key(shot.view));
    const plan = (raw.shots || []).find((x) => x.n === shot.n);
    if (!c || !num(c.x) || !num(c.y) || !num(c.facing)) { problems.push(`shot ${shot.n} has no camera for the view ${shot.view}`); return; }
    if (!num(c.lens) || !num(c.height)) { problems.push(`the camera for the view ${shot.view} needs a lens and a height`); return; }
    if (!plan) { problems.push(`shot ${shot.n} is missing from "shots"`); return; }
    if (!MOVES.includes(plan.move)) { problems.push(`shot ${shot.n} needs a move: one of ${MOVES.join(', ')}`); return; }
    const { move } = plan;
    const cam = { id: `cam${shot.n}`, type: 'camera', name: shot.view, x: c.x, y: c.y, facing: c.facing, lens: c.lens, height: c.height, move, order: shot.n };
    if (move === 'push') { if (num(plan.push) && plan.push > 0) cam.push = plan.push; else problems.push(`shot ${shot.n} pushes in but says not how far (push)`); }
    if (move === 'pan') { if (num(plan.panTo)) cam.panTo = plan.panTo; else problems.push(`shot ${shot.n} pans but says not to where (panTo)`); }
    if (move === 'track') { if (num(plan.trackTo?.x) && num(plan.trackTo?.y)) cam.path = [{ x: plan.trackTo.x, y: plan.trackTo.y }]; else problems.push(`shot ${shot.n} tracks but says not to where (trackTo)`); }
    elements.push(cam);
    (plan.moves || []).forEach((m) => {
      if (!moves.has(key(m.name))) { problems.push(`a move in shot ${shot.n} is by ${clean(m.name)}, who is not one of the people`); return; }
      if (!num(m.x) || !num(m.y) || !clean(m.action)) { problems.push(`a move of ${m.name} in shot ${shot.n} needs x, y and an action`); return; }
      moves.get(key(m.name)).push({ x: m.x, y: m.y, action: clean(m.action), ...(shot.n > 1 ? { shot: `cam${shot.n}` } : {}) });
    });
  });
  elements.forEach((e) => { if (e.type === 'character') e.moves = (moves.get(key(e.name)) || []).map((m, i) => ({ step: i + 1, ...m })); });
  // each set piece its own colour, one no person or prop has, so a look pass can name it by colour;
  // grey once the palette runs out
  const taken = new Set(elements.filter((e) => e.type !== 'set').map((e) => e.color));
  const free = PALETTE.filter((c) => !taken.has(c));
  elements.filter((e) => e.type === 'set').forEach((e, i) => { e.color = free[i] || 'grey'; });
  const scene = { title, ratio: RATIOS[0], seconds, elements };
  problems.push(...sceneProblems(scene));
  return { scene, problems };
};

// Everyone a shot shows, in that shot's frame at its start or end, with no solid set piece between
// them and the camera. A miss says where they are against the camera, in numbers the planner can
// correct by, then `advice`: what to do about it. `hidden` and `walled` word a person behind a set
// piece and a camera inside one: (name, piece, cut, n, view) → the line. The planner reads each cut as
// a shot; the director, for whom a shot is the whole take, reads it as a camera.
export const framingProblems = (scene, shots, people, cut = 'shot', advice = '', hidden = null, walled = null) => {
  const norm = normalizeScene(scene);
  const facts = shotFacts(norm);
  const cams = camerasOf(norm);
  return shots.flatMap((shot, i) => {
    const f = facts[i];
    if (!f) return [];
    const seen = new Set([...f.start, ...f.end].map((x) => key(x.name)));
    const cam = cams[i];
    const inside = walled && blockerOf(norm, pose(cam, 'start'), pose(cam, 'start'));
    if (inside) return [`${walled(null, inside.name, cut, shot.n, shot.view)}${advice ? ` ${advice}` : ''}`];
    // a person in frame is hidden when a set piece stands between them and the camera at every
    // moment they are in frame
    const behind = hidden ? namedIn(shot, people).filter((p) => seen.has(key(p.name))).map((p) => {
      const el = norm.elements.find((e) => e.type === 'character' && key(e.name) === key(p.name));
      const walls = ['start', 'end'].filter((ph) => f[ph].some((x) => key(x.name) === key(p.name))).map((ph) => blockerOf(norm, pose(cam, ph), placeAt(norm, el, cam, ph)));
      return walls.length && walls.every(Boolean) ? `${hidden(p.name, walls[0].name, cut, shot.n, shot.view)}${advice ? ` ${advice}` : ''}` : null;
    }).filter(Boolean) : [];
    return [...behind, ...namedIn(shot, people).filter((p) => !seen.has(key(p.name))).map((p) => {
      const at = pose(cam, 'start');
      const el = norm.elements.find((e) => e.type === 'character' && key(e.name) === key(p.name));
      const where = el ? placeAt(norm, el, cam, 'start') : null;
      if (!where) return `${p.name} is out of frame in ${cut} ${shot.n} (${shot.view}), which shows them`;
      const bearing = ((Math.atan2(where.x - at.x, where.y - at.y) * 180) / Math.PI - at.facing + 540) % 360 - 180;
      const side = Math.abs(bearing) > 90 ? 'behind the camera' : `${Math.abs(Math.round(bearing))}° to the ${bearing > 0 ? 'right' : 'left'} of where it looks`;
      return `${p.name} is out of frame in ${cut} ${shot.n} (${shot.view}), which shows them: at its start they are ${Math.hypot(where.x - at.x, where.y - at.y).toFixed(1)} m from the camera, ${side}; its ${cam.lens} mm lens sees ${Math.round(hfovOf(cam.lens) / 2)}° either side.${advice ? ` ${advice}` : ''}`;
    })];
  });
};

export const layoutScene = async ({ sheet, title = '', people = [], props = [], note = '', config } = {}, ctx) => {
  const shots = shotsOfSheet(sheet);
  if (!shots.length) throw new Error("The shot's sheet has no beats, so there is nothing to lay out.");
  const views = sheet.views || [];
  const lost = shots.filter((s) => !views.some((v) => key(v.name) === key(s.view)));
  if (lost.length) throw new Error(`The sheet's beats use views it does not describe: ${lost.map((s) => s.view).join(', ')}.`);
  const who = shots.flatMap((sh) => sh.beats.map((b) => b.who));
  if (who.some((w) => !Array.isArray(w))) throw new Error("The shot's sheet does not list who each beat shows: make the shot list again.");
  const strangers = [...new Set(who.flat().map(clean))].filter((n) => !people.some((p) => key(p.name) === key(n)));
  if (strangers.length) throw new Error(`The sheet shows ${strangers.join(', ')}, not among the people of this shot (${people.map((p) => p.name).join(', ') || 'nobody'}).`);
  if (!(Number(sheet.seconds) > 0)) throw new Error("The shot's sheet has no length in seconds.");
  // a FilmJam layout is one take, within the layout format's own lengths; the sheet's own length,
  // said back when it had to change
  const seconds = Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.round(Number(sheet.seconds))));
  const step = (name, vars) => promptStep('filmjam-layout', name, vars);
  const [none, unstated, shotAdvice, cameraAdvice, notJson] = await Promise.all(['none', 'not-stated', 'reframe-shot', 'reframe-camera', 'not-json'].map((n) => step(n)));
  const stranger = await step('unknown-person', { name: '@@NAME@@' });
  const unknownPerson = (name) => stranger.split('@@NAME@@').join(name);
  // a line with slots, filled by code: (name, piece, cut, n, view) → the line
  const slotted = async (name) => {
    const text = (await step(name, { name: '@@NAME@@', piece: '@@PIECE@@', cut: '@@CUT@@', n: '@@N@@', view: '@@VIEW@@' })).trim();
    return (who, piece, cut, n, view) => text.split('@@NAME@@').join(who || '').split('@@PIECE@@').join(piece).split('@@CUT@@').join(cut).split('@@N@@').join(String(n)).split('@@VIEW@@').join(view);
  };
  const [hidden, walled] = await Promise.all([slotted('hidden-behind'), slotted('camera-inside')]);
  const list = (xs) => xs.map((p) => `- ${p.name}${p.description ? `: ${p.description}` : ''}`).join('\n') || none;
  const beatLine = async (b) => `  - ${b.seconds ? `${await step('beat-seconds', { seconds: String(b.seconds) })} ` : ''}${clean(b.action)}${b.who.length ? ` ${await step('beat-who', { who: b.who.map(clean).join(', ') })}` : ''}${b.looksAt ? ` ${await step('beat-eyes', { eyes: typeof b.looksAt === 'string' ? clean(b.looksAt) : clean(JSON.stringify(b.looksAt)) })}` : ''}`;
  const shotText = async (s) => `${await step('shot-head', { n: s.n, view: s.view })}\n${(await Promise.all(s.beats.map(beatLine))).join('\n')}`;
  // the reading's staging: each turn, what happens and where everyone is and moves
  const turns = sheet.story?.turns || [];
  const staging = turns.length ? (await Promise.all(turns.map((x, i) => step('turn-line', { n: String(i + 1), does: clean(x.does), staging: clean(x.staging) })))).map((l) => l.trim()).join('\n') : unstated;
  const prompt = await step('plan-user', {
    place: clean(sheet.place) || unstated,
    landmarks: clean(sheet.landmarks) || unstated,
    start: clean(sheet.start) || unstated,
    staging,
    against: clean(sheet.against) || unstated,
    end: clean(sheet.end) || unstated,
    people: list(people),
    props: list(props),
    views: views.map((v) => `- ${clean(v.name)}: ${clean(v.from)}`).join('\n'),
    shots: (await Promise.all(shots.map(shotText))).join('\n'),
    note: clean(note) ? `\n${await step('note', { note: clean(note) })}` : '',
  });
  const systemPrompt = await step('plan', { presets: Object.keys(PRESETS).join(', ') });
  // a problem is `frame` (someone a shot shows is out of its frame) or `build` (the layout cannot stand)
  const built = (xs) => xs.map((text) => ({ kind: 'build', text }));
  const ask = async (extra) => {
    const { content } = await ctx.client.reason({ prompt: prompt + extra, systemPrompt, modelId: getModel('reasoner', config), reasoningEffort: getRuntime(config).reasoningEffort });
    const raw = parseJson(content);
    if (!raw || typeof raw !== 'object') return { scene: null, problems: built([notJson]) };
    const made = toScene({ raw, shots, people, props, title, seconds, unknownPerson });
    return { scene: made.scene, problems: made.problems.length ? built(made.problems) : framingProblems(made.scene, shots, people, 'shot', shotAdvice, hidden, walled).map((text) => ({ kind: 'frame', text })) };
  };
  let out = await ask('');
  if (out.problems.length) out = await ask(`\n\n${await step('fix', { problems: out.problems.map((p) => `- ${p.text}`).join('\n') })}`);
  // a layout that can't stand (no camera, an unknown name) is no layout; one that stands but frames
  // someone out goes to the board with that said, to fix by hand
  if (!out.scene || out.problems.some((p) => p.kind !== 'frame')) {
    throw new Error(`The layout could not be made: ${out.problems.map((p) => p.text).join('; ')}.`);
  }
  return { scene: out.scene, shots, outOfFrame: framingProblems(out.scene, shots, people, 'camera', cameraAdvice, hidden, walled), seconds, sheetSeconds: Number(sheet.seconds) };
};
