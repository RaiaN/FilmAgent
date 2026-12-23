import { IconRefresh } from '@arco-design/web-react/icon';
import { C, thumbOf } from '../../studio/ui';
import { pad, reasonOf, unmade } from '../../../utils/film/teaser/model';
import { galleryOf } from '../../../utils/film/teaser/timeline';
import { chip, DISPLAY, mono, plain, Swatches, wash } from './look';

// THE REEL AS A SCROLL: its own stills, laid out by the cut's rhythm. Nothing is made for it.

export const Gallery = ({ reel, selected, pick, draw }) => {
  const [w, h] = reel.format.split(':').map(Number);
  const tall = w < h;
  const WIDTH = tall ? { large: 'min(100%, 620px)', middle: 'min(78%, 440px)', small: 'min(44%, 240px)', pair: 'min(100%, 760px)' } : { large: '100%', middle: 'min(80%, 860px)', small: 'min(46%, 440px)', pair: '100%' };
  const still = (b, palette) => (
    <figure key={b.id} style={{ margin: 0, display: 'grid', gap: 10, minWidth: 0 }}>
      <button type="button" data-still={b.id} aria-label={`Beat ${b.order}`} aria-pressed={selected.beatIds.includes(b.id)} onClick={(e) => pick(b.id, e.shiftKey)} style={{ ...plain, display: 'block', width: '100%', aspectRatio: `${w} / ${h}`, background: wash(palette), overflow: 'hidden', borderRadius: 4, outline: selected.beatIds.includes(b.id) ? `2px solid ${C.accent}` : 'none', outlineOffset: 3 }}>
        {b.imageUrl && <img src={thumbOf(b.imageUrl, 1280)} alt={b.subtext} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
      </button>
      <figcaption style={{ display: 'grid', gap: 6 }}>
        {b.captionText && <span style={{ fontFamily: DISPLAY, fontSize: 22, lineHeight: 1.3, color: C.ink }}>{b.captionText}</span>}
        <span style={{ ...mono, color: C.muted }}>{pad(b.order)}&ensp;{b.sceneRef}</span>
        {unmade(b) && <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: C.warn }}><button type="button" data-retry={b.id} onClick={() => draw([b])} style={{ ...chip, color: C.accent }}><IconRefresh /> {b.status === 'error' ? 'Retry' : 'Render'}</button>{reasonOf(b.error)}</span>}
      </figcaption>
    </figure>
  );
  return (
    <div data-gallery style={{ height: '100%', overflowY: 'auto', padding: '40px 6% 140px', boxSizing: 'border-box' }}>
      {galleryOf(reel).map(({ phase, rows }) => (
        <section key={phase.id}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '34px 0 30px', borderTop: `1px solid ${C.line}` }}>
            <Swatches colours={phase.paletteHex} size={18} />
            <span style={{ fontFamily: DISPLAY, fontSize: 22, color: C.ink }}>{phase.label}</span>
            <span style={{ fontSize: 14, color: C.text }}>{phase.lightingQuality}</span>
          </div>
          {rows.map(({ size, beats }) => (
            <div key={beats[0].id} data-row={size} style={{ width: WIDTH[size], margin: size === 'small' ? '120px auto 170px' : '0 auto 72px', display: 'grid', gap: 14, gridTemplateColumns: beats.length > 1 ? '1fr 1fr' : '1fr' }}>{beats.map((b) => still(b, phase.paletteHex))}</div>
          ))}
        </section>
      ))}
      {reel.endingCard && <div style={{ padding: '120px 0', textAlign: 'center', fontFamily: DISPLAY, fontWeight: 700, fontSize: 44, color: C.ink }}>{reel.endingCard.text}</div>}
    </div>
  );
};
