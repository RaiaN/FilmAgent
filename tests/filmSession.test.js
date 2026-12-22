// THE SESSION AND THE PREVIEW: the session shows every step and drives the work; the preview only
// shows, sorts, filters, tags and labels. It has no way to make or change a result.
import { createRoot } from 'react-dom/client';
import React, { act } from 'react';
import { Steps } from '../components/film/Steps';
import { Session, threadOf, stepText, mentionAt, matchMentions, putMention, matchCommands, parseCommand } from '../components/film/Session';
import { belongsTo, filmAssets, usesOf } from '../utils/film/libraryMatch';
import { Preview, arrange } from '../components/film/Preview';
import { EditImage } from '../components/film/EditImage';
import { EditVideo } from '../components/film/EditVideo';
import { DRAWER_TABS, RefField, drawerItemsOf, resultOf } from '../components/film/RefPicker';
import RefDrawer from '../components/film/canvas/RefDrawer';
import { ScriptView } from '../components/film/ScriptView';
import { labelled } from '../components/film/FilmAgentPlayground';
import { FILM_TOOLS } from '../utils/film/tools';
import { applyShotList } from '../utils/film/studio/layout';
import { emptyStudio, scriptHash } from '../utils/film/studio/model';

global.IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => {};
Element.prototype.scrollTo = () => {};
global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ url: 'copy.mp4' }) }));

const R = [
  { name: 'R1', type: 'image', by: 'you', status: 'done', url: 'a.png', at: 1, tags: ['scene 2'], label: 'Morwen' },
  { name: 'T1', type: 'video', by: 'generated', status: 'done', url: 'b.mp4', format: 'mp4', at: 2, tags: [], res: '480p', seconds: 15, prompt: 'p' },
  { name: 'T2', type: 'video', by: 'edit', status: 'done', parent: 'T1', url: 'c.mov', format: 'mov', at: 3, tags: ['scene 2'] },
  { name: 'T10', type: 'video', by: 'generated', status: 'failed', error: 'screen', at: 4, tags: [] },
  { name: 'T11', type: 'video', by: 'generated', status: 'running', at: 5, tags: [] },
];
const mount = async (el) => {
  const box = document.createElement('div');
  document.body.appendChild(box);
  const root = createRoot(box);
  await act(async () => { root.render(el); });
  return { box, root };
};

