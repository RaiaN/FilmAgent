import { useCallback, useEffect, useRef, useState } from 'react';
import { Dropdown, Input, Menu, Message } from '@arco-design/web-react';
import { IconEdit, IconMenuFold, IconMenuUnfold, IconSettings } from '@arco-design/web-react/icon';
import { C, MONO, STUDIO_CSS } from '../studio/ui';
import { emptyStudio } from '../../utils/film/studio/model';
import { hydrateSkills } from '../../utils/film/skills';
import { deleteFromLibrary, listLibrary } from '../../utils/film/libraryStore';
import { Session } from './Session';
import { Preview } from './Preview';
import { ScriptView } from './ScriptView';
import { EditImage } from './EditImage';
import { EditVideo } from './EditVideo';
import { SceneBoard } from './SceneBoard';

// FILMAGENT: the session on the left drives everything; the right only shows the film and organises
// it, and holds the director's script. The film is the project open in the app, the same one Studio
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
const VIEWS = [['preview', 'Generations'], ['script', 'Script'], ['scene', 'FilmJam']];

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

export default function FilmAgentPlayground({ active = true, project = null }) {
  const id = project?.id || null;
  const [events, setEvents] = useState([]);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState([]);
  // what was archived: results of the film, and Library files it has not taken in
  const [away, setAway] = useState({ archived: [], archivedMedia: [] });
  // the plan the session last opened FilmJam on (a layout it made)
  const [jamPlan, setJamPlan] = useState(null);
  // the chat can be folded away, so the right side takes the whole width; it keeps running
  const [folded, setFolded] = useState(false);
  // the Script tab shows the script, or the film's shots
  const [onShots, setOnShots] = useState(false);
  const [studio, setStudio] = useState(emptyStudio());
  // the film's shots in order, each { code, title, planned, sheet }
  const [shots, setShots] = useState([]);
  const [view, setView] = useState('preview');
  const jamOpen = useRef(false);
  if (view === 'scene') jamOpen.current = true;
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
    return out.results;
  }, [id]);

  // What the tab has read of this film. Another film starts over; leaving the tab only pauses it,
  // so coming back shows the film at once and picks up what changed.
  const seen = useRef({ after: 0, revision: null });
  // The prompt files are read once when the tab mounts: FilmJam's lens words read them without waiting.
  // A read that fails is tried again, and reported, by the first call that needs them.
  useEffect(() => { hydrateSkills().catch(() => {}); }, []);
  useEffect(() => {
    seen.current = { after: 0, revision: null };
    setEvents([]);
    setResults([]);
    setAway({ archived: [], archivedMedia: [] });
    setStudio(emptyStudio());
    setShots([]);
    setBusy(false);
    setLoaded(false);
    setAnswered(null); // workbench ids start over in each film's session
  }, [id]);

  useEffect(() => {
    if (!id || !active) return undefined;
    let live = true;
    let sessionTimer = null;
    let filmTimer = null;
    const followSession = async () => {
      clearTimeout(sessionTimer);
      try {
        const res = await fetch(`/api/film/session?project=${encodeURIComponent(id)}&after=${seen.current.after}`);
        const out = await res.json();
        if (!res.ok) throw new Error(out.error);
        if (!live) return;
        setBusy(out.busy);
        // A new list each poll would draw the whole tab again for nothing.
        setCommands((was) => (JSON.stringify(was) === JSON.stringify(out.commands || []) ? was : out.commands || []));
        if (out.events.length) {
          // The agent opened FilmJam; one asked before this tab caught up stays put.
          const opened = seen.current.after > 0 ? out.events.filter((e) => e.type === 'open_view' && e.view === 'scene') : [];
          if (opened.length) { setView('scene'); const plan = opened[opened.length - 1].plan; if (plan) setJamPlan({ name: plan, at: Date.now() }); }
          seen.current.after = out.events[out.events.length - 1].n + 1;
          setEvents((x) => [...x, ...out.events]);
        }
      } catch (e) { if (live) Message.error({ content: e.message, id: 'film-session' }); }
      if (live) sessionTimer = setTimeout(followSession, SESSION_POLL_MS);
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
  // A shot's text in the director's words: kept as they leave the box.
  const setShotText = (code, text) => {
    setShots((all) => all.map((x) => (x.code === code ? { ...x, text } : x)));
    return inLine(async () => { try { await tool('set_shot_text', { project: id, shot: code, text }); } catch (e) { Message.error({ content: e.message, duration: 8000 }); } finally { await refresh(); } });
  };
  // Clearing a shot's design archives its layouts, every one of them; it comes back from Archived.
  const clearDesigns = (codes) => {
    const plans = results.filter((r) => r.type === 'plan' && codes.includes(r.shot || ''));
    if (!plans.length) return Promise.resolve();
    setResults((rs) => rs.filter((r) => !plans.includes(r)));
    setAway((a) => ({ ...a, archived: [...plans, ...a.archived] }));
    return inLine(async () => { try { await tool('archive', { project: id, archived: true, ids: plans.map((r) => r.id) }); } finally { await refresh(); } });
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
  const open = asked && asked.id !== answered ? asked : null;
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
  const useLibraryItem = async (it) => {
    const out = await tool('use_from_library', { project: id, id: it.id });
    await refresh();
    return out.name;
  };
  // A name in the session opens where that thing lives: a layout in FilmJam, anything else in Generations.
  const show = (name) => {
    if (results.some((r) => r.name === name && r.scene)) { setJamPlan({ name, at: Date.now() }); setView('scene'); return; }
    setFocus({ name, at: Date.now() });
    setView('preview');
  };
  const [kindFocus, setKindFocus] = useState(null);
  const showRunning = () => { setKindFocus({ kind: 'running', at: Date.now() }); setView('preview'); };
  const running = results.filter((r) => r.status === 'running');
  // A new film exists from its first sentence or its script, whichever comes first.
  const saveScript = async (script) => {
    await tool('ensure_project', { project: id, name: project?.title || '' });
    await tool('set_script', { project: id, script });
    await refresh();
  };
  return (
    <div className="studio" style={{ position: 'relative', height: 'calc(100vh - 84px)', background: C.bg, border: '1px solid #000', borderRadius: 14, overflow: 'hidden', color: C.ink, textAlign: 'left' }}>
      <style dangerouslySetInnerHTML={{ __html: STUDIO_CSS }} />
      <div style={{ display: 'grid', gridTemplateColumns: folded ? 'minmax(0, 1fr)' : `minmax(340px, ${SESSION_WIDTH}px) minmax(0, 1fr)`, height: '100%' }}>
        <div style={{ borderRight: `1px solid ${C.line}`, minHeight: 0, display: folded ? 'none' : 'block' }}>
          <Session events={events} busy={busy} say={say} stop={stop} running={running} results={results} commands={commands} library={library} archived={away.archived} archivedMedia={away.archivedMedia} onArchive={archive} onDelete={deleteArchived} onBrowse={loadLibrary} onUseLibrary={useLibraryItem} onShowResult={show} onShowRunning={showRunning} onCancelRunning={cancel} head={<Head project={project} />} />
        </div>
        <div style={{ minHeight: 0, minWidth: 0, display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '10px 16px', borderBottom: `1px solid ${C.line}` }}>
            <span role="button" aria-label={folded ? 'Show the chat' : 'Hide the chat'} aria-pressed={folded} className={`st-stage${folded && busy ? ' st-pulse' : ''}`} onClick={() => setFolded((f) => !f)} style={{ padding: '6px 8px', borderRadius: 9, cursor: 'pointer', fontSize: 16, color: folded && busy ? C.work : C.text, display: 'inline-flex' }}>{folded ? <IconMenuUnfold /> : <IconMenuFold />}</span>
            {VIEWS.map(([k, label]) => (
              // While an edit is open the tabs wait: only Cancel or Use this closes it.
              <span key={k} role="button" aria-disabled={!!workbench} title={workbench ? 'Finish the edit: Use this or Cancel' : undefined} className="st-stage" onClick={() => { if (!workbench) setView(k); }} style={{ padding: '6px 14px', borderRadius: 9, cursor: workbench ? 'not-allowed' : 'pointer', fontSize: 14, fontWeight: 600, color: workbench ? C.muted : view === k ? C.ink : C.text, background: !workbench && view === k ? C.hover : 'transparent', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                {label}{k === 'preview' && running.length > 0 && <span className="st-pulse" style={{ fontFamily: MONO, fontSize: 12.5, color: C.work }}>{running.length}</span>}
              </span>
            ))}
          </div>
          <div style={{ minHeight: 0, minWidth: 0, overflow: 'hidden', display: 'grid' }}>
            {workbench && workbench.type === 'video' && <EditVideo key={open.id} result={workbench} words={open.words} results={results} library={library} onBrowse={loadLibrary} onUseLibrary={useLibraryItem} onCancel={cancelEdit} onUse={useVideoEdit} />}
            {workbench && workbench.type !== 'video' && <EditImage key={open.id} result={workbench} words={open.words} onCancel={cancelEdit} onUse={useEdit} />}
            {!workbench && view === 'script' && <ScriptView key={id || 'none'} studio={studio} onSave={saveScript} loading={!!id && !loaded} results={results} say={ask} show={show} onClear={clearDesigns} onText={setShotText} shots={shots} list={onShots} onList={setOnShots} />}
            {!workbench && view === 'preview' && <Preview results={results} onLabel={onLabel} onEdit={(name) => say(`/edit @${name}`)} onFinal={(name) => say(`Make @${name} final`)} onArchive={(r) => archive({ id: r.id }, true)} shots={shots} focus={focus} kindFocus={kindFocus} loading={!!id && !loaded} />}
            {/* FilmJam stays mounted once opened, so its board and blockout survive a look at another view */}
            {jamOpen.current && <div style={{ display: !workbench && view === 'scene' ? 'grid' : 'none', minHeight: 0, minWidth: 0 }}><SceneBoard key={id || 'none'} project={id} plans={results.filter((r) => r.scene)} results={results} library={library} onBrowse={loadLibrary} onUseLibrary={useLibraryItem} say={ask} tool={tool} open={jamPlan} active={!workbench && view === 'scene'} /></div>}
          </div>
        </div>
      </div>
    </div>
  );
}
