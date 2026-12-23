import { useCallback, useEffect, useRef, useState } from 'react';
import { Dropdown, Input, Menu, Message } from '@arco-design/web-react';
import { IconEdit, IconMenuFold, IconMenuUnfold, IconSettings } from '@arco-design/web-react/icon';
import { C, MONO, STUDIO_CSS } from '../studio/ui';
import { emptyStudio } from '../../utils/film/studio/model';
import { phaseOf, planEffects, platesOf } from '../../utils/film/plan/plan';
import { hydrateSkills } from '../../utils/film/skills';
import { deleteFromLibrary, listLibrary } from '../../utils/film/libraryStore';
import { UpdateNotice } from './UpdateNotice';
import { Session } from './Session';
import { Preview } from './Preview';
import { AgentRail } from './teaser/AgentRail';
import { TeaserView } from './teaser/TeaserView';
import { useTeaser } from './teaser/useTeaser';
import { EditImage } from './EditImage';
import { EditVideo } from './EditVideo';
import { FilmBlock } from './FilmBlock';
import { Steps } from './Steps';

// FILMAGENT: the session on the left drives everything; the right only shows the film and organises
// it, and holds the director's script and the teaser cut from it. The film is the project open in the app, the same one Studio
// shows, and a new project starts with its first sentence.

const postJson = async (path, body) => {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error || `${path} answered ${res.status}`);
  return out;
};
const tool = (name, args) => postJson('/api/film/tools', { tool: name, args });

const SESSION_POLL_MS = 700;
const FILM_POLL_MS = 1500;
const SESSION_WIDTH = 460;
const RAIL_WIDTH = 360;
const NARROW = '(max-width: 767px)';
const VIEWS = [['preview', 'Generations'], ['concept', 'Concept'], ['filmblock', 'FilmBlock']];

// A result as a label change leaves it: its name, its tags, its shot.
export const labelled = (r, { label, add_tags: add = [], remove_tags: remove = [], shot }) => ({
  ...r,
  ...(label !== undefined ? { label } : {}),
  ...(shot !== undefined ? { shot } : {}),
  tags: [...new Set([...(r.tags || []), ...add])].filter((t) => !remove.includes(t)),
});

// The film's title, click to rename, and the same project menu Studio has.
const Head = ({ project }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const title = String(project?.title || '');
  const commit = () => {
    setEditing(false);
    const next = draft.trim();
    if (next && next !== title) project.rename(next);
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
      {editing
        ? <span style={{ flex: 1, minWidth: 0 }}><Input aria-label="Film name" autoFocus value={draft} onChange={setDraft} onBlur={commit} onPressEnter={commit} /></span>
        : (
          <span style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
            <span role="button" title="Rename" onClick={() => { setDraft(title); setEditing(true); }} style={{ minWidth: 0, fontSize: 15, fontWeight: 700, color: C.ink, cursor: 'text', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title || 'Untitled'}</span>
            <span role="button" aria-label="Rename the film" title="Rename" className="st-ghost" onClick={() => { setDraft(title); setEditing(true); }} style={{ display: 'inline-flex', flex: '0 0 auto', fontSize: 14, color: C.muted, cursor: 'pointer' }}><IconEdit /></span>
          </span>
        )}
      <span role="button" className="st-ghost" onClick={() => project?.openCloud()} style={{ fontSize: 13, color: C.text, cursor: 'pointer', flex: '0 0 auto', textDecoration: 'underline' }}>Open</span>
      <span role="button" className="st-ghost" onClick={() => project?.newProject()} style={{ fontSize: 13, color: C.text, cursor: 'pointer', flex: '0 0 auto', textDecoration: 'underline' }}>New</span>
      <Dropdown trigger="click" position="br" getPopupContainer={(node) => node.closest(".studio") || document.body} droplist={(
        <Menu onClickMenuItem={(key) => project?.[key]()} style={{ minWidth: 200 }}>
          <Menu.Item key="openSettings">Project settings…</Menu.Item>
          <Menu.Item key="openSkills">Skills and prompts…</Menu.Item>
        </Menu>
      )}>
        <span role="button" aria-label="Settings" title="Settings" className="st-ghost" style={{ display: 'inline-flex', fontSize: 16, color: C.text, cursor: 'pointer', flex: '0 0 auto' }}><IconSettings /></span>
      </Dropdown>
    </div>
  );
};

// Whether the window is a phone's.
const useNarrow = () => {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia?.(NARROW);
    if (!m) return undefined;
    const follow = () => setNarrow(m.matches);
    follow();
    m.addEventListener?.('change', follow);
    return () => m.removeEventListener?.('change', follow);
  }, []);
  return narrow;
};

