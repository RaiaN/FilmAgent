import { useEffect, useRef, useState } from 'react';
import { Input } from '@arco-design/web-react';
import { IconClose, IconLoading, IconSound } from '@arco-design/web-react/icon';
import { C, MONO, thumbOf as sized } from '../studio/ui';
import RefDrawer from './canvas/RefDrawer';
import { ASSET_GROUPS } from '../../utils/film/studio/assets';

// PICKING A REFERENCE in FilmAgent: one list and one drawer wherever something in the film is chosen —
// @ in the session, a picture for a mark in Edit, a plate for a shape in FilmJam. The list is grouped by
// type, a row shows the picture, its title and detail and its short name; "Browse everything" opens the
// drawer with the film and its Library. What a pick gives is the word @ puts in a message: the
// element's name when it has one (its current plate), else the result's short name.

const ORDER = Object.fromEntries(ASSET_GROUPS.map((g, i) => [g.key, i]));
export const GROUP_LABEL = Object.fromEntries(ASSET_GROUPS.map((g) => [g.key, g.label]));
export const DRAWER_TABS = [{ key: 'all', label: 'All' }, ...ASSET_GROUPS, { key: 'library', label: 'Library' }, { key: 'archived', label: 'Archived', apart: true }];
const MENTION_LIMIT = 60;

// Each shot and element shows its chosen or newest version; typing a short name finds any version.
export const matchMentions = (results, query) => {
  const q = String(query || '').toLowerCase();
  const typeHit = (r) => q && String(GROUP_LABEL[r.group] || '').toLowerCase().startsWith(q);
  const words = (r) => [r.title, r.label, r.place, r.mention].map((x) => String(x || '').toLowerCase());
  const named = (r) => r.name.toLowerCase().startsWith(q);
  const hits = results.filter((r) => (!q && r.lead) || (q && (named(r) || ((typeHit(r) || words(r).some((w) => w.includes(q))) && r.lead))));
  return hits.sort((a, b) => (ORDER[a.group] - ORDER[b.group]) || ((b.at || 0) - (a.at || 0))).slice(0, MENTION_LIMIT);
};
export const wordOf = (r) => r.mention || r.name;
// The result a picked word stands for: a short name, or an element's name.
export const resultOf = (results, word) => {
  const w = String(word || '').replace(/^@/, '').toLowerCase();
  return w ? results.find((r) => r.name.toLowerCase() === w) || results.find((r) => String(r.mention || '').toLowerCase() === w) || null : null;
};
const usable = (r) => r.status !== 'running' && r.status !== 'failed' && r.status !== 'rejected';
const thumbOf = (r) => sized(r.poster || (r.type === 'image' ? r.url : ''), 240);

// The drawer's tiles: everything finished in the film, then what the Library holds beyond it, then
// what was archived (`archived` results and `archivedMedia` Library files), which is never a pick.
export const drawerItemsOf = (results, library = [], { archived = [], archivedMedia = [] } = {}) => {
  const inFilm = new Set([...results, ...archived].map((r) => r.url));
  const away = new Set(archivedMedia);
  const fromLibrary = (it) => ({ id: it.id, url: it.thumb || (it.kind === 'image' ? it.url : ''), label: it.name, bucket: away.has(it.url) ? 'archived' : 'library', kind: it.kind, tile: true, fromLibrary: true, file: it.url, assetId: it.assetId, archived: away.has(it.url) });
  return [
    ...results.filter(usable).map((r) => ({ id: r.id, url: thumbOf(r), label: `${r.name} · ${r.title}`, bucket: r.group, kind: r.type, tile: true, mention: wordOf(r) })),
    ...library.filter((it) => !inFilm.has(it.url)).map(fromLibrary),
    ...archived.map((r) => ({ id: r.id, url: thumbOf(r), label: `${r.name} · ${r.title}`, bucket: 'archived', kind: r.type, tile: true, archived: true })),
  ];
};

// The session is dark; FilmJam is a light board.
export const TONES = {
  dark: { panel: C.raised, line: C.lineHi, rule: C.line, hover: C.hover, ink: C.ink, text: C.text, muted: C.muted, well: '#08090b', spin: C.work, shadow: '0 12px 30px rgba(0,0,0,0.45)' },
  light: { panel: '#ffffff', line: '#e6e6e3', rule: '#efefec', hover: '#f0f0ee', ink: '#1e1e1e', text: '#4b4b4b', muted: '#8a8a86', well: '#efefec', spin: '#0d99ff', shadow: '0 8px 24px rgba(0,0,0,0.14)' },
};

