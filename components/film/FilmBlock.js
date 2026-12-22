import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Dropdown, Menu, Message, Select } from '@arco-design/web-react';
import { C, MONO } from '../studio/ui';
import { createBrowserClient } from '../../utils/film/core/client';
import { getModel, getRuntime } from '../../utils/film/suiteConfig';
import { promptStep } from '../../utils/film/skills';
import { uid } from '../../utils/film/studio/model';
import { CLIP_LOOKS, FPS, clipFrames, emptyScene, referenceOf } from '../../utils/film/filmblock/film';
import { packScene, unpackScene } from '../../utils/film/filmblock/files';
import { PickDrawer, RefList, matchMentions, resultOf, wordOf } from './RefPicker';

// FILMBLOCK: a shot's blockout in 3D. The editor runs in a frame of its own (pages/filmblock.js); this
// is everything around it: which blockout is open, keeping it in the film as it changes, the film's
// references for its agent, and its camera rendered to a clip a take can be made from.

const PICKABLE = ['image', 'video'];
const NEW_SECONDS = 5;
const post = async (path, body) => {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error || `${path} answered ${res.status}`);
  return out;
};
const read = async (url) => { const res = await fetch(url); if (!res.ok) throw new Error('A file of this blockout could not be read.'); return res; };
const base64 = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = () => reject(new Error('A model of this blockout could not be read.')); r.readAsDataURL(blob); });
const FILES = { getText: async (url) => (await read(url)).text(), getBase64: async (url) => base64(await (await read(url)).blob()) };

const usable = (r) => PICKABLE.includes(r.type) && !['running', 'failed', 'rejected'].includes(r.status);

