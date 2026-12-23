import { Button, Drawer, Switch } from '@arco-design/web-react';
import { IconCheckCircleFill, IconRefresh } from '@arco-design/web-react/icon';
import { C, thumbOf } from '../../studio/ui';
import { plain } from './look';

// INTO THE FILM: everything the direction on screen would bring, seen before it goes in. A click leaves
// one out or takes it back.

const GROUPS = [['cast', 'Cast and things', ['character', 'prop'], '1 / 1', 128], ['places', 'Places', ['location'], '16 / 9', 176], ['pictures', 'Pictures', ['picture'], null, 128]];

const Item = ({ item, ratio, flip, retry }) => {
  const { key, name, url, status, on, error, replaces } = item;
  const said = status === 'error' ? error : status !== 'ready' ? 'Drawing…' : replaces ? 'The film has another plate' : '';
  return (
    <div data-item={key} style={{ display: 'grid', gap: 5, alignContent: 'start', minWidth: 0 }}>
      <button type="button" aria-pressed={on} aria-label={name} title={item.description} onClick={() => flip(key)} className={status === 'generating' ? 'st-pulse' : undefined} style={{ ...plain, position: 'relative', display: 'block', width: '100%', aspectRatio: ratio, borderRadius: 9, overflow: 'hidden', background: C.raised, boxShadow: on ? `0 0 0 2px ${C.accent}` : `0 0 0 1px ${C.line}` }}>
        {url && <img src={thumbOf(url, 480)} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: on ? 1 : 0.4 }} />}
        {on && <IconCheckCircleFill style={{ position: 'absolute', right: 6, top: 6, fontSize: 20, color: C.accent, background: '#000', borderRadius: '50%' }} />}
      </button>
      <span style={{ fontSize: 13, color: on ? C.ink : C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
      {said && <span title={said} style={{ fontSize: 12.5, lineHeight: 1.35, color: status === 'error' ? C.warn : C.text, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' }}>{said}</span>}
      {status === 'error' && <button type="button" onClick={() => retry(key)} style={{ ...plain, color: C.accent, fontSize: 13 }}><IconRefresh /> Retry</button>}
    </div>
  );
};

const Group = ({ title, children, right = null }) => (
  <section style={{ display: 'grid', gap: 10 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, fontWeight: 600, color: C.ink }}><span style={{ flex: 1 }}>{title}</span>{right}</div>
    {children}
  </section>
);

export const IntoFilm = ({ teaser, narrow }) => {
  const { carry, closeCarry, flip, retryCarry, useCarry: takeIn } = teaser;
  if (!carry) return null;
  const { reel, items, style, styleOn, finding, lost, problem, saving, open } = carry;
  const of = reel.direction ? `direction ${reel.direction.key}` : 'this teaser';
  const chosen = items.filter((x) => x.on);
  const drawing = chosen.filter((x) => x.status === 'generating').length + (finding ? 1 : 0);
  const ready = chosen.filter((x) => x.url).length;
  return (
    <Drawer
      width={narrow ? '100%' : 620}
      title={`Use ${of} in the film`}
      visible={open}
      onCancel={closeCarry}
      getPopupContainer={() => document.querySelector('.studio') || document.body}
      footer={(
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left' }}>
          <span data-carry-state style={{ flex: 1, minWidth: 0, fontSize: 13, color: problem ? C.warn : C.text }}>{problem ? `Not added: ${problem}` : drawing ? 'Places and people are still being drawn.' : ''}</span>
          <Button type="primary" loading={saving} disabled={drawing > 0 || (!ready && !(style && styleOn))} onClick={takeIn}>Use in the film</Button>
        </div>
      )}
    >
      <div data-carry style={{ display: 'grid', gap: 24 }}>
        {style && <Group title="Look" right={<Switch size="small" aria-label="Look" checked={styleOn} onChange={() => flip('style')} />}><div style={{ fontSize: 14, lineHeight: 1.5, color: C.text }}>{style}</div></Group>}
        {GROUPS.map(([id, title, kinds, ratio, wide]) => {
          const mine = items.filter((x) => kinds.includes(x.kind));
          if (!mine.length && id !== 'places') return null;
          return (
            <Group key={id} title={title}>
              {mine.length > 0 && <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${wide}px, 1fr))`, gap: 12 }}>{mine.map((x) => <Item key={x.key} item={x} ratio={ratio || reel.format.replace(':', ' / ')} flip={flip} retry={retryCarry} />)}</div>}
              {id === 'places' && finding && <span className="st-pulse" style={{ fontSize: 13.5, color: C.work }}>Finding the places…</span>}
              {id === 'places' && lost && <span style={{ fontSize: 13.5, color: C.warn }}>{lost} <button type="button" onClick={() => retryCarry()} style={{ ...plain, color: C.accent }}><IconRefresh /> Retry</button></span>}
              {id === 'places' && !finding && !lost && !mine.length && <span style={{ fontSize: 13.5, color: C.text }}>The film has a plate of each already.</span>}
            </Group>
          );
        })}
      </div>
    </Drawer>
  );
};
