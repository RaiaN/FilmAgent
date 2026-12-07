import { Button } from '@arco-design/web-react';
import { C, MONO, thumbOf } from '../studio/ui';

// THE SHOTS: the film's shots in order, each with its number, its title and one picture. A shot
// with a storyboard shows its board whole, so the film reads from the top down, panel by panel; a
// click opens the board in Generations. A shot with none shows the take its cut uses, else its
// newest FilmJam layout; a click opens the shot's layout in FilmJam, or asks for one.

const MADE = (r) => !['running', 'failed', 'rejected'].includes(r.status);
const newest = (rows) => rows.reduce((a, b) => (!a || (b.at || 0) >= (a.at || 0) ? b : a), null);

// What a shot's row shows and opens: { board, picture, plan }.
export const madeFor = (code, results) => {
  const made = results.filter((r) => (r.shot || '') === code && MADE(r));
  const board = newest(made.filter((r) => r.type === 'image' && (r.tags || []).includes('storyboard')));
  if (board) return { board, picture: board.url, plan: null };
  const videos = made.filter((r) => r.type === 'video');
  const take = videos.find((r) => r.status === 'picked') || newest(videos);
  const plan = newest(made.filter((r) => r.scene));
  const pictureOf = (r) => r.poster || (r.type === 'video' ? results.find((x) => x.name === r.parent)?.poster : r.url) || '';
  return { board: null, picture: take ? pictureOf(take) : plan ? pictureOf(plan) : '', plan };
};

// `shots` are the film's shots in order, each { code, title, planned, sheet }.
export const ShotsView = ({ shots = [], results = [], say, show }) => {
  if (!shots.length) return <div><Button onClick={() => say('Break down the script')}>Break down the script</Button></div>;
  return (
    <div style={{ display: 'grid', gap: 2 }}>
      {shots.map((sh) => {
        const { board, picture, plan } = madeFor(sh.code, results);
        const code = <span data-code style={{ fontFamily: MONO, fontSize: 14, fontWeight: 700, color: C.accent, flex: '0 0 auto' }}>{sh.code}</span>;
        const title = sh.title && <span data-title style={{ fontSize: 14, color: C.ink, minWidth: 0 }}>{sh.title}</span>;
        if (board) {
          return (
            <div key={sh.code} data-shot={sh.code} role="button" className="st-row" onClick={() => show(board.name)} style={{ display: 'grid', gap: 8, padding: 6, borderRadius: 10, cursor: 'pointer' }}>
              <span style={{ display: 'flex', alignItems: 'baseline', gap: 14 }}>{code}{title}</span>
              <img data-board src={thumbOf(picture, 1600)} alt="" loading="lazy" decoding="async" style={{ width: '100%', display: 'block', borderRadius: 8 }} />
            </div>
          );
        }
        const open = plan ? () => show(plan.name) : sh.sheet ? () => say(`Lay out shot ${sh.code}`) : null;
        return (
          <div key={sh.code} data-shot={sh.code} role={open ? 'button' : undefined} className={open ? 'st-row' : undefined} onClick={open || undefined} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 6, borderRadius: 10, cursor: open ? 'pointer' : 'default' }}>
            <span style={{ width: 144, aspectRatio: '16 / 9', flex: '0 0 auto', borderRadius: 8, overflow: 'hidden', background: '#08090b', boxShadow: `inset 0 0 0 1px ${C.line}` }}>
              {picture && <img src={thumbOf(picture, 320)} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />}
            </span>
            {code}
            {title}
          </div>
        );
      })}
    </div>
  );
};
