// THE STAGES — where the film stands, read from the film as it is.
import { stageStates } from '../utils/film/studio/guide';
import { emptyStudio, addVersion, pickVersion, scriptHash, withFilmStyle, loadStudio } from '../utils/film/studio/model';
import { applyShotList } from '../utils/film/studio/layout';

const SCRIPT = 'INT. FLAT – NIGHT\nDAN opens the door.';
const SHEET = { seconds: 10, landmarks: 'door', views: [{ name: 'Wide', from: 'by the window' }], start: 'Dan at the door.', beats: [{ view: 'Wide', action: 'Dan opens the door.', looksAt: 'the door' }], against: '', sound: 'rain', end: 'Dan inside.' };
const LIST = { people: [{ name: 'Dan', aka: [] }], places: ['Flat'], scriptHash: scriptHash(SCRIPT), scenes: [{ n: 1, slug: 'INT. FLAT – NIGHT', place: 'Flat', time: 'Night', text: 'DAN opens the door.', people: ['Dan'], sheet: SHEET }] };
const laidOut = () => applyShotList({ ...emptyStudio(), script: SCRIPT }, LIST);
const plate = (s, el, id = `p-${el.id}`) => { const ref = { at: 'element', id: el.id }; return pickVersion(addVersion(s, ref, { id, at: 1, by: 'casting', kind: 'plate', status: 'review', url: 'p.png' }), ref, id); };
const allPlated = () => { const s = laidOut(); return s.elements.reduce((x, el) => plate(x, el), s); };

describe('the stages as they stand', () => {
  test('a new view waits under Scenes, a new plate under Cast & World', () => {
    let s = laidOut();
    const view = s.elements.find((e) => e.viewOf);
    const place = s.elements.find((e) => !e.viewOf);
    s = addVersion(s, { at: 'element', id: view.id }, { id: 'v', at: 1, kind: 'plate', status: 'review' });
    s = addVersion(s, { at: 'element', id: place.id }, { id: 'p', at: 1, kind: 'plate', status: 'review' });
    expect(stageStates(s).fresh).toMatchObject({ scenes: 1, world: 1 });
  });
  test('counts what is done and what waits', () => {
    const st = stageStates(addVersion(laidOut(), { at: 'cut' }, { id: 'c', kind: 'cut', status: 'review', at: 1 }));
    expect(st.script.done).toBe(true);
    expect(st.world.count).toMatch(/^0\//);
    expect(st.scenes.count).toBe('0/1');
    expect(st.fresh.cut).toBe(0);
  });
});

describe('the film style', () => {
  test('a prompt carries it once; with none set, nothing is added', () => {
    const s = { ...emptyStudio(), style: 'Anime' };
    expect(withFilmStyle(s, 'She walks.')).toBe('She walks.\nVisual style: Anime.');
    expect(withFilmStyle(s, 'An anime girl walks.')).toBe('An anime girl walks.');
    expect(withFilmStyle(emptyStudio(), 'She walks.')).toBe('She walks.');
  });
  test('a film saved before it existed opens on the script', () => {
    const { style: _gone, ...old } = emptyStudio();
    expect(loadStudio(old).style).toBe('');
    expect(loadStudio({ ...old, style: 'Anime' }).style).toBe('Anime');
  });
});

// NOTHING STANDS IN for what is missing: a reference that is gone is named, never reworded.
describe('a reference that is gone, and values no one gave', () => {
  const { namedText, modelText, goneRefs, newElement, modelOfShot, DEFAULT_SHOT_SECONDS, newShot } = require('../utils/film/studio/model');
  const { barForShot, requestOf, emptyBar } = require('../utils/film/studio/bar');
  const { defaultVideoModelKey } = require('../utils/film/suiteConfig');
  const { emptyProject } = require('../utils/film/projectShape');
  const { bibleEntry } = require('../utils/film/timelineModel');
  const { shotsOf } = require('../components/film/ShotsView');
  const el = { ...newElement({ kind: 'character', name: 'A' }), id: 'el-here' };
  const s = { ...emptyStudio(), elements: [el] };
  const text = '{{el:el-here}} waits for {{el:el-gone}}.';
  test('reading shows the token as written; text for a model stops, naming it', () => {
    expect(namedText(s, text)).toBe('A waits for {{el:el-gone}}.');
    expect(goneRefs(s, text)).toEqual(['{{el:el-gone}}']);
    expect(() => modelText(s, text, {})).toThrow(/\{\{el:el-gone\}\}, which is no longer in Cast & World/);
    expect(modelText(s, '{{el:el-here}} waits.', { 'el-here': 2 })).toBe('[Image 2] waits.');
  });
  test('the bar shows the token, and Generate refuses it by name', () => {
    const bar = barForShot(s, 'sc', { id: 'sh', motion: text, elementIds: ['el-here'] });
    expect(bar.text).toBe('A waits for {{el:el-gone}}.');
    expect(() => requestOf(s, bar)).toThrow(/\{\{el:el-gone\}\}/);
    expect(requestOf(s, { ...bar, text: 'A waits.' }).tool).toBe('generate_video');
  });
  test("the film's video model and the shot length come from one place each", () => {
    expect(emptyStudio().videoModel).toBe(defaultVideoModelKey());
    expect(modelOfShot({}, null)).toBe(defaultVideoModelKey());
    expect(emptyBar(s).seconds).toBe(DEFAULT_SHOT_SECONDS);
    expect(newShot({}).seconds).toBe(DEFAULT_SHOT_SECONDS);
  });
  test('a new project has no title, a bible entry needs its role, and untitled shots are numbered', () => {
    expect(emptyProject({ id: 'p' }).title).toBe('');
    expect(() => bibleEntry({ name: 'x' })).toThrow(/needs a role/);
    const many = Array.from({ length: 27 }, (_, k) => ({ id: `s${k}`, title: '' }));
    expect(shotsOf({ scenes: [{ title: 'T', shots: many }] }).map((x) => x.label).slice(-2)).toEqual(['T · 26', 'T · 27']);
  });
});
