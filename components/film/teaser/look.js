import { C, MONO, thumbOf } from '../../studio/ui';

// The teaser's own type and motion, over Studio's colours.
export const DISPLAY = 'ui-serif, "New York", "Iowan Old Style", "Songti SC", Georgia, serif';
export const mono = { fontFamily: MONO, fontSize: 12 };
export const chip = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 11px', borderRadius: 999, border: `1px solid ${C.line}`, background: 'transparent', color: C.text, fontSize: 13, lineHeight: 1.4, cursor: 'pointer', fontFamily: 'inherit' };
export const plain = { background: 'none', border: 0, padding: 0, margin: 0, font: 'inherit', color: 'inherit', cursor: 'pointer', textAlign: 'inherit' };
// How wide a still is on the stage, and a picture fetched and read before it is shown.
export const STILL_WIDTH = 1280;
export const ahead = (url, width) => { if (!url) return null; const i = new Image(); i.src = thumbOf(url, width); i.decode?.().catch(() => {}); return i; };

export const TEASER_CSS = `
.tr-stage .tr-over { opacity: 0; transition: opacity .18s; }
.tr-stage:hover .tr-over, .tr-stage:focus-within .tr-over, .tr-stage[data-paused] .tr-over { opacity: 1; }
.tr-stage:focus { outline: none; }
@container (max-width: 340px) { .tr-roomy { display: none; } }
.tr-stage button:focus-visible, .tr-beat:focus-visible { outline: 2px solid ${C.accent}; outline-offset: 2px; }
.tr-other img { transition: opacity .2s; }
.tr-other:hover img { opacity: .82; }
.tr-other:focus-visible { outline: 2px solid ${C.accent}; outline-offset: -2px; }
@keyframes tr-line { from { opacity: 0; transform: translateY(12px) scale(.985); } to { opacity: 1; transform: none; } }
.tr-line { animation: tr-line .16s cubic-bezier(.2,.9,.2,1) both; }
@keyframes tr-touch { 0%, 45% { box-shadow: 0 0 0 2px ${C.accent}, 0 0 22px ${C.accent}; } 100% { box-shadow: 0 0 0 2px transparent, 0 0 22px transparent; } }
.tr-touch { animation: tr-touch 1.8s ease-out; }
.tr-tools { visibility: hidden; }
/* after a moment, so that the way from a beat down to its phase stays free */
.tr-cell:hover .tr-tools, .tr-cell:focus-within .tr-tools { visibility: visible; transition: visibility 0s .2s; }
.tr-swatch { width: 14px; height: 14px; border-radius: 3px; display: inline-block; }
`;
export const Swatches = ({ colours, size = 14 }) => <span style={{ display: 'inline-flex', gap: 3 }}>{colours.map((c, i) => <span key={`${c}${i}`} className="tr-swatch" title={c} style={{ background: c, width: size, height: size }} />)}</span>;
// A beat with no picture yet: its phase's colours.
export const wash = (palette = []) => `linear-gradient(160deg, ${palette.join(', ') || '#1b1e23, #0e0f12'})`;
