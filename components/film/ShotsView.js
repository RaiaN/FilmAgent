import { Button } from '@arco-design/web-react';
import { C, thumbOf } from '../studio/ui';
import { takeOf } from '../../utils/film/studio/model';

// THE SHOTS: the film's shots in order, each with its title and one picture: the take its cut
// uses, else the newest take from its FilmJam layout, else that layout. A click opens the shot's
// layout in FilmJam, or asks for one.

// The film's shots in order: { id, label, lay }. `lay` is the sentence that asks for the shot's
// layout, for a shot that has a sheet.
export const shotsOf = (studio) => (studio?.scenes || []).flatMap((sc, i, all) => {
  const title = sc.title || `Shot ${i + 1}`;
  const twin = all.some((x) => x !== sc && x.title === sc.title);
  const blocked = sc.shots.find((sh) => sh.sheet?.beats?.length);
  return sc.shots.map((sh, k) => ({
    id: sh.id,
    label: [title, sc.shots.length > 1 && (sh.title || String.fromCharCode(65 + (k % 26)))].filter(Boolean).join(' · '),
    lay: sh !== blocked ? '' : !sc.title ? `Lay out shot ${i + 1}` : twin ? `Lay out shot ${i + 1}, “${title}”` : `Lay out the shot “${title}”`,
    shot: sh,
  }));
});

const MADE = (r) => !['running', 'failed', 'rejected'].includes(r.status);
const newest = (rows) => rows.reduce((a, b) => (!a || (b.at || 0) >= (a.at || 0) ? b : a), null);

// What a shot's row shows and opens: { picture, plan }.
export const madeFor = (shot, results) => {
  const made = results.filter((r) => r.shot_id === shot.id && MADE(r));
  const cut = takeOf(shot);
  const take = (cut && made.find((r) => r.id === cut.id)) || newest(made.filter((r) => r.type === 'video'));
  const plan = newest(made.filter((r) => r.scene));
  const pictureOf = (r) => r.poster || (r.type === 'video' ? results.find((x) => x.name === r.parent)?.poster : r.url) || '';
  return { picture: take ? pictureOf(take) : plan ? pictureOf(plan) : '', plan };
};

export const ShotsView = ({ studio, results = [], say, show }) => {
  const shots = shotsOf(studio);
  if (!(studio?.scenes || []).length) return <div><Button onClick={() => say('Break down the script')}>Break down the script</Button></div>;
  return (
    <div style={{ display: 'grid', gap: 2 }}>
      {shots.map((sh) => {
        const { picture, plan } = madeFor(sh.shot, results);
        const open = plan ? () => show(plan.name) : sh.lay ? () => say(sh.lay) : null;
        return (
          <div key={sh.id} data-shot={sh.id} role={open ? 'button' : undefined} className={open ? 'st-row' : undefined} onClick={open || undefined} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 6, borderRadius: 10, cursor: open ? 'pointer' : 'default' }}>
            <span style={{ width: 144, aspectRatio: '16 / 9', flex: '0 0 auto', borderRadius: 8, overflow: 'hidden', background: '#08090b', boxShadow: `inset 0 0 0 1px ${C.line}` }}>
              {picture && <img src={thumbOf(picture, 320)} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />}
            </span>
            <span style={{ fontSize: 14, color: C.ink, minWidth: 0 }}>{sh.label}</span>
          </div>
        );
      })}
    </div>
  );
};
