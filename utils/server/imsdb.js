// FILM SCRIPTS FROM IMSDB: the list of titles, and one script as plain text. Read when the director
// asks for one, and kept nowhere but in the film they put it in.
const SITE = 'https://imsdb.com';
const LIST = `${SITE}/all-scripts.html`;
const KEEP_MS = 24 * 60 * 60 * 1000;
const WAIT_MS = 20000;
// Some titles have a page and no script on it, or one too short to be a film.
const DRAWS = 4;
const SHORTEST = 5000;

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const point = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
export const plain = (html) => String(html).replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (all, hex, dec, name) => {
  if (hex) return point(parseInt(hex, 16));
  if (dec) return point(Number(dec));
  return NAMED[name.toLowerCase()] ?? all;
});

// → [{ title, path }]
export const titlesIn = (html) => [...String(html).matchAll(/<a href="(\/Movie Scripts\/[^"]+ Script\.html)"[^>]*>([^<]+)<\/a>/g)].map(([, path, title]) => ({ path: plain(path), title: plain(title).trim() }));
export const scriptPathIn = (html) => { const m = /href="(\/scripts\/[^"]+\.html)"/i.exec(html); return m ? plain(m[1]) : ''; };
export const scriptIn = (html) => {
  const [, after = ''] = String(html).split(/<td class="scrtext">/i);
  const end = after.toLowerCase().lastIndexOf('</pre>');
  return plain((end > 0 ? after.slice(0, end) : after.split(/<\/td>/i)[0])
    .replace(/<(script|style|title)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>(?!\r?\n)/gi, '\n')
    .replace(/<\/?[a-z!][^>]*>/gi, ''))
    .replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{4,}/g, '\n\n\n').replace(/^\n+/, '').trimEnd();
};

// The pages are in one of two encodings, whatever they say.
const page = async (path) => {
  const r = await fetch(new URL(path.split('/').map(encodeURIComponent).join('/'), SITE), { signal: AbortSignal.timeout(WAIT_MS) });
  if (!r.ok) throw new Error(`IMSDb answered ${r.status}`);
  const bytes = await r.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
};

let list = null; // { titles, at }
const titles = async () => {
  if (!list || Date.now() - list.at > KEEP_MS) {
    const found = titlesIn(await page(new URL(LIST).pathname));
    if (!found.length) throw new Error('IMSDb listed no scripts');
    list = { titles: found, at: Date.now() };
  }
  return list.titles;
};

// → { title, url, text }
export const randomScript = async ({ longest, random = Math.random }) => {
  const all = [...await titles()];
  for (let n = 0; n < DRAWS && all.length; n += 1) {
    const [{ title, path }] = all.splice(Math.floor(random() * all.length), 1);
    const at = scriptPathIn(await page(path));
    const text = at ? scriptIn(await page(at)) : '';
    if (text.length >= SHORTEST && text.length <= longest) return { title, url: new URL(at, SITE).href, text };
  }
  throw new Error(`The ${DRAWS} titles drawn have no script to read. Draw again.`);
};