describe('the preview', () => {
  test('sorts and filters', () => {
    expect(arrange(R).map((r) => r.name)[0]).toBe('T11');
    expect(arrange(R, { sort: 'old' }).map((r) => r.name)[0]).toBe('R1');
    expect(arrange(R, { sort: 'name' }).map((r) => r.name)).toEqual(['R1', 'T1', 'T2', 'T11']);
    expect(arrange(R, { kind: 'image' }).map((r) => r.name)).toEqual(['R1']);
    expect(arrange(R, { kind: 'you' }).map((r) => r.name)).toEqual(['R1']);
    expect(arrange(R, { tag: 'scene 2', sort: 'old' }).map((r) => r.name)).toEqual(['R1', 'T2']);
    expect(arrange(R, { kind: 'failed' }).map((r) => r.name)).toEqual(['T10']);
    expect(arrange(R, { kind: 'running' }).map((r) => r.name)).toEqual(['T11']);
    expect(arrange([...R, { name: 'T12', type: 'video', by: 'generated', status: 'done', shot: '020', at: 6, tags: [] }], { shot: '020' }).map((r) => r.name)).toEqual(['T12']);
  });
  describe('shots', () => {
    const SHOTS = [{ code: '010', title: 'First title', planned: true, sheet: true }, { code: '020', title: '', planned: false, sheet: false }];
    const made = [...R, { name: 'T12', type: 'video', by: 'generated', status: 'done', url: 'd.mp4', shot: '020', at: 6, tags: [] }, { name: 'R13', type: 'image', by: 'generated', status: 'done', url: 'e.png', shot: '', at: 7, tags: [] }];
    const tiles = (box) => [...box.querySelectorAll('.st-tile')].map((t) => t.getAttribute('title'));
    // an open filter list lives outside its box until the view is taken down
    const up = [];
    const view = async (el) => { const made = await mount(el); up.push(made.root); return made; };
    afterEach(async () => { await act(async () => { up.splice(0).forEach((root) => root.unmount()); }); });
    const typeShot = async (box, text) => {
      const field = box.querySelector('input[aria-label="Shot"]');
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, text);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    };
    test('the Shot filter shows when the film has shots, script or not, and counts what each shot holds', async () => {
      expect((await mount(<Preview results={R} onLabel={() => {}} />)).box.querySelector('[aria-label="Shot filter"]')).toBeNull();
      const { box } = await view(<Preview results={made} onLabel={() => {}} shots={SHOTS} />);
      const filter = box.querySelector('[aria-label="Shot filter"]');
      expect(filter.textContent).toContain('Every shot');
      await act(async () => { filter.querySelector('.arco-select-view').click(); });
      expect([...document.querySelectorAll('.arco-select-option')].map((o) => o.textContent).filter((t) => /^(Every shot|0\d0)/.test(t))).toEqual(['Every shot', '010 First title · 0', '020 · 1']);
    });
    test('choosing a shot lists only the results that carry it', async () => {
      const { box } = await view(<Preview results={made} onLabel={() => {}} shots={SHOTS} />);
      expect(tiles(box)).toContain('R13');
      await act(async () => { box.querySelector('[aria-label="Shot filter"] .arco-select-view').click(); });
      await act(async () => { [...document.querySelectorAll('.arco-select-option')].find((o) => o.textContent === '020 · 1').click(); });
      expect(tiles(box)).toEqual(['T12']);
    });
    test('the Shot field shows the result\'s shot, offers the shots in use, and sets, changes or clears it', async () => {
      const onLabel = jest.fn();
      const { box } = await mount(<Preview results={made} onLabel={onLabel} shots={SHOTS} focus={{ name: 'T12', at: 1 }} />);
      const field = box.querySelector('input[aria-label="Shot"]');
      expect(field.value).toBe('020');
      expect([...box.querySelectorAll('#film-shots option')].map((o) => o.value)).toEqual(['010', '020']);
      await typeShot(box, '020');
      expect(onLabel).not.toHaveBeenCalled();
      await typeShot(box, ' 025 ');
      expect(onLabel).toHaveBeenLastCalledWith('T12', { shot: '025' });
      await typeShot(box, '');
      expect(onLabel).toHaveBeenLastCalledWith('T12', { shot: '' });
      const none = (await mount(<Preview results={made} onLabel={onLabel} shots={SHOTS} focus={{ name: 'R13', at: 1 }} />)).box;
      expect(none.querySelector('input[aria-label="Shot"]').value).toBe('');
      await typeShot(none, '010');
      expect(onLabel).toHaveBeenLastCalledWith('R13', { shot: '010' });
    });
    test('a label change applied to a result sets its name, tags and shot', () => {
      const row = { name: 'T12', label: '', tags: ['a', 'b'], shot: '020' };
      expect(labelled(row, { shot: '025' })).toEqual({ ...row, shot: '025' });
      expect(labelled(row, { shot: '' }).shot).toBe('');
      expect(labelled(row, { add_tags: ['c', 'a'], remove_tags: ['b'] }).tags).toEqual(['a', 'c']);
      expect(labelled(row, { label: 'x' })).toEqual({ ...row, label: 'x' });
    });
  });
  test('a blockout is not listed; a take made from it still says so', async () => {
    const made = [
      { name: 'P1', type: 'plan', by: 'generated', status: 'review', url: 'p.png', form: 'scene.json', at: 9, tags: [] },
      { name: 'T1', type: 'video', by: 'generated', status: 'done', url: 'b.mp4', format: 'mp4', parent: 'P1', at: 2, tags: [] },
    ];
    const { box } = await mount(<Preview results={made} onLabel={() => {}} />);
    expect(box.textContent).toContain('1 of 1');
    expect(box.textContent).toContain('from P1');
    expect(box.querySelector('img[src="p.png"]')).toBeNull();
  });
  test('names every result that was made, and leaves a failed one to Kind ▸ Failed', async () => {
    const { box } = await mount(<Preview results={R} onLabel={() => {}} />);
    ['R1', 'T1', 'T2', 'T11'].forEach((n) => expect(box.textContent).toContain(n));
    expect(box.textContent).not.toContain('T10');
    expect(box.textContent).not.toContain('Failed');
    expect(box.textContent).toContain('4 of 4');
    expect(box.querySelector('video')).toBeTruthy();
  });
  test('a rejected take says so, a picked one carries no mark, and a result with no label is named by its place', async () => {
    const made = [
      { name: 'T1', type: 'video', by: 'generated', status: 'picked', url: 'b.mp4', format: 'mp4', at: 2, tags: [], place: '01 The ridge' },
      { name: 'T2', type: 'video', by: 'generated', status: 'rejected', url: 'c.mp4', format: 'mp4', at: 1, tags: [], place: '01 The ridge' },
    ];
    const { box } = await mount(<Preview results={made} onLabel={() => {}} />);
    expect(box.textContent).not.toContain('Picked');
    expect(box.textContent).toContain('Rejected');
    expect(box.textContent).toContain('T101 The ridge');
    expect(box.textContent).toContain('T201 The ridge');
  });
  test('a render in progress never takes the player: the latest finished result stays, with a line about the render', async () => {
    const { box } = await mount(<Preview results={R} onLabel={() => {}} />);
    expect(box.textContent).toContain('Rendering');
    expect(box.textContent).toContain('edit · from T1');
    expect(box.textContent).not.toContain('Thinking');
  });
  test('a failed render shows under Kind ▸ Failed with its reason', async () => {
    const { box } = await mount(<Preview results={R} onLabel={() => {}} kindFocus={{ kind: 'failed', at: 1 }} />);
    expect(box.textContent).toContain('T10');
    expect(box.textContent).toContain('screen');
    expect(box.textContent).toContain('1 of 1');
  });
  test('a finished draft has a Final link that asks the session, and nothing else does', async () => {
    const say = jest.fn();
    const draft = { name: 'T5', type: 'video', by: 'generated', status: 'review', url: 'd.mp4', format: 'mp4', at: 9, tags: [], res: '480p', can_finish: true };
    const { box } = await mount(<Preview results={[draft]} onLabel={() => {}} onFinal={say} />);
    const link = [...box.querySelectorAll('[role="button"]')].find((el) => el.textContent === 'Final');
    await act(async () => { link.click(); });
    expect(say).toHaveBeenCalledWith('T5');
    const plain = (await mount(<Preview results={[{ ...draft, can_finish: false }]} onLabel={() => {}} onFinal={say} />)).box;
    expect([...plain.querySelectorAll('[role="button"]')].some((el) => el.textContent === 'Final')).toBe(false);
  });
  test('with nothing yet it says so', async () => {
    expect((await mount(<Preview results={[]} onLabel={() => {}} />)).box.textContent).toContain('Nothing in this film yet');
  });
});