// THE LIST: rows grouped by type, the active one lit; a press picks (mouse down, so a text box keeps focus).
export const RefList = ({ options, active = -1, onActive = () => {}, onChoose, onBrowse, empty, tone = 'dark' }) => {
  const T = TONES[tone];
  return (
    <div role="listbox" aria-label="Results" style={{ display: 'grid', gap: 1 }}>
      {!options.length && <div style={{ padding: '8px 10px', fontSize: 13.5, color: T.muted }}>{empty}</div>}
      <div style={{ maxHeight: 360, overflowY: 'auto', display: 'grid', gap: 1 }}>
        {options.map((r, i) => (
          <div key={r.name}>
            {(i === 0 || options[i - 1].group !== r.group) && <div style={{ padding: '7px 8px 3px', fontSize: 11.5, fontWeight: 700, color: T.muted }}>{GROUP_LABEL[r.group]}</div>}
            <div role="option" aria-selected={i === active} className="st-row" onMouseDown={(e) => { e.preventDefault(); onChoose(r); }} onMouseEnter={() => onActive(i)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 8px', borderRadius: 8, cursor: 'pointer', background: i === active ? T.hover : 'transparent', minWidth: 0 }}>
              <span style={{ width: 56, height: 32, borderRadius: 5, overflow: 'hidden', background: T.well, flex: '0 0 auto', display: 'grid', placeItems: 'center', color: T.spin }}>
                {r.status === 'running' ? <IconLoading style={{ fontSize: 12 }} /> : thumbOf(r) ? <img src={thumbOf(r)} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : r.type === 'audio' ? <IconSound style={{ fontSize: 15, color: T.text }} /> : null}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 14, color: T.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}</span>
                <span style={{ display: 'block', fontSize: 12, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.detail}</span>
              </span>
              <span style={{ fontFamily: MONO, fontSize: 12.5, color: T.muted, flex: '0 0 auto' }}>{r.name}</span>
            </div>
          </div>
        ))}
      </div>
      {onBrowse && <div role="button" className="st-row" onMouseDown={(e) => { e.preventDefault(); onBrowse(); }} style={{ padding: '7px 8px', borderTop: `1px solid ${T.rule}`, marginTop: 3, fontSize: 13, color: T.text, cursor: 'pointer', borderRadius: 6 }}>Browse everything</div>}
    </div>
  );
};

// THE DRAWER, over the whole window, for one pick: the film's results of the kinds asked for and the
// Library's; a Library item joins the film first, then it is the pick.
export const PickDrawer = ({ results, library = [], kinds, onPick, onUseLibrary, onClose, title = 'Pick a reference' }) => {
  const items = drawerItemsOf(results.filter((r) => !kinds || kinds.includes(r.type)), library.filter((it) => !kinds || kinds.includes(it.kind)));
  const [problem, setProblem] = useState('');
  const pick = async (it) => {
    try {
      const word = it.fromLibrary ? await onUseLibrary(it) : it.mention;
      if (word) { onPick(word); onClose(); }
    } catch (e) { setProblem(e.message); }
  };
  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.25)' }}>
      <RefDrawer dark single width={520} title={title} hint={problem || 'Click one to pick it.'} items={items} tabs={DRAWER_TABS} onToggle={pick} onClose={onClose} />
    </div>
  );
};

// A FIELD that holds one reference: it shows the pick; a click opens the same list as @, searchable
// by typing, with Browse everything below it.
export const RefField = ({ value, onChange, results = [], kinds, library = [], onBrowse = () => {}, onUseLibrary, placeholder = 'Pick a reference', tone = 'dark', ariaLabel }) => {
  const T = TONES[tone];
  const [open, setOpen] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [at, setAt] = useState(null);
  const box = useRef(null);
  const pool = results.filter((r) => usable(r) && (!kinds || kinds.includes(r.type)));
  const options = matchMentions(pool, q);
  const picked = resultOf(results, value);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  const choose = (r) => { onChange(wordOf(r)); setOpen(false); setQ(''); };
  const keys = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % Math.max(1, options.length)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + options.length) % Math.max(1, options.length)); }
    if (e.key === 'Enter' && options.length) { e.preventDefault(); choose(options[Math.min(active, options.length - 1)]); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
  };
  return (
    <div ref={box} style={{ position: 'relative', minWidth: 0 }}>
      <div role="button" aria-label={ariaLabel} onClick={() => { setAt(box.current?.getBoundingClientRect() || null); setOpen((o) => !o); setActive(0); }} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px', minHeight: 30, borderRadius: 6, border: `1px solid ${open ? T.spin : T.line}`, background: T.panel, cursor: 'pointer', minWidth: 0 }}>
        {value ? (
          <>
            <span style={{ width: 36, height: 22, borderRadius: 4, overflow: 'hidden', background: T.well, flex: '0 0 auto' }}>{picked && thumbOf(picked) && <img src={thumbOf(picked)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}</span>
            <span style={{ flex: 1, minWidth: 0, fontSize: 13, color: picked ? T.ink : C.bad, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{picked ? picked.title : `${value} is not in this film`}</span>
            <span style={{ fontFamily: MONO, fontSize: 12, color: T.muted, flex: '0 0 auto' }}>@{value}</span>
            <IconClose role="button" aria-label="Clear" onClick={(e) => { e.stopPropagation(); onChange(''); }} style={{ color: T.muted, flex: '0 0 auto' }} />
          </>
        ) : <span style={{ fontSize: 13, color: T.muted }}>{pool.length ? placeholder : 'Nothing to pick in this film yet'}</span>}
      </div>
      {open && at && (
        // placed on the window, so a scrolling side panel can't clip it: under the field, its right edge
        // on the field's, and inside the window
        <div style={{ position: 'fixed', top: at.bottom + 4, width: Math.max(at.width, 340), left: Math.max(8, Math.min(at.right, window.innerWidth - 8) - Math.max(at.width, 340)), background: T.panel, border: `1px solid ${T.line}`, borderRadius: 12, padding: 5, zIndex: 1000, boxShadow: T.shadow, display: 'grid', gap: 4 }}>
          <Input size="small" autoFocus allowClear placeholder="Type a name" value={q} onChange={(v) => { setQ(v); setActive(0); }} onKeyDown={keys} />
          <RefList tone={tone} options={options} active={active} onActive={setActive} onChoose={choose} onBrowse={() => { setOpen(false); setBrowsing(true); onBrowse(); }} empty={pool.length ? 'Nothing matches.' : 'Nothing to pick in this film yet.'} />
        </div>
      )}
      {browsing && <PickDrawer results={results} library={library} kinds={kinds} onPick={onChange} onUseLibrary={onUseLibrary} onClose={() => setBrowsing(false)} />}
    </div>
  );
};
