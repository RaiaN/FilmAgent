import { getModel } from '../suiteConfig';
import { promptStep } from '../skills';
import { parseJson } from './director';
import { PALETTE, PRESETS, camerasOf, normalizeScene, sceneProblems } from '../scene/format';
// A prop's colour, from the far end of the palette: never grey (set pieces) or white.
const PROP_COLORS = PALETTE.filter((c) => c !== 'grey' && c !== 'white');
import { hfovOf, placeAt, pose, shotFacts } from '../scene/geometry';

// LAYOUT — a blocked scene staged on FilmJam, as a layout artist stages a storyboard. The 1st AD's
// scene sheet says where the cameras stand and what each beat shows; one planner call places the set,
// the people, the cameras and every move in metres. Code makes the shots and their cut order from the
// beats, deals the colours, gives people and props their plates, and checks the staging: everyone a
// shot's beats name must be in that camera's frame. One corrective ask, then what still fails is
// handed back with the layout, for the director to fix on the board.

// placing a sheet is a bounded job, like blocking one in the shot list: low effort, as there
const LAYOUT_EFFORT = 'low';
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const key = (v) => clean(v).toLowerCase();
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

// The ways a script calls someone or something: the full name, its first word ("Mabel" for "Mabel the
// Terrier", "Elias" for "Elias Voss"), and its last two words ("library book" for "Soggy Library
// Book"). Small words alone never count.
const SMALL = new Set(['the', 'a', 'an', 'of', 'and', 'mr', 'mrs', 'ms', 'dr', 'old', 'young', 'little', 'big']);
const callsOf = (name) => {
  const w = key(name).split(' ').filter(Boolean);
  return [...new Set([w.join(' '), ...(w[0] && !SMALL.has(w[0]) && w[0].length > 2 ? [w[0]] : []), ...(w.length > 2 ? [w.slice(-2).join(' ')] : [])])];
};
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const mentions = (text, name) => { const t = key(text); return callsOf(name).some((c) => new RegExp(`\\b${esc(c)}\\b`).test(t)); };

// Who a shot's beats show doing something. Where eyes go is not who is seen: a close shot looks at
// someone out of frame.
const namedIn = (shot, people) => people.filter((p) => mentions(shot.beats.map((b) => b.action || '').join(' '), p.name));