describe('@ in the session', () => {
  test('it opens at an @ starting a word, and not inside one', () => {
    expect(mentionAt('@', 1)).toEqual({ query: '', start: 0 });
    expect(mentionAt('look at @T', 10)).toEqual({ query: 'T', start: 8 });
    expect(mentionAt('look at', 7)).toBeNull();
    expect(mentionAt('me@T1', 5)).toBeNull();
    expect(mentionAt('@T1 and more', 12)).toBeNull();
  });
  const rs = [
    { name: 'R1', at: 1, group: 'cast', title: 'Morwen', mention: 'Morwen', lead: true },
    { name: 'T1', at: 2, group: 'take', title: 'the walk', lead: false },
    { name: 'T2', at: 3, group: 'take', title: 'the walk again', lead: true },
    { name: 'T3', at: 4, group: 'cut', title: 'Cut', lead: true },
  ];
  test('it shows each thing once, by type', () => {
    expect(matchMentions(rs, '').map((r) => r.name)).toEqual(['R1', 'T2', 'T3']);
  });
  test('it finds by type, by name, and any version by its short name', () => {
    expect(matchMentions(rs, 'take').map((r) => r.name)).toEqual(['T2']);
    expect(matchMentions(rs, 'cast').map((r) => r.name)).toEqual(['R1']);
    expect(matchMentions(rs, 'morw').map((r) => r.name)).toEqual(['R1']);
    expect(matchMentions(rs, 't1').map((r) => r.name)).toEqual(['T1']);
  });
  test('a reference field picks from the same list as @ and holds the word @ would put in', async () => {
    const onChange = jest.fn();
    const { box } = await mount(<RefField results={rs.map((r) => ({ ...r, type: r.name.startsWith('R') ? 'image' : 'video' }))} kinds={['image']} value="" onChange={onChange} ariaLabel="Plate" />);
    await act(async () => { box.querySelector('[aria-label="Plate"]').click(); });
    const rows = [...document.querySelectorAll('[role="option"]')];
    expect(rows.map((o) => o.textContent)).toEqual([expect.stringContaining('R1')]);
    await act(async () => { rows[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(onChange).toHaveBeenCalledWith('Morwen');
    expect(resultOf(rs, '@morwen').name).toBe('R1');
    expect(resultOf(rs, 'R1').name).toBe('R1');
  });
  test('the choice replaces what was typed, wherever the caret is', () => {
    expect(putMention('fix @t please', { start: 4 }, 6, 'T3')).toEqual({ text: 'fix @T3  please', caret: 8 });
  });
  test('typing @ shows the film, and names in the talk open on the right', async () => {
    const onShow = jest.fn();
    const { box } = await mount(<Session events={[{ n: 0, type: 'text', text: 'T3 is ready.' }]} busy={false} say={async () => {}} stop={() => {}} results={rs} onShowResult={onShow} />);
    await act(async () => { box.querySelector('[role="button"]').click(); });
    expect(onShow).toHaveBeenCalledWith('T3');
    const area = box.querySelector('textarea');
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    await act(async () => {
      set.call(area, '@');
      area.setSelectionRange(1, 1);
      area.dispatchEvent(new Event('input', { bubbles: true }));
      area.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect([...box.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toEqual([expect.stringContaining('R1'), expect.stringContaining('T2'), expect.stringContaining('T3')]);
    expect(box.textContent).toContain('Browse everything');
  });
});

describe('/ commands', () => {
  const registered = [{ name: 'edit', description: 'Draw on a picture' }];
  const pics = [{ name: 'R1', type: 'image', status: 'review', mention: 'Morwen' }, { name: 'T1', type: 'video', status: 'review' }, { name: 'R2', type: 'image', status: 'running' }];
  test('a message that is only / and letters matches the commands by their start', () => {
    expect(matchCommands('/', registered).map((c) => c.name)).toEqual(['edit']);
    expect(matchCommands('/e', registered).map((c) => c.name)).toEqual(['edit']);
    expect(matchCommands('/x', registered)).toEqual([]);
    expect(matchCommands('a /', registered)).toEqual([]);
  });
  test('/edit opens on a picture, by short name or @name, with any words', () => {
    expect(parseCommand('/edit @R1', pics, registered)).toMatchObject({ command: 'edit', words: '', result: { name: 'R1' } });
    expect(parseCommand('/edit @Morwen make it red', pics, registered)).toMatchObject({ words: 'make it red', result: { name: 'R1' } });
    expect(parseCommand('make it red', pics, registered)).toBeNull();
  });
  test('what can not be edited says why', () => {
    expect(parseCommand('/edit', pics, registered).error).toContain('Say which picture or video');
    expect(parseCommand('/edit @T1', pics, registered)).toMatchObject({ command: 'edit', result: { name: 'T1' } });
    expect(parseCommand('/edit @R2', pics, registered).error).toContain('still rendering');
    expect(parseCommand('/edit @R9', pics, registered).error).toContain('@R9');
    expect(parseCommand('/zoom @R1', pics, registered).error).toContain('No command /zoom');
    expect(parseCommand('/reset', pics, [...registered, { name: 'reset' }])).toEqual({ command: 'reset' });
  });
  test('choosing from the @ menu replaces what was typed, with no words left over', async () => {
    const { box } = await mount(<Session events={[]} busy={false} say={async () => {}} stop={() => {}} results={[{ name: 'R1', at: 1, type: 'image', status: 'review', group: 'cast', title: 'Thistle', mention: 'Thistle', lead: true }]} commands={[{ name: 'edit' }]} />);
    const area = box.querySelector('textarea');
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    await act(async () => { set.call(area, '/edit @Thistle'); area.dispatchEvent(new Event('input', { bubbles: true })); });
    const option = box.querySelector('[role="option"]');
    await act(async () => { option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(box.querySelector('textarea').value).toBe('/edit @Thistle ');
  });
  test('a command goes to the session, and a wrong one stays here with why', async () => {
    const say = jest.fn(async () => {});
    const { box } = await mount(<Session events={[]} busy={false} say={say} stop={() => {}} results={pics} commands={registered} />);
    const type = async (t) => { const area = box.querySelector('textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; await act(async () => { set.call(area, t); area.dispatchEvent(new Event('input', { bubbles: true })); }); };
    await type('/edit @R9');
    await act(async () => { box.querySelector('[aria-label="Send"]').click(); });
    expect(say).not.toHaveBeenCalled();
    expect(box.textContent).toContain('@R9');
    await type('/edit @R1');
    await act(async () => { box.querySelector('[aria-label="Send"]').click(); });
    expect(say).toHaveBeenCalledWith('/edit @R1', []);
  });
});

describe('the Edit Image workbench', () => {
  const r = { name: 'R1', title: 'Morwen', url: 'a.png', type: 'image' };
  test('it asks for words, and hands them on without rendering', async () => {
    const onUse = jest.fn(async () => {});
    const { box } = await mount(<EditImage result={r} onCancel={() => {}} onUse={onUse} />);
    const useThis = () => [...box.querySelectorAll('button')].find((b) => b.textContent === 'Use this');
    await act(async () => { useThis().click(); });
    expect(onUse).not.toHaveBeenCalled();
    expect(box.textContent).toContain('Say what changes.');
    const area = box.querySelector('textarea');
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    await act(async () => { set.call(area, 'make it red'); area.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { useThis().click(); });
    expect(onUse).toHaveBeenCalledWith({ words: 'make it red', marked: null });
  });
});

describe('the Edit Video workbench', () => {
  const r = { name: 'T1', title: 'The chase', url: 'b.mp4', type: 'video', format: 'mp4', seconds: 8 };
  test('it asks for a painted mark before anything is handed on', async () => {
    const onUse = jest.fn(async () => {});
    const { box } = await mount(<EditVideo result={r} results={[]} onCancel={() => {}} onUse={onUse} />);
    await act(async () => { [...box.querySelectorAll('button')].find((b) => b.textContent === 'Use this').click(); });
    expect(onUse).not.toHaveBeenCalled();
    expect(box.textContent).toContain('Paint a mark over what changes.');
  });
});

describe('browsing', () => {
  test('a click puts the reference in the message, a second takes it out, and nothing is sent', async () => {
    const say = jest.fn();
    const results = [{ name: 'T2', id: 'x', at: 1, status: 'review', type: 'video', group: 'take', title: 'The walk', detail: 'Take', mention: 'T2', lead: true, poster: 'p.png' }];
    const { box } = await mount(<Session events={[]} busy={false} say={say} stop={() => {}} results={results} />);
    await act(async () => { box.querySelector('[aria-label="Browse"]').click(); });
    expect(box.textContent).toContain('Everything in this film');
    const tile = [...box.querySelectorAll('[title]')].find((n) => n.title.includes('T2 · The walk'));
    await act(async () => { tile.click(); });
    expect(box.querySelector('textarea').value).toBe('@T2 ');
    await act(async () => { [...box.querySelectorAll('[title]')].find((n) => n.title.includes('T2 · The walk')).click(); });
    expect(box.querySelector('textarea').value.trim()).toBe('');
    expect(say).not.toHaveBeenCalled();
  });
});

describe("a project's Library", () => {
  const manifest = { media: ['aaaaaaaaaaaaaaaa.png'], project: { studio: { x: 'asset-in-use', y: 'https://tos/used.mp4' } } };
  const uses = usesOf(manifest);
  test('it holds what was added there and what the project uses', () => {
    expect(belongsTo({ project: 'p1', url: 'x' }, 'p1', uses)).toBe(true);
    expect(belongsTo({ url: '/api/film/media?key=aaaaaaaaaaaaaaaa.png' }, 'p1', uses)).toBe(true);
    expect(belongsTo({ url: 'z', assetId: 'asset-in-use' }, 'p1', uses)).toBe(true);
    expect(belongsTo({ url: 'https://tos/used.mp4' }, 'p1', uses)).toBe(true);
  });
  test("it shows the film's own plates and takes, once", () => {
    const studio = { elements: [{ id: 'e', name: 'Morwen', versions: [{ id: 'a', kind: 'plate', status: 'picked', url: 'p.png', name: 'R1' }, { id: 'b', kind: 'plate', status: 'failed', url: 'f.png' }, { id: 'c', kind: 'plate', status: 'kept', url: 'known.png' }] }], scenes: [], brief: { versions: [{ id: 't', kind: 'script', text: 'x', status: 'picked' }] } };
    const out = filmAssets(studio, [{ url: 'known.png' }]);
    expect(out.map((i) => i.id)).toEqual(['film:a']);
    expect(out[0]).toMatchObject({ fromFilm: true, kind: 'image', name: 'R1 Morwen' });
    expect(filmAssets(null)).toEqual([]);
  });
  test('it leaves out everything else', () => {
    expect(belongsTo({ project: 'p2', url: '/api/film/media?key=bbbbbbbbbbbbbbbb.png' }, 'p1', uses)).toBe(false);
    expect(belongsTo({ url: 'other', assetId: 'asset-other' }, 'p1', uses)).toBe(false);
    expect(belongsTo({ url: 'other' }, 'new', usesOf(null))).toBe(false);
  });
});

describe('archiving in the Browse drawer', () => {
  const film = [{ id: 'v1', name: 'R1', title: 'Morwen', type: 'image', status: 'done', url: 'a.png', group: 'cast', mention: 'Morwen' }];
  const gone = [{ id: 'v2', name: 'T4', title: 'Old take', type: 'video', status: 'done', url: 'b.mp4', poster: 'b.jpg', group: 'takes' }];
  const lib = [{ id: 'l1', name: 'ref', kind: 'image', url: 'c.png', assetId: 'as1' }, { id: 'l2', name: 'old ref', kind: 'image', url: 'd.png' }];
  const items = drawerItemsOf(film, lib, { archived: gone, archivedMedia: ['d.png'] });
  test('what was archived sits under Archived only, and is never a pick', () => {
    expect(items.map((it) => [it.label, it.bucket, !!it.archived])).toEqual([['R1 · Morwen', 'cast', false], ['ref', 'library', false], ['old ref', 'archived', true], ['T4 · Old take', 'archived', true]]);
    expect(items.filter((it) => it.archived).every((it) => !it.mention)).toBe(true);
    expect(items[1]).toMatchObject({ fromLibrary: true, file: 'c.png', assetId: 'as1' });
    expect(DRAWER_TABS.find((t) => t.key === 'archived')).toMatchObject({ label: 'Archived', apart: true });
  });
  test('All leaves the archived out; each tile has its own controls', async () => {
    const ran = [];
    const actionsOf = (it) => (it.archived ? [{ key: 'restore', label: 'Bring back', icon: 'r', run: (x) => ran.push(['back', x.id]) }, { key: 'delete', label: 'Delete', icon: 'd', run: (x) => ran.push(['delete', x.id]) }] : [{ key: 'archive', label: 'Archive', icon: 'a', run: (x) => ran.push(['archive', x.id]) }]);
    const onToggle = jest.fn();
    const { box } = await mount(<RefDrawer dark items={items} tabs={DRAWER_TABS} onToggle={onToggle} onClose={() => {}} actionsOf={actionsOf} />);
    expect(box.textContent).toContain('R1 · Morwen');
    expect(box.textContent).not.toContain('T4 · Old take');
    await act(async () => { box.querySelector('[aria-label="Archive R1 · Morwen"]').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(ran).toEqual([['archive', 'v1']]);
    expect(onToggle).not.toHaveBeenCalled();
    const tab = [...box.querySelectorAll('span')].find((x) => x.textContent === 'Archived');
    await act(async () => { tab.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(box.textContent).toContain('T4 · Old take');
    expect(box.textContent).not.toContain('R1 · Morwen');
    expect(box.querySelector('[aria-label="Bring back T4 · Old take"]')).toBeTruthy();
    await act(async () => { box.querySelector('[aria-label="Delete old ref"]').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(ran[1]).toEqual(['delete', 'l2']);
  });
});

describe('name and tags in the preview', () => {
  test('one quiet row: a name to click, tags, and a way to add one', async () => {
    const onLabel = jest.fn();
    const { box } = await mount(<Preview results={[R[0]]} onLabel={onLabel} />);
    expect(box.querySelector('[aria-label="Name"]')).toBeNull();
    expect(box.querySelector('[aria-label="Add a tag"]')).toBeNull();
    expect(box.textContent).toContain('Morwen');
    expect(box.textContent).toContain('scene 2');
    await act(async () => { box.querySelector('[aria-label="Remove tag scene 2"]').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(onLabel).toHaveBeenCalledWith('R1', { remove_tags: ['scene 2'] });
  });
});

describe('the session', () => {
  test('what is rendering stays in sight, opens in Preview, and each one can be cancelled', async () => {
    const onShow = jest.fn();
    const onCancel = jest.fn();
    const { box } = await mount(<Session events={[]} busy say={async () => {}} stop={() => {}} running={[{ name: 'T3', label: 'the walk', at: Date.now() - 65000 }]} onShowRunning={onShow} onCancelRunning={onCancel} />);
    expect(box.textContent).toContain('T3');
    expect(box.textContent).toContain('1:05');
    await act(async () => { box.querySelector('[aria-label="Cancel T3"]').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(onCancel).toHaveBeenCalledWith('T3');
    expect(onShow).not.toHaveBeenCalled();
    await act(async () => { box.querySelector('[aria-label="Rendering"]').click(); });
    expect(onShow).toHaveBeenCalled();
  });
  test('a step and its end are one line, and a refusal says why', () => {
    const t = threadOf([
      { n: 0, type: 'you', text: 'Make it' },
      { n: 1, type: 'step', id: 'a', tool: 'generate_video', args: { seconds: 8, quality: 'draft' } },
      { n: 2, type: 'step_end', id: 'a', made: ['T1'] },
      { n: 3, type: 'step', id: 'b', tool: 'edit_video', args: { source: 'T1' } },
      { n: 4, type: 'step_end', id: 'b', error: 'T1 is 3 s.' },
      { n: 5, type: 'text', text: 'Done.' },
      { n: 6, type: 'idle' },
    ]);
    expect(t.map((m) => m.kind)).toEqual(['you', 'step', 'step', 'text']);
    expect(t[1]).toMatchObject({ state: 'done', made: ['T1'] });
    expect(t[2]).toMatchObject({ state: 'error', error: 'T1 is 3 s.' });
    expect(stepText(t[1])).toBe('Renders a 8 s draft take');
  });
  const PROPOSED = [
    { n: 0, type: 'you', text: 'Draw a jar, then film it' },
    { n: 1, type: 'step', id: 'a', tool: 'plan', args: {} },
    { n: 2, type: 'step_end', id: 'a', error: 'Step 2: generate_video needs seconds.' },
    { n: 3, type: 'step', id: 'b', tool: 'plan', args: { action: 'propose' } },
    { n: 4, type: 'step_end', id: 'b' },
    { n: 5, type: 'text', text: 'It is 16:9.' },
  ];
  const TASK = { id: 'plan-1', title: 'A jar', going: true, steps: [
    { n: 1, key: 's1', tool: 'generate_image', args: { brief: 'a jar', count: 2 }, needs: [], on: true, state: 'review', results: ['R1', 'R2'], started: 0, ended: 9000 },
    { n: 2, key: 's2', tool: 'generate_video', args: { brief: 'the jar @$1', refs: ['$1'], seconds: 5, quality: 'draft' }, needs: [1], on: true, state: 'waiting' },
  ] };
  const JARS = ['R1', 'R2'].map((name, i) => ({ name, type: 'image', status: 'review', url: `${name}.png`, at: i, tags: [], step: 's1' }));
  test('steps the check refused, and the agent planned again, are not in the conversation', () => {
    expect(threadOf(PROPOSED).map((m) => [m.kind, m.state])).toEqual([['you', undefined], ['step', 'done'], ['text', undefined]]);
    expect(threadOf(PROPOSED.slice(0, 3)).map((m) => m.state)).toEqual([undefined, 'error']);
  });
  test('the steps of a task stand where they were proposed, and one Stop ends the work', async () => {
    const stop = jest.fn();
    const { box } = await mount(<Session events={PROPOSED} busy={false} canStop say={async () => {}} stop={stop} steps={<i data-steps />} />);
    expect(box.querySelector('[data-steps]').parentElement.nextElementSibling.textContent).toBe('It is 16:9.');
    expect(box.textContent).not.toContain('Plans the steps');
    await act(async () => { box.querySelector('[aria-label="Stop"]').click(); });
    expect(stop).toHaveBeenCalled();
  });
  test('a finished step is reviewed on the step itself: one of several is picked, and nothing in the list is a step for the director', async () => {
    const onPlan = jest.fn(async () => {});
    const { box } = await mount(<Steps plan={TASK} plates={{}} results={JARS} onPlan={onPlan} show={() => {}} openScript={() => {}} />);
    expect([...box.querySelectorAll('[data-title]')].map((x) => x.textContent)).toEqual(['Make 2 pictures', 'Render a draft, 5 s']);
    expect(box.querySelector('[data-approve]')).toBe(null);
    await act(async () => { box.querySelector('[data-pick="R2"]').click(); });
    expect(onPlan).toHaveBeenCalledWith('run', { step: 1, picked: ['R2'] });
    // the rest can be dropped from here
    await act(async () => { box.querySelector('[data-close]').click(); });
    expect(onPlan).toHaveBeenLastCalledWith('close');
    // a finished step has no switch, the next one has
    expect([...box.querySelectorAll('[role="switch"]')].map((x) => x.getAttribute('aria-label'))).toEqual(['Step 2']);
  });
  test('words go out through the session', async () => {
    const say = jest.fn(async () => {});
    const { box } = await mount(<Session events={[]} busy={false} say={say} stop={() => {}} />);
    const area = box.querySelector('textarea');
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    await act(async () => { set.call(area, 'Make a video'); area.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { box.querySelector('[aria-label="Send"]').click(); });
    expect(say).toHaveBeenCalledWith('Make a video', []);
  });
  test('the same error in a row shows once', () => {
    const t = threadOf([{ n: 0, type: 'error', text: 'x' }, { n: 1, type: 'error', text: 'x' }, { n: 2, type: 'error', text: 'y' }]);
    expect(t.map((m) => m.text)).toEqual(['x', 'y']);
  });
  test('your words show the moment you send them, even while the server is busy', async () => {
    let finish;
    const say = jest.fn(() => new Promise((r) => { finish = r; }));
    const { box } = await mount(<Session events={[]} busy={false} say={say} stop={() => {}} />);
    const area = box.querySelector('textarea');
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    await act(async () => { set.call(area, 'Make a video'); area.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { box.querySelector('[aria-label="Send"]').click(); });
    expect(box.textContent).toContain('Make a video');
    expect(box.querySelector('textarea').value).toBe('');
    await act(async () => { finish(); });
  });
  test('a failed send gives your words back', async () => {
    const say = jest.fn(async () => { throw new Error('The server said no.'); });
    const { box } = await mount(<Session events={[]} busy={false} say={say} stop={() => {}} />);
    const area = box.querySelector('textarea');
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    await act(async () => { set.call(area, 'Make a video'); area.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { box.querySelector('[aria-label="Send"]').click(); });
    expect(box.querySelector('textarea').value).toBe('Make a video');
    expect(box.textContent).toContain('The server said no.');
  });
  test('a render step opens to show the exact prompt it sent', async () => {
    const events = [{ n: 0, type: 'step', id: 'a', tool: 'generate_video', args: { seconds: 8, quality: 'draft', prompt: 'Morwen stirs the pot slowly' } }, { n: 1, type: 'step', id: 'b', tool: 'list_project', args: {} }];
    const { box } = await mount(<Session events={events} busy say={async () => {}} stop={() => {}} />);
    expect(box.querySelectorAll('details')).toHaveLength(1);
    expect(box.querySelector('details pre').textContent).toBe('Morwen stirs the pot slowly');
  });
  test('while it works, Stop shows', async () => {
    const stop = jest.fn();
    const { box } = await mount(<Session events={[]} busy say={async () => {}} stop={stop} />);
    await act(async () => { box.querySelector('[aria-label="Stop"]').click(); });
    expect(stop).toHaveBeenCalled();
  });
});

describe('after a reset', () => {
  test('the conversation starts again from it', () => {
    const t = threadOf([{ type: 'you', text: 'old' }, { type: 'text', text: 'old answer' }, { type: 'you', text: '/reset' }, { type: 'reset' }, { type: 'you', text: 'new' }]);
    expect(t.map((x) => x.text)).toEqual(['new']);
  });
});

describe('the script tab', () => {
  const type = async (box, text) => {
    const area = box.querySelector('textarea');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, text);
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return area;
  };
  test("it holds the director's script, word for word, to edit", async () => {
    const script = 'EXT. FARM – DAY\n\nMia runs with the kite.';
    const { box } = await mount(<ScriptView studio={{ ...emptyStudio(), script }} onSave={async () => {}} />);
    expect(box.querySelector('textarea').value).toBe(script);
    expect(box.querySelector('[data-state]').textContent).toBe('Saved');
  });
  test('a film with no script shows an empty page and says a film can have none', async () => {
    const { box } = await mount(<ScriptView studio={emptyStudio()} onSave={async () => {}} />);
    expect(box.querySelector('textarea').value).toBe('');
    expect(box.querySelector('textarea').placeholder).toBe('Paste or type your script. A film can have none.');
    expect(box.querySelector('[data-state]').textContent).toBe('');
    expect((await mount(<ScriptView studio={emptyStudio()} loading />)).box.textContent).toBe('Opening the film…');
  });
  test('what is typed is saved as typed, once, when typing stops', async () => {
    jest.useFakeTimers();
    const onSave = jest.fn(async () => {});
    const { box } = await mount(<ScriptView studio={emptyStudio()} onSave={onSave} />);
    await type(box, 'EXT. FARM');
    await type(box, 'EXT. FARM – DAY');
    expect(onSave).not.toHaveBeenCalled();
    expect(box.querySelector('[data-state]').textContent).toBe('Saving…');
    await act(async () => { jest.advanceTimersByTime(700); });
    expect(onSave.mock.calls).toEqual([['EXT. FARM – DAY']]);
    jest.useRealTimers();
  });
  test('words changed back while a save is on its way are saved too, not lost', async () => {
    jest.useFakeTimers();
    const onSave = jest.fn(() => new Promise(() => {}));
    const { box } = await mount(<ScriptView studio={{ ...emptyStudio(), script: 'A' }} onSave={onSave} />);
    await type(box, 'A x');
    await act(async () => { jest.advanceTimersByTime(700); });
    await type(box, 'A');
    await act(async () => { jest.advanceTimersByTime(700); });
    expect(onSave.mock.calls).toEqual([['A x'], ['A']]);
    expect(box.querySelector('[data-state]').textContent).toBe('Saving…');
    jest.useRealTimers();
  });
  test('a save that fails says so and keeps the words on the page', async () => {
    jest.useFakeTimers();
    const { box } = await mount(<ScriptView studio={emptyStudio()} onSave={async () => { throw new Error('offline'); }} />);
    await type(box, 'EXT. FARM – DAY');
    await act(async () => { jest.advanceTimersByTime(700); });
    expect(box.querySelector('[data-state]').textContent).toBe('Not saved: offline');
    expect(box.querySelector('textarea').value).toBe('EXT. FARM – DAY');
    jest.useRealTimers();
  });
  describe('its shots', () => {
    // 010 planned with a sheet, two blockouts and takes; 020 planned with a sheet and a picked take;
    // 025 not planned, one take; 030 planned with a sheet and nothing made; 040 planned, no sheet
    const SHOTS = [
      { code: '010', title: 'First title', planned: true, sheet: true, text: 'She opens the door.' },
      { code: '020', title: 'Second title', planned: true, sheet: true },
      { code: '025', title: '', planned: false, sheet: false },
      { code: '030', title: 'Third title', planned: true, sheet: true },
      { code: '040', title: 'Fourth title', planned: true, sheet: false },
    ];
    const film = { ...emptyStudio(), script: 'INT. ROOM – DAY' };
    const results = [
      { name: 'P1', type: 'plan', status: 'review', form: 'scene.json', url: 'p1.png', shot: '010', at: 2 },
      { name: 'P2', type: 'plan', status: 'review', form: 'scene.json', url: 'p2.png', shot: '010', at: 3 },
      { name: 'T1', type: 'video', status: 'review', poster: 't1.jpg', shot: '010', at: 4 },
      { name: 'T2', type: 'video', status: 'failed', poster: 't2.jpg', shot: '010', at: 5 },
      { name: 'T3', type: 'video', status: 'picked', poster: 'old.jpg', shot: '020', at: 1 },
      { name: 'T4', type: 'video', status: 'review', poster: 'new.jpg', shot: '020', at: 9 },
      { name: 'T5', type: 'video', status: 'review', poster: 't5.jpg', shot: '025', at: 6 },
      { name: 'R6', type: 'image', status: 'review', url: 'r6.png', shot: '', at: 7 },
    ];
    const open = async (studio = film, shots = SHOTS, rows = results) => {
      const said = []; const shown = []; const cleared = []; const texts = [];
      const Both = () => { const [on, setOn] = React.useState(false); return <ScriptView studio={studio} onSave={async () => {}} results={rows} say={(x) => said.push(x)} show={(x) => shown.push(x)} onClear={(x) => cleared.push(x)} onText={(c, t) => texts.push([c, t])} shots={shots} list={on} onList={setOn} />; };
      const { box } = await mount(<Both />);
      const to = async (label) => act(async () => { box.querySelector(`[data-way="${label}"]`).click(); });
      return { box, said, shown, cleared, texts, to };
    };
    const rowsOf = (box) => [...box.querySelectorAll('[data-shot]')].map((r) => [r.querySelector('[data-code]').textContent, r.querySelector('[data-title]')?.textContent || '']);
    test('a film with a script switches between the script and its shots; a film with neither has no switch', async () => {
      const { box, to } = await open();
      expect(box.querySelector('textarea')).not.toBeNull();
      await to('Shots');
      expect(box.querySelector('textarea[aria-label="Script"]')).toBeNull();
      expect(rowsOf(box)).toEqual([['010', 'First title'], ['020', 'Second title'], ['025', ''], ['030', 'Third title'], ['040', 'Fourth title']]);
      await to('Script');
      expect(box.querySelector('textarea')).not.toBeNull();
      expect((await open(emptyStudio(), [])).box.querySelector('[data-way]')).toBeNull();
    });
    test('a film with no script but with shots lists them, each with its Block out tile', async () => {
      const { box, to } = await open(emptyStudio(), [SHOTS[2]]);
      await to('Shots');
      expect(rowsOf(box)).toEqual([['025', '']]);
      expect(box.querySelector('[data-shot="025"] [data-blockout]').textContent).toBe('Block out');
      expect(box.querySelector('button')).toBeNull();
    });
    test('a row shows its newest finished blockout and nothing else: no take, no storyboard', async () => {
      const extra = [
        { name: 'P7', type: 'plan', status: 'review', form: 'scene.json', url: 'p7.png', shot: '040', at: 8 },
        { name: 'R9', type: 'image', status: 'review', url: 'board.png', shot: '010', tags: ['storyboard'], at: 11 },
      ];
      const { box, to } = await open(film, SHOTS, [...results, ...extra]);
      await to('Shots');
      const picture = (code) => box.querySelector(`[data-shot="${code}"] img`)?.getAttribute('src') || '';
      expect(['010', '020', '025', '030', '040'].map(picture)).toEqual(['p2.png', '', '', '', 'p7.png']);
      expect(box.querySelectorAll('[data-blockout]').length).toBe(3);
    });
    test('a click opens the shot’s newest blockout in FilmBlock, or asks the agent to block out the shot', async () => {
      const { box, to, said, shown } = await open();
      await to('Shots');
      for (const code of ['010', '020', '025', '030', '040']) await act(async () => { box.querySelector(`[data-shot="${code}"] [data-blockout-tile]`).click(); });
      expect(shown).toEqual(['P2']);
      expect(said).toEqual(['Block out shot 020', 'Block out shot 025', 'Block out shot 030', 'Block out shot 040']);
    });
    test('a planned shot shows its text; Edit opens it in a box, which builds nothing, and the words are kept as they leave the box', async () => {
      const { box, to, said, texts } = await open();
      await to('Shots');
      expect(box.querySelector('[data-shot="010"] [data-text]').textContent).toBe('She opens the door.');
      expect(box.querySelector('[data-shot="010"] textarea')).toBeNull();
      expect(box.querySelector('[data-shot="025"] [data-text]')).toBeNull();
      await act(async () => { box.querySelector('[data-shot="010"] [data-edit]').click(); });
      const area = box.querySelector('[data-shot="010"] textarea[data-text]');
      expect(area.value).toBe('She opens the door.');
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      await act(async () => { set.call(area, 'She kicks the door open.'); area.dispatchEvent(new Event('input', { bubbles: true })); });
      await act(async () => { area.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
      expect(said).toEqual([]);
      expect(texts).toEqual([['010', 'She kicks the door open.']]);
      expect(box.querySelector('[data-shot="010"] textarea')).toBeNull();
    });
    test('Clear on a blocked out shot archives its blockouts, and Clear all blockouts archives every one, the shots staying', async () => {
      const { box, to, cleared } = await open();
      await to('Shots');
      await act(async () => { box.querySelector('[data-shot="010"] [data-clear]').click(); });
      expect(box.querySelector('[data-shot="020"] [data-clear]')).toBeNull();
      await act(async () => { box.querySelector('[data-clear-all]').click(); });
      expect(cleared).toEqual([['010'], ['010', '020', '025', '030', '040']]);
    });
    test('shots that only results carry are no breakdown: the breakdown is still offered above them', async () => {
      const { box, to, said } = await open(film, [{ code: '060', title: '', planned: false, sheet: false }], []);
      await to('Shots');
      expect(rowsOf(box)).toEqual([['060', '']]);
      await act(async () => { box.querySelector('[data-break-down]').click(); });
      expect(said).toEqual(['Break down the script']);
    });
    test('a film that is broken down keeps the one button, which asks to break it down again', async () => {
      const { box, to, said } = await open();
      await to('Shots');
      expect(box.querySelector('[data-start-over]')).toBeNull();
      await act(async () => { box.querySelector('[data-break-down]').click(); });
      expect(said).toEqual(['Break down the script again']);
    });
    test('a script with no shots yet offers its breakdown, said to the agent', async () => {
      const { box, to, said } = await open(film, []);
      await to('Shots');
      expect(box.querySelector('[data-shot]')).toBeNull();
      await act(async () => { box.querySelector('button').click(); });
      expect(said).toEqual(['Break down the script']);
    });
  });
  test('a script edited after its shots were made says so', async () => {
    const script = 'EXT. FARM – DAY\nMia runs.';
    const fresh = { ...emptyStudio(), script, shotList: { scriptHash: scriptHash(script) } };
    expect((await mount(<ScriptView studio={fresh} onSave={async () => {}} />)).box.querySelector('[data-stale]')).toBeNull();
    const { box } = await mount(<ScriptView studio={{ ...fresh, script: `${script} Fast.` }} onSave={async () => {}} />);
    expect(box.querySelector('[data-stale]').textContent).toBe('The script changed after its shots were made.');
  });
});

describe('session lines', () => {
  test('every tool the agent calls reads as plain words', () => {
    const internal = ['settle_renders', 'results', 'read_transcript', 'save_transcript', 'merge_film', 'archive', 'forget_media', 'write_screenplay', 'set_script', 'save_blockout', 'save_blockout_video', 'set_plan'];
    const raw = FILM_TOOLS.map((t) => t.name).filter((n) => !internal.includes(n)).filter((n) => stepText({ tool: n, args: {} }) === n);
    expect(raw).toEqual([]);
    expect(stepText({ tool: 'render_blockout', args: { name: 'P3' } })).toBe('Films the blockout P3');
  });
});
