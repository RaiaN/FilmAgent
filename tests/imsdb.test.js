import { TextDecoder, TextEncoder } from 'util';
import { randomScript, scriptIn, scriptPathIn, titlesIn } from '../utils/server/imsdb';

const LIST = '<p><a href="/Movie Scripts/Sea &amp; Sky Script.html" title="x">Sea &amp; Sky</a> (Draft)<br><p><a href="/Movie Scripts/Empty Script.html" title="x">Empty</a><br>';
const LONG = 'The boat waits.\n'.repeat(400);
const SCRIPT = `<html><td class="scrtext">\n<pre><html><head><title>Sea</title></head>\n<script>if (a > b) x();</script><pre>\n<b>  EXT. SEA - DAY\n</b>\n5 &lt; 6 &amp; caf&#233; &amp;lt;\n${LONG}</pre>\n</pre><br><table><tr><td>Sea Writers</td></tr></table></td>`;

Object.assign(global, { TextDecoder, TextEncoder });
if (!AbortSignal.timeout) AbortSignal.timeout = () => undefined;

describe('film scripts from IMSDb', () => {
  test('titles, the script page and the words are read as plain text', () => {
    expect(titlesIn(LIST)).toEqual([{ title: 'Sea & Sky', path: '/Movie Scripts/Sea & Sky Script.html' }, { title: 'Empty', path: '/Movie Scripts/Empty Script.html' }]);
    expect(scriptPathIn('<a href="/scripts/Sea-&amp;-Sky.html">Read</a>')).toBe('/scripts/Sea-&-Sky.html');
    const text = scriptIn(SCRIPT);
    expect(text.startsWith('  EXT. SEA - DAY')).toBe(true);
    expect(text).toContain('5 < 6 & café &lt;');
    expect(text).not.toMatch(/Writers|x\(\)|<b>/);
  });

  test('a title without a script is passed over, and only the site itself is asked', async () => {
    const asked = [];
    const real = global.fetch;
    global.fetch = async (u) => {
      asked.push(String(u));
      const body = /all-scripts/.test(u) ? LIST : /scripts\/Sea/.test(u) ? SCRIPT : /Sea/.test(u) ? '<a href="/scripts/Sea.html">' : '<p>nothing</p>';
      return { ok: true, arrayBuffer: async () => new TextEncoder().encode(body) };
    };
    try {
      const got = await randomScript({ longest: 400000, random: () => 0.99 });
      expect(got).toMatchObject({ title: 'Sea & Sky', url: 'https://imsdb.com/scripts/Sea.html' });
      expect(asked.every((u) => u.startsWith('https://imsdb.com/'))).toBe(true);
      await expect(randomScript({ longest: 10 })).rejects.toThrow('Draw again');
    } finally { global.fetch = real; }
  });
});