// The planner's placements → a FilmJam scene. Nothing is guessed: a name or view it does not know,
// or a number it leaves out, is a problem to correct.
const toScene = ({ raw, shots, people, props, title, seconds }) => {
  const problems = [];
  const used = new Set(['cam']);
  const byName = (list, name) => list.find((x) => key(x.name) === key(name));
  const elements = [];
  (raw.set || []).forEach((s) => {
    const preset = PRESETS[key(s.kind)] ? key(s.kind) : null;
    if (!clean(s.name) || !num(s.x) || !num(s.y)) { problems.push(`the set piece ${clean(s.name) || '(no name)'} needs a name, x and y`); return; }
    if (!preset && !(num(s.w) && num(s.d) && num(s.h))) { problems.push(`the set piece ${s.name} needs w, d and h, or a preset kind`); return; }
    elements.push({ id: slug(s.name, used), type: 'set', name: clean(s.name), color: 'grey', x: s.x, y: s.y, facing: num(s.facing) ? s.facing : 0, ...(preset ? { preset } : {}), ...(num(s.w) && num(s.d) && num(s.h) ? { w: s.w, d: s.d, h: s.h } : {}) });
  });
  const ids = new Map();
  people.forEach((p, k) => {
    const at = byName(raw.people || [], p.name);
    if (!at || !num(at.x) || !num(at.y)) { problems.push(`${p.name} has no place on the plan`); return; }
    const id = slug(p.name, used);
    ids.set(key(p.name), id);
    elements.push({ id, type: 'character', name: p.name, color: PALETTE[k % PALETTE.length], x: at.x, y: at.y, facing: num(at.facing) ? at.facing : 0, ...(p.plate ? { plate: p.plate } : {}), moves: [] });
  });
  (raw.people || []).filter((x) => !byName(people, x.name)).forEach((x) => problems.push(`${clean(x.name)} is not one of the people; use only the names given`));
  props.forEach((p, k) => {
    const at = byName(raw.props || [], p.name);
    if (!at || !num(at.x) || !num(at.y) || !(num(at.w) && num(at.d) && num(at.h))) { problems.push(`the prop ${p.name} needs x, y, w, d and h`); return; }
    elements.push({ id: slug(p.name, used), type: 'prop', name: p.name, color: PROP_COLORS[(PROP_COLORS.length - 1 - k % PROP_COLORS.length) % PROP_COLORS.length], x: at.x, y: at.y, w: at.w, d: at.d, h: at.h, facing: num(at.facing) ? at.facing : 0, ...(p.plate ? { plate: p.plate } : {}) });
  });
  const cams = new Map((raw.cameras || []).map((c) => [key(c.view), c]));
  const moves = new Map(people.map((p) => [key(p.name), []]));
  shots.forEach((shot) => {
    const c = cams.get(key(shot.view));
    const plan = (raw.shots || []).find((x) => x.n === shot.n) || {};
    if (!c || !num(c.x) || !num(c.y) || !num(c.facing)) { problems.push(`shot ${shot.n} has no camera for the view ${shot.view}`); return; }
    const move = ['static', 'push', 'pan', 'track'].includes(plan.move) ? plan.move : 'static';
    const cam = { id: `cam${shot.n}`, type: 'camera', name: shot.view, x: c.x, y: c.y, facing: c.facing, lens: num(c.lens) ? c.lens : 35, height: num(c.height) ? c.height : 1.5, move, order: shot.n };
    if (move === 'push') cam.push = num(plan.push) && plan.push > 0 ? plan.push : 1.5;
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
  const scene = { title, ratio: '16:9', seconds, elements };
  problems.push(...sceneProblems(scene));
  return { scene, problems };
};

// Everyone a shot's beats name, in that shot's frame at its start or end. A miss says where they are
// against the camera, in numbers the planner can correct by. The planner reads each cut as a shot;
// the director, for whom a shot is the whole take, reads it as a camera.
export const framingProblems = (scene, shots, people, cut = 'shot') => {
  const norm = normalizeScene(scene);
  const facts = shotFacts(norm);
  const cams = camerasOf(norm);
  return shots.flatMap((shot, i) => {
    const f = facts[i];
    if (!f) return [];
    const seen = new Set([...f.start, ...f.end].map((x) => key(x.name)));
    return namedIn(shot, people).filter((p) => !seen.has(key(p.name))).map((p) => {
      const cam = cams[i]; const at = pose(cam, 'start');
      const el = norm.elements.find((e) => e.type === 'character' && key(e.name) === key(p.name));
      const where = el ? placeAt(norm, el, cam, 'start') : null;
      if (!where) return `${p.name} is out of frame in ${cut} ${shot.n} (${shot.view}), which shows them`;
      const bearing = ((Math.atan2(where.x - at.x, where.y - at.y) * 180) / Math.PI - at.facing + 540) % 360 - 180;
      const side = Math.abs(bearing) > 90 ? 'behind the camera' : `${Math.abs(Math.round(bearing))}° to the ${bearing > 0 ? 'right' : 'left'} of where it looks`;
      return `${p.name} is out of frame in ${cut} ${shot.n} (${shot.view}), which shows them: at its start they are ${Math.hypot(where.x - at.x, where.y - at.y).toFixed(1)} m from the camera, ${side}; its ${cam.lens} mm lens sees ${Math.round(hfovOf(cam.lens) / 2)}° either side. Move them, the camera or its facing, or give them a move ${cut === 'shot' ? 'in that shot' : `while that ${cut} is on`}`;
    });
  });
};

export const layoutScene = async ({ sheet, title = '', people = [], props = [], note = '', config } = {}, ctx) => {
  const shots = shotsOfSheet(sheet);
  if (!shots.length) throw new Error("The shot's sheet has no beats, so there is nothing to lay out.");
  const views = sheet.views || [];
  const lost = shots.filter((s) => !views.some((v) => key(v.name) === key(s.view)));
  if (lost.length) throw new Error(`The sheet's beats use views it does not describe: ${lost.map((s) => s.view).join(', ')}.`);
  // a FilmJam layout is one take of 5–30 s; the sheet's own length, said back when it had to change
  const seconds = Math.min(30, Math.max(5, Math.round(Number(sheet.seconds) || 0)));
  const list = (xs) => xs.map((p) => `- ${p.name}${p.description ? `: ${p.description}` : ''}`).join('\n') || '(none)';
  const prompt = await promptStep('layout', 'plan-user', {
    place: clean(sheet.place) || '(not stated)',
    landmarks: clean(sheet.landmarks) || '(not stated)',
    start: clean(sheet.start) || '(not stated)',
    end: clean(sheet.end) || '(not stated)',
    people: list(people),
    props: list(props),
    views: views.map((v) => `- ${clean(v.name)}: ${clean(v.from)}`).join('\n'),
    shots: shots.map((s) => `Shot ${s.n}, on the view ${s.view}:\n${s.beats.map((b) => `  - ${b.size && b.move ? `(${b.size}, ${b.move.toLowerCase()}${b.seconds ? `, ${b.seconds} s` : ''}) ` : ''}${clean(b.action)}${b.looksAt ? ` (eyes: ${typeof b.looksAt === 'string' ? clean(b.looksAt) : clean(JSON.stringify(b.looksAt))})` : ''}`).join('\n')}`).join('\n'),
    note: note ? `\nTHE DIRECTOR'S NOTE: ${clean(note)}` : '',
  });
  const systemPrompt = await promptStep('layout', 'plan', { presets: Object.keys(PRESETS).join(', ') });
  const ask = async (extra) => {
    const { content } = await ctx.client.reason({ prompt: prompt + extra, systemPrompt, modelId: getModel('reasoner', config), reasoningEffort: LAYOUT_EFFORT });
    const raw = parseJson(content);
    if (!raw || typeof raw !== 'object') return { scene: null, problems: ['the answer was not the JSON layout'] };
    const built = toScene({ raw, shots, people, props, title, seconds });
    return built.problems.length ? built : { ...built, problems: framingProblems(built.scene, shots, people) };
  };
  let out = await ask('');
  if (out.problems.length) out = await ask(`\n\n${await promptStep('layout', 'fix', { problems: out.problems.map((p) => `- ${p}`).join('\n') })}`);
  // a layout that can't stand (no camera, an unknown name) is no layout; one that stands but frames
  // someone out goes to the board with that said, to fix by hand
  if (!out.scene || sceneProblems(out.scene).length || out.problems.some((p) => !/is out of frame/.test(p))) {
    throw new Error(`The layout could not be made: ${out.problems.join('; ')}.`);
  }
  return { scene: out.scene, shots, outOfFrame: framingProblems(out.scene, shots, people, 'camera'), seconds, sheetSeconds: Number(sheet.seconds) || null };
};
