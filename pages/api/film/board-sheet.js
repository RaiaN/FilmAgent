import sharp from 'sharp';
import { checkInBytes, readStoreBytes, storeKeyFromUrl } from '../../../utils/server/mediaStore';

// A STORYBOARD SHEET: POST { panels: [{ url, label }], grey? } → those pictures from the media store on
// one sheet, in order, left to right and top to bottom, in a grid as wide as it is tall, each with its
// label lettered in its top-left corner; with grey: true, in greys only.
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PANEL_W = 960;
const GAP = 32;
const sheetOf = async (panels, grey = false) => {
  const bytes = await Promise.all(panels.map(async (p) => {
    const key = storeKeyFromUrl(p.url);
    if (!key) throw new Error(`${p.url} is not in the media store.`);
    return (await readStoreBytes(key)).buffer;
  }));
  const first = await sharp(bytes[0]).metadata();
  const W = PANEL_W; const H = Math.round((PANEL_W * first.height) / first.width);
  const cols = Math.ceil(Math.sqrt(panels.length));
  const rows = Math.ceil(panels.length / cols);
  const size = Math.round(H / 12);
  const tiles = await Promise.all(panels.map(async (p, i) => {
    const label = String(p.label || '');
    const box = Math.round(size * 0.62 * label.length + size);
    const tag = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="none" stroke="#000" stroke-width="2"/>${label ? `<rect x="0" y="0" width="${box}" height="${Math.round(size * 1.5)}" fill="#fff" stroke="#000" stroke-width="2"/><text x="${Math.round(size / 2)}" y="${Math.round(size * 1.12)}" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${size}" fill="#000">${esc(label)}</text>` : ''}</svg>`;
    const input = await (grey ? sharp(bytes[i]).greyscale() : sharp(bytes[i])).resize(W, H, { fit: 'cover' }).composite([{ input: Buffer.from(tag) }]).png().toBuffer();
    return { input, left: GAP + (i % cols) * (W + GAP), top: GAP + Math.floor(i / cols) * (H + GAP) };
  }));
  const width = GAP + cols * (W + GAP); const height = GAP + rows * (H + GAP);
  const png = await sharp({ create: { width, height, channels: 3, background: '#ffffff' } }).composite(tiles).png().toBuffer();
  return { png, width, height };
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }
  const { panels, grey } = req.body || {};
  if (!Array.isArray(panels) || !panels.length) return res.status(400).json({ error: 'A sheet needs at least one picture.' });
  try {
    const { png, width, height } = await sheetOf(panels, grey === true);
    const { url } = await checkInBytes(png, 'image/png');
    return res.status(200).json({ url, width, height });
  } catch (e) { return res.status(400).json({ error: e.message }); }
}