export default function FilmAgentPlayground({ active = true, project = null }) {
  const id = project?.id || null;
  const [events, setEvents] = useState([]);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState([]);
  // what was archived: results of the film, and Library files it has not taken in
  const [away, setAway] = useState({ archived: [], archivedMedia: [] });
  // the blockout last asked for: the one the agent built, or a name pressed in the chat
  const [blockout, setBlockout] = useState(null);
  // the chat can be folded away, so the right side takes the whole width; it keeps running
  const [folded, setFolded] = useState(false);
  const [studio, setStudio] = useState(emptyStudio());
  // the film's shots in order, each { code, title, planned, sheet }
  const [shots, setShots] = useState([]);
  const [plan, setPlan] = useState(null);
  const [view, setView] = useState('preview');
  const blockOpen = useRef(false);
  const [focus, setFocus] = useState(null);
  const [commands, setCommands] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [answered, setAnswered] = useState(null);
  const nudge = useRef(() => {});

  const refresh = useCallback(async () => {
    const out = await tool('results', { project: id });
    setResults(out.results);
    setAway({ archived: out.archived || [], archivedMedia: out.archived_media || [] });
    setStudio(out.studio);
    setShots(out.shots || []);
    setPlan(out.plan || null);
    return out.results;
  }, [id]);

  // What the tab has read of this film. Another film starts over; leaving the tab only pauses it,
  // so coming back shows the film at once and picks up what changed.
  const seen = useRef({ after: 0, revision: null });
  // The prompt files are read once when the tab mounts, so the first call that needs them has them.
  // A read that fails is tried again, and reported, by the first call that needs them.
  useEffect(() => { hydrateSkills().catch(() => {}); }, []);
  useEffect(() => {
    seen.current = { after: 0, revision: null };
    setEvents([]);
    setResults([]);
    setAway({ archived: [], archivedMedia: [] });
    setStudio(emptyStudio());
    setShots([]);
    setPlan(null);
    setBusy(false);
    setLoaded(false);
    setAnswered(null); // workbench ids start over in each film's session
  }, [id]);

  useEffect(() => {
    if (!id || !active) return undefined;
    let live = true;
    let sessionTimer = null;
    let filmTimer = null;
    // A message asks at once, often while an earlier ask is still out: only the last one's answer counts,
    // or both would add the same words.
    let asked = 0;
    const followSession = async () => {
      clearTimeout(sessionTimer);
      asked += 1;
      const mine = asked;
      const current = () => live && mine === asked;
      try {
        const res = await fetch(`/api/film/session?project=${encodeURIComponent(id)}&after=${seen.current.after}`);
        const out = await res.json();
        if (!current()) return;
        if (!res.ok) throw new Error(out.error);
        setBusy(out.busy);
        // A new list each poll would draw the whole tab again for nothing.
        setCommands((was) => (JSON.stringify(was) === JSON.stringify(out.commands || []) ? was : out.commands || []));
        if (out.events.length) {
          // The agent built a blockout; one built before this tab caught up stays put.
          const opened = seen.current.after > 0 ? out.events.filter((e) => e.type === 'open_view' && e.view === 'filmblock') : [];
          if (opened.length) { setView('filmblock'); setBlockout({ name: opened[opened.length - 1].plan, at: Date.now() }); }
          seen.current.after = out.events[out.events.length - 1].n + 1;
          setEvents((x) => [...x, ...out.events]);
        }
      } catch (e) { if (current()) Message.error({ content: e.message, id: 'film-session' }); }
      if (current()) sessionTimer = setTimeout(followSession, SESSION_POLL_MS);
    };
    // Whoever changed the film, the agent or Studio, shows here.
    const followFilm = async () => {
      try {
        const moved = await (await fetch(`/api/film/cloud?action=studio&only=revision&id=${encodeURIComponent(id)}${seen.current.revision ? `&since=${encodeURIComponent(seen.current.revision)}` : ''}`)).json();
        if (live && !moved.same && moved.revision) {
          seen.current.revision = moved.revision;
          await refresh();
        }
        if (live) setLoaded(true);
      } catch (e) { if (live) Message.error({ content: e.message, id: 'film-session' }); }
      if (live) filmTimer = setTimeout(followFilm, FILM_POLL_MS);
    };
    nudge.current = followSession;
    followSession();
    followFilm();
    return () => { live = false; nudge.current = () => {}; clearTimeout(sessionTimer); clearTimeout(filmTimer); };
  }, [id, refresh, active]);

  const say = async (text, attachments) => {
    setBusy(true);
    await postJson('/api/film/session', { action: 'say', project: id, name: project?.title || '', text, attachments });
    nudge.current();
  };
  // a control on the right side that asks in the chat brings the chat back into sight
  const ask = (text) => { setFolded(false); return say(text); };
  const stop = () => postJson('/api/film/session', { action: 'stop', project: id }).catch((e) => Message.error(e.message));
  const [library, setLibrary] = useState([]);
  const loadLibrary = () => { if (id) listLibrary(id).then(setLibrary); };
  // a name, a tag or a shot shows at once; the film's own answer follows
  const onLabel = (name, change) => {
    setResults((rs) => rs.map((r) => (r.name === name ? labelled(r, change) : r)));
    if (change.shot) setShots((all) => (all.some((x) => x.code === change.shot) ? all : [...all, { code: change.shot, title: '', planned: false, sheet: false }].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))));
    return tool('label', { project: id, names: [name], ...change }).catch((e) => Message.error(e.message)).then(refresh).catch((e) => Message.error(e.message));
  };
  const cancel = (name) => tool('cancel', { project: id, names: [name] }).then(refresh).catch((e) => Message.error(e.message));
  // one change to the film at a time, in the order they were asked for
  const line = useRef(Promise.resolve());
  const inLine = (job) => { const done = line.current.then(job); line.current = done.catch(() => {}); return done; };
  // Archiving takes something out of every list but Archived; from there it comes back, or is deleted
  // for good: out of the film, the Library and storage. A file another result still uses stays.
  const archive = async (it, on) => {
    // the tile moves at once; the film's own answer follows
    if (it.fromLibrary) setAway((a) => ({ ...a, archivedMedia: on ? [...a.archivedMedia, it.file] : a.archivedMedia.filter((u) => u !== it.file) }));
    else {
      const row = [...results, ...away.archived].find((r) => r.id === it.id);
      if (row) {
        setResults((rs) => (on ? rs.filter((r) => r.id !== it.id) : [row, ...rs]));
        setAway((a) => ({ ...a, archived: on ? [row, ...a.archived] : a.archived.filter((r) => r.id !== it.id) }));
      }
    }
    await inLine(async () => {
      try { await tool('archive', { project: id, archived: on, ...(it.fromLibrary ? { urls: [it.file] } : { ids: [it.id] }) }); } finally { await refresh(); }
    });
  };
  const deleteArchived = (it) => inLine(async () => {
    const files = it.fromLibrary ? [it.file] : (await tool('forget_media', { project: id, ids: [it.id] })).files;
    const reports = [];
    for (const url of files) {
      // eslint-disable-next-line no-await-in-loop
      const { report } = await deleteFromLibrary({ ...(it.fromLibrary ? { id: it.id, assetId: it.assetId } : {}), url, project: id });
      reports.push(report?.tos, report?.asset);
    }
    if (it.fromLibrary) {
      await tool('forget_media', { project: id, url: it.file });
      await tool('archive', { project: id, urls: [it.file], archived: false });
    }
    await refresh();
    loadLibrary();
    const failed = reports.filter((r) => /failed/.test(String(r)));
    if (failed.length) Message.error({ content: `Removed from the film, but not fully deleted from storage: ${failed.join('; ')}`, duration: 8000 });
  });
  // A workbench the agent is waiting on takes over the right side until you use it or cancel; the
  // session does the work.
  const done = new Set(events.filter((e) => e.type === 'workbench_done').map((e) => e.id));
  const asked = [...events].reverse().find((e) => e.type === 'workbench' && !done.has(e.id));
  const waitingOn = asked && asked.id !== answered ? asked : null;
  // A clip of a blockout is rendered by FilmBlock on its own; an edit takes the right side over.
  // A plan's step can ask for one too: it says so on the step.
  const filming = plan?.going ? plan.steps.find((x) => x.state === 'running' && x.clip && !x.clipError) : null;
  const toFilm = filming ? { id: `${filming.key}:${filming.clip.at}`, name: filming.clip.name, camera: filming.clip.camera, step: filming.key } : null;
  const render = waitingOn?.kind === 'blockout' ? waitingOn : toFilm;
  const open = waitingOn?.kind === 'blockout' ? null : waitingOn;
  if (view === 'filmblock' || render) blockOpen.current = true;
  const workbench = open ? results.find((r) => r.name === open.name) || null : null;
  const answer = async (fields) => {
    await postJson('/api/film/session', { action: 'answer', project: id, id: open.id, ...fields });
    setAnswered(open.id);
    setView('preview');
    nudge.current();
  };
  // The picture a workbench was asked for can be gone from the film by the time it opens. The film
  // is read once more; still missing, the request ends with the reason, so nothing waits unseen.
  const checked = useRef(null);
  useEffect(() => {
    if (!open || workbench || !loaded || checked.current === open.id) return;
    checked.current = open.id;
    refresh().then((now) => {
      if (now.some((r) => r.name === open.name)) return;
      const reason = `${open.name} is not in the film any more.`;
      Message.error({ content: `Edit Image: ${reason}`, duration: 6000 });
      return postJson('/api/film/session', { action: 'answer', project: id, id: open.id, cancelled: true, reason }).then(() => { setAnswered(open.id); nudge.current(); });
    }).catch((e) => Message.error(e.message));
  }, [open, workbench, loaded, refresh, id]);
  const useEdit = ({ words, marked }) => answer({ words, marked, name: workbench.name, mention: workbench.mention || workbench.name });
  const useVideoEdit = ({ marks, map }) => answer({ kind: 'video', marks, map, name: workbench.name, mention: workbench.mention || workbench.name });
  const cancelEdit = () => answer({ cancelled: true }).catch((e) => Message.error(e.message));
  const planned = useRef(null);
  planned.current = plan;
  const onRendered = useCallback(async (askedId, out) => {
    try {
      const step = planned.current?.steps.find((x) => askedId.startsWith(`${x.key}:`));
      if (step) {
        // the clip carries its step's key, so only a failure is left to say
        if (out.error) await tool('set_plan', { project: id, step: step.n, error: out.error });
        return;
      }
      await postJson('/api/film/session', { action: 'answer', project: id, id: askedId, kind: 'blockout', ...out });
      setAnswered(askedId);
      nudge.current();
    } catch (e) { Message.error(e.message); }
  }, [id]);
  const useLibraryItem = async (it) => {
    const out = await tool('use_from_library', { project: id, id: it.id });
    await refresh();
    return out.name;
  };
  // A name in the session opens where that thing lives: a blockout in FilmBlock, anything else in Generations.
  const show = (name) => {
    if (results.some((r) => r.name === name && r.form)) { setBlockout({ name, at: Date.now() }); setView('filmblock'); return; }
    setFocus({ name, at: Date.now() });
    setView('preview');
  };
  // What the director does to the plan: it shows at once, and the film's own answer follows.
  const onPlan = (action, fields = {}) => {
    if (action === 'switch') setPlan((p) => ({ ...p, steps: p.steps.map((x) => (x.n === fields.step ? { ...x, on: fields.on, state: 'waiting' } : x)) }));
    if (action === 'stop') setPlan((p) => ({ ...p, going: false }));
    if (action === 'run') setPlan((p) => ({ ...p, going: true, steps: p.steps.map((x) => (x.n === fields.step ? { ...x, state: 'done', picked: fields.picked || x.results } : x)) }));
    return inLine(async () => {
      try { await tool(action === 'close' ? 'set_plan' : 'plan', { project: id, ...(action === 'close' ? { close: true } : { action, ...fields }) }); } catch (e) { Message.error({ content: e.message, duration: 8000 }); } finally { await refresh(); }
    });
  };
  // The agent is at work while it answers and while its steps run: one Stop ends both.
  const planPhase = plan ? phaseOf(plan, planEffects(plan, platesOf(studio))) : '';
  const atWork = busy || planPhase === 'running';
  const [kindFocus, setKindFocus] = useState(null);
  const showRunning = () => { setKindFocus({ kind: 'running', at: Date.now() }); setView('preview'); };
  const running = results.filter((r) => r.status === 'running');
  // A new film exists from its first sentence or its script, whichever comes first.
  const saveScript = async (script) => {
    await tool('ensure_project', { project: id, name: project?.title || '' });
    await tool('set_script', { project: id, script });
    await refresh();
  };
  // What the film is made in and its look, as the director sets them on the script page.
  const saveLook = async (look) => {
    await tool('ensure_project', { project: id, name: project?.title || '' });
    await tool('set_look', { project: id, ...look });
    await refresh();
  };
  // each name in Cast & World with the picture picked for it
  const plates = Object.fromEntries(studio.elements.filter((e) => !e.viewOf).map((e) => [e.name, e.versions?.find((v) => v.id === e.picked)]).filter(([, v]) => v?.cacheUrl || v?.url).map(([name, v]) => [name, v.cacheUrl || v.url]));
  // what the director took from the teaser is in the film from then on
  const useOfTeaser = async (chosen) => { await tool('use_teaser', { project: id, ...chosen }); await refresh(); };
  const places = studio.elements.filter((e) => e.kind === 'location' && plates[e.name]).map((e) => e.name);
  const teaser = useTeaser({ id, saved: studio.teaser, loaded, saveScript, use: useOfTeaser, plates, places, save: (film, kept) => tool('save_teaser', { project: film, teaser: kept }) });
  const narrow = useNarrow();
  // In the edit bay the reel's own Agent takes the chat's place; the chat goes on underneath.
  const editing = view === 'concept' && !workbench && !!teaser.bay.reel;
  const aside = !folded && !(narrow && view === 'concept');
  return (
    <div className="studio" style={{ position: 'relative', height: 'calc(100vh - 84px)', background: C.bg, border: '1px solid #000', borderRadius: 14, overflow: 'hidden', color: C.ink, textAlign: 'left' }}>
      <style dangerouslySetInnerHTML={{ __html: STUDIO_CSS }} />
      <div style={{ display: 'grid', gridTemplateColumns: !aside ? 'minmax(0, 1fr)' : editing ? `${RAIL_WIDTH}px minmax(0, 1fr)` : `minmax(340px, ${SESSION_WIDTH}px) minmax(0, 1fr)`, height: '100%' }}>
        <div style={{ borderRight: `1px solid ${C.line}`, minHeight: 0, display: aside && !editing ? 'block' : 'none' }}>
          <Session events={events} busy={busy} say={say} canStop={atWork} stop={() => { if (planPhase === 'running') onPlan('stop'); if (busy) stop(); }} steps={plan && <Steps plan={plan} plates={platesOf(studio)} results={results} onPlan={onPlan} show={show} shots={shots} />} running={running.filter((r) => !plan?.steps.some((x) => x.key === r.step))} results={results} commands={commands} library={library} archived={away.archived} archivedMedia={away.archivedMedia} onArchive={archive} onDelete={deleteArchived} onBrowse={loadLibrary} onUseLibrary={useLibraryItem} onShowResult={show} onShowRunning={showRunning} onCancelRunning={cancel} head={<Head project={project} />} />
        </div>
        {aside && editing && <div style={{ borderRight: `1px solid ${C.line}`, minHeight: 0 }}><AgentRail teaser={teaser} head={<Head project={project} />} /></div>}
        <div style={{ minHeight: 0, minWidth: 0, display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '10px 16px', borderBottom: `1px solid ${C.line}` }}>
            <span role="button" aria-label={folded ? 'Show the chat' : 'Hide the chat'} aria-pressed={folded} className={`st-stage${folded && atWork ? ' st-pulse' : ''}`} onClick={() => setFolded((f) => !f)} style={{ padding: '6px 8px', borderRadius: 9, cursor: 'pointer', fontSize: 16, color: folded && atWork ? C.work : folded && planPhase === 'review' ? C.accent : C.text, display: 'inline-flex' }}>{folded ? <IconMenuUnfold /> : <IconMenuFold />}</span>
            {VIEWS.map(([k, label]) => (
              // While an edit is open the tabs wait: only Cancel or Use this closes it.
              <span key={k} role="button" aria-disabled={!!workbench} title={workbench ? 'Finish the edit: Use this or Cancel' : undefined} className="st-stage" onClick={() => { if (!workbench) setView(k); }} style={{ padding: '6px 14px', borderRadius: 9, cursor: workbench ? 'not-allowed' : 'pointer', fontSize: 14, fontWeight: 600, color: workbench ? C.muted : view === k ? C.ink : C.text, background: !workbench && view === k ? C.hover : 'transparent', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                {label}{k === 'preview' && running.length > 0 && <span className="st-pulse" style={{ fontFamily: MONO, fontSize: 12.5, color: C.work }}>{running.length}</span>}
              </span>
            ))}
            <UpdateNotice color={C.work} />
          </div>
          <div style={{ minHeight: 0, minWidth: 0, overflow: 'hidden', display: 'grid' }}>
            {workbench && workbench.type === 'video' && <EditVideo key={open.id} result={workbench} words={open.words} results={results} library={library} onBrowse={loadLibrary} onUseLibrary={useLibraryItem} onCancel={cancelEdit} onUse={useVideoEdit} />}
            {workbench && workbench.type !== 'video' && <EditImage key={open.id} result={workbench} words={open.words} onCancel={cancelEdit} onUse={useEdit} />}
            {!workbench && view === 'concept' && <TeaserView key={id || 'none'} teaser={teaser} title={project?.title || ''} film={studio} onLook={saveLook} kept={String(studio.script || '')} onSave={saveScript} loading={!!id && !loaded} narrow={narrow} head={<Head project={project} />} />}
            {!workbench && view === 'preview' && <Preview results={results} onLabel={onLabel} onEdit={(name) => say(`/edit @${name}`)} onFinal={(name) => say(`Make @${name} final`)} onArchive={(r) => archive({ id: r.id }, true)} shots={shots} focus={focus} kindFocus={kindFocus} loading={!!id && !loaded} />}
            {/* FilmBlock stays mounted once opened, so its scene survives a look at another view */}
            {blockOpen.current && <div style={{ display: !workbench && view === 'filmblock' ? 'grid' : 'none', minHeight: 0, minWidth: 0 }}><FilmBlock key={id || 'none'} project={id} blockouts={results.filter((r) => r.form)} shots={shots} results={results} library={library} onBrowse={loadLibrary} onUseLibrary={useLibraryItem} say={ask} show={show} tool={tool} ensure={() => tool('ensure_project', { project: id, name: project?.title || '' })} open={blockout} render={render} onRendered={onRendered} /></div>}
          </div>
        </div>
      </div>
    </div>
  );
}