// `open` is the blockout asked for, { name, at }. `render` is a clip the agent asked for,
// { id, name, camera, step }: `onRendered(id, { made } | { error })` answers it. `step` is the plan's
// step it is for, when a plan asked.
export const FilmBlock = ({ project, blockouts, shots = [], results = [], library = [], onBrowse, onUseLibrary, say, show, tool, ensure, open = null, render = null, onRendered = () => {} }) => {
  const [editor, setEditor] = useState(null);
  const [now, setNow] = useState({ session: '', name: '', shot: '' }); // the scene in the editor
  const [mention, setMention] = useState(null);
  const [picking, setPicking] = useState(null);
  const [filming, setFilming] = useState('');
  const [clip, setClip] = useState('');
  const frame = useRef(null);
  const latest = useRef({});
  latest.current = { project, blockouts, results, now, mention, tool, ensure };
  // The blockout each opened scene is kept as, by the editor's name for that scene.
  const kept = useRef(new Map());
  const stored = useRef(new Map());
  const shown = useRef('');

  const put = async (dataUrl) => {
    if (!stored.current.has(dataUrl)) stored.current.set(dataUrl, post('/api/film/media', { url: dataUrl }).then((x) => x.url));
    try { return await stored.current.get(dataUrl); } catch (e) { stored.current.delete(dataUrl); throw e; }
  };
  const save = async ({ session, scene }, pictures) => {
    const at = kept.current.get(session);
    const [form, frames] = await Promise.all([packScene(scene, put), Promise.all(pictures.map(async ({ data, ...p }) => ({ ...p, url: await put(data) })))]);
    await latest.current.ensure();
    const out = await latest.current.tool('save_blockout', { project: latest.current.project, scene: form, frames, ...(at.name ? { name: at.name } : {}), ...(!at.name && at.shot ? { shot: at.shot } : {}) });
    Object.assign(at, out);
    setNow((x) => (x.session === session ? { session, ...out } : x));
  };

  const options = mention ? matchMentions(results.filter(usable), mention.query) : [];
  const lit = Math.min(mention?.active || 0, Math.max(0, options.length - 1));
  latest.current.options = options;
  latest.current.lit = lit;
  // What the editor needs of the film, set on its frame before the page in it loads.
  const host = useRef(null);
  if (!host.current) {
    const client = createBrowserClient();
    const found = async (word) => resultOf(latest.current.results, word) || resultOf((await latest.current.tool('results', { project: latest.current.project })).results, word);
    host.current = {
      // An editor that starts again, its page having loaded again, goes back to the blockout it showed.
      ready: (api) => { shown.current = latest.current.now.name; latest.current.now = { session: '', name: '', shot: '' }; setNow(latest.current.now); setEditor(api); },
      save,
      words: (step, slots) => promptStep('filmblock', step, slots),
      ask: async ({ system, prompt, images }) => (await client.reason({ prompt, systemPrompt: system, images, modelId: getModel('reasoner'), reasoningEffort: getRuntime().reasoningEffort })).content,
      pickReference: (onPick) => setPicking({ onPick }),
      reference: async (word) => {
        const r = await found(word);
        if (!r) throw new Error(`Nothing in this film is called @${word}.`);
        if (!usable(r)) throw new Error(`${r.name} is not a finished picture or video.`);
        return referenceOf({ name: r.name, type: r.type, url: r.url, poster: r.poster, seconds: r.seconds }, (q) => client.extractFrames(q));
      },
      refsIn: (note) => [...new Set([...note.matchAll(/(?:^|\s)@([\p{L}\p{N}_-]+)/gu)].map(([, word]) => (resultOf(latest.current.results, word)?.name || word)))],
      mention: (x) => setMention(x ? { ...x, active: 0 } : null),
      mentionKey: (key) => {
        const { options: list, lit: at, mention: m } = latest.current;
        if (key === 'Escape') { setMention(null); return true; }
        if (!m || !list.length) return false;
        if (key === 'ArrowDown' || key === 'ArrowUp') setMention({ ...m, active: (at + (key === 'ArrowDown' ? 1 : list.length - 1)) % list.length });
        else m.choose(list[at].name);
        return true;
      },
    };
  }

  // Opening one thing at a time, in the order asked.
  const line = useRef(Promise.resolve());
  const inLine = useCallback((job) => { const done = line.current.then(job); line.current = done.catch(() => {}); return done; }, []);
  const start = useCallback(async (scene, at) => {
    const session = uid('fb-');
    kept.current.set(session, { ...at });
    await editor.open(scene, session);
    setNow({ session, ...at });
    setClip('');
  }, [editor]);
  const openBlockout = useCallback(async (name) => {
    if (latest.current.now.name === name) return;
    const list = latest.current.blockouts;
    const r = list.find((x) => x.name === name) || (await latest.current.tool('results', { project: latest.current.project })).results.find((x) => x.name === name && x.form);
    if (!r) throw new Error(`${name} is not a blockout of this film.`);
    await start(await unpackScene(r.form, FILES), { name: r.name, shot: r.shot || '' });
    latest.current.now = { name: r.name, shot: r.shot || '' };
    if (!r.frames?.length && editor.pictures().length) await editor.save();
  }, [editor, start]);
  const openNew = (shot) => inLine(() => {
    const sh = shots.find((x) => x.code === shot);
    return start(emptyScene(sh?.title || '', sh?.seconds || NEW_SECONDS), { name: '', shot });
  }).catch((e) => Message.error(e.message));

  // The first scene shown is the one asked for, else the newest blockout.
  const newest = blockouts[0]?.name || '';
  useEffect(() => {
    if (!editor) return;
    const name = shown.current || open?.name || (latest.current.now.session ? '' : newest);
    shown.current = '';
    if (name) inLine(() => openBlockout(name)).catch((e) => Message.error(e.message));
    else if (!latest.current.now.session) inLine(() => start(emptyScene('', NEW_SECONDS), { name: '', shot: '' })).catch((e) => Message.error(e.message));
  }, [editor, open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving the tab keeps what is unsaved.
  useEffect(() => () => { editor?.flush().catch(() => {}); }, [editor]);

  const film = useCallback(async (cameraName = '', step = '') => {
    const scene = editor.scene();
    const cams = scene.objects.filter((o) => o.kind === 'Camera');
    // With no camera named the clip cuts as the blockout does.
    const cam = cameraName ? cams.find((o) => o.name.toLowerCase() === cameraName.toLowerCase()) : cams.find((o) => o.id === scene.camera);
    if (!cam) throw new Error(cameraName ? `There is no camera called ${cameraName}. Cameras: ${cams.map((o) => o.name).join(', ') || 'none'}.` : 'The blockout has no camera yet.');
    const look = editor.look();
    if (!CLIP_LOOKS[look]) throw new Error('A blockout video is rendered in Lit, Depth, Base color or Clay. Choose one under Shading.');
    setFilming('Saving');
    try {
      await editor.flush();
      if (!latest.current.now.name && !kept.current.get(latest.current.now.session)?.name) await editor.save();
      const { name } = kept.current.get(latest.current.now.session);
      const times = clipFrames(scene);
      const frames = [];
      for await (const url of editor.frames(cameraName ? cam.id : null, times)) { frames.push(url); if (frames.length % 8 === 0) setFilming(`${Math.round((frames.length / times.length) * 100)}%`); }
      setFilming('Encoding');
      const { url, seconds } = await post('/api/film/blockout-video', { frames, fps: FPS });
      const made = await latest.current.tool('save_blockout_video', { project: latest.current.project, name, url, seconds, look, ...(cameraName ? { camera: cam.name } : {}), ...(step ? { step } : {}) });
      setClip(made.name);
      return made;
    } finally { setFilming(''); }
  }, [editor]);

  const answered = useRef('');
  useEffect(() => {
    if (!editor || !render || answered.current === render.id) return;
    answered.current = render.id;
    inLine(async () => { await openBlockout(render.name); return film(render.camera, render.step); })
      .then((made) => onRendered(render.id, { made }), (e) => onRendered(render.id, { error: e.message }));
  }, [editor, render, film, openBlockout, inLine, onRendered]);

  const at = mention && frame.current ? frame.current.getBoundingClientRect() : null;
  const title = (code) => shots.find((x) => x.code === code)?.title || '';
  const labelOf = (r) => [r.shot && `Shot ${r.shot}`, title(r.shot) || r.label, r.name].filter(Boolean).join(' · ');
  const picks = useMemo(() => [...blockouts].sort((a, b) => String(a.shot).localeCompare(String(b.shot), undefined, { numeric: true }) || (b.at || 0) - (a.at || 0)), [blockouts]);
  const shot = shots.find((x) => x.code === now.shot);
  const inStudio = (node) => node.closest('.studio') || document.body;
  return (
    <div style={{ display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', minHeight: 0, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 16px', borderBottom: `1px solid ${C.line}`, minWidth: 0 }}>
        <Select aria-label="Blockout" value={now.name || 'new'} disabled={!editor} onChange={(name) => inLine(() => openBlockout(name)).catch((e) => Message.error(e.message))} getPopupContainer={inStudio} style={{ width: 340, flex: '0 1 auto', minWidth: 0 }}>
          {!now.name && <Select.Option value="new">{now.shot ? `Shot ${now.shot} · new blockout` : 'New blockout'}</Select.Option>}
          {picks.map((r) => <Select.Option key={r.name} value={r.name}>{labelOf(r)}</Select.Option>)}
        </Select>
        <Dropdown trigger="click" position="bl" getPopupContainer={inStudio} disabled={!editor} droplist={(
          <Menu onClickMenuItem={(key) => { openNew(key === 'next' ? '' : key); }} style={{ minWidth: 220, maxHeight: 360, overflow: 'auto' }}>
            {shots.map((x) => <Menu.Item key={x.code}>{[`Shot ${x.code}`, x.title].filter(Boolean).join(' · ')}</Menu.Item>)}
            <Menu.Item key="next">Next shot</Menu.Item>
          </Menu>
        )}>
          <Button disabled={!editor}>New</Button>
        </Dropdown>
        {!now.name && shot?.planned && <Button disabled={!editor} onClick={() => say(`Block out shot ${shot.code}`)}>Build from the shot&apos;s text</Button>}
        <span style={{ flex: 1 }} />
        {clip && !filming && <span role="button" onClick={() => show(clip)} style={{ fontSize: 13, color: C.text, cursor: 'pointer', textDecoration: 'underline' }}>Open <b style={{ fontFamily: MONO, color: C.accent }}>{clip}</b></span>}
        <Button disabled={!editor || !!filming} loading={!!filming} title="Renders the blockout as its Shading shows it: coloured, grey or depth" onClick={() => inLine(() => film()).catch((e) => Message.error({ content: e.message, duration: 8000 }))}>{filming || 'Blockout video'}</Button>
        <Button type="primary" disabled={!now.name || !!filming} title="Asks in the chat for a draft take made from this blockout" onClick={() => say(`Make a draft take from @${now.name}`)}>Draft take</Button>
      </div>
      <iframe ref={(el) => { frame.current = el; if (el) el.filmblock = host.current; }} src="/filmblock" title="FilmBlock" style={{ width: '100%', height: '100%', border: 0, display: 'block', background: C.bg }} />
      {mention && at && (
        <div style={{ position: 'fixed', left: Math.max(8, Math.min(at.left + mention.left, window.innerWidth - 388)), bottom: window.innerHeight - at.top - mention.top + 6, width: 380, padding: 5, borderRadius: 12, background: C.raised, border: `1px solid ${C.lineHi}`, boxShadow: '0 12px 30px rgba(0,0,0,0.45)', zIndex: 1000 }}>
          <RefList options={options} active={lit} onActive={(i) => setMention((m) => (m ? { ...m, active: i } : m))} onChoose={(r) => mention.choose(r.name)} onBrowse={() => { const { choose } = mention; setMention(null); onBrowse(); setPicking({ onPick: choose }); }} empty={results.some(usable) ? 'Nothing matches.' : 'Nothing to pick in this film yet.'} />
        </div>
      )}
      {picking && <PickDrawer results={results} library={library} kinds={PICKABLE} onPick={(word) => picking.onPick(resultOf(latest.current.results, word)?.name || word)} onUseLibrary={onUseLibrary} onClose={() => setPicking(null)} />}
    </div>
  );
};
