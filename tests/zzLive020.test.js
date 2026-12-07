/**
 * @jest-environment node
 */
// Throwaway live run: shot 020 of the test film through the new reading → cover → layout, frames on a sheet. Saves nothing in the film.
const fs = require('fs');
const OUT = '/private/tmp/claude-501/s/786672029806/scratchpad/live020';
test('live 020', async () => {
  const { applyDeployModels } = require('../utils/film/suiteConfig');
  const { primeSkills } = require('../utils/film/skills');
  const { readSkillsFromDisk } = require('../utils/film/server/skillsDisk');
  const { createBrowserClient } = require('../utils/film/core/client');
  const { blockScene } = require('../utils/film/core/storyboard');
  const { layoutScene } = require('../utils/film/core/layout');
  const base = 'http://localhost:3000';
  const cfg = await (await fetch(`${base}/api/film/config`)).json();
  applyDeployModels(cfg.models);
  primeSkills(readSkillsFromDisk(process.cwd()));
  const ctx = { client: createBrowserClient({ base }) };
  const d = JSON.parse(fs.readFileSync('/private/tmp/claude-501/s/786672029806/scratchpad/film_now.json', 'utf8'));
  const find = (o) => { if (o && typeof o === 'object') { if (o.scenes && o.elements) return o; for (const v of Object.values(o)) { const r = find(v); if (r) return r; } } return null; };
  const s = find(d);
  const sc = s.scenes.find((x) => x.shots.some((sh) => sh.code === '020'));
  const people = [{ name: 'Sari', aka: [] }];
  fs.mkdirSync(OUT, { recursive: true });
  try {
    const out = await blockScene({ scene: { text: sc.text, slug: sc.title, place: 'FLOODED NIGHT MARKET' }, people }, ctx);
    fs.writeFileSync(`${OUT}/sheet.json`, JSON.stringify(out, null, 1));
    // layout_scene's own pick: props the sheet names in who, looksAt or targets
    const exact = (n) => String(n ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    const listed = new Set([...out.beats.flatMap((b) => [...b.who, b.looksAt]), ...(out.targets || [])].map(exact));
    const props = s.elements.filter((e) => !e.viewOf && e.kind === 'prop' && listed.has(exact(e.name))).map((e) => ({ name: e.name, description: e.desc || '' }));
    const sari = s.elements.find((e) => e.name === 'Sari');
    const lay = await layoutScene({ sheet: { ...out, seconds: out.seconds }, title: sc.title, people: [{ name: 'Sari', description: sari.desc || '', plate: 'Sari' }], props }, ctx);
    fs.writeFileSync(`${OUT}/layout.json`, JSON.stringify({ props, outOfFrame: lay.outOfFrame, scene: lay.scene }, null, 1));
    const post = async (body) => (await fetch(`${base}/api/film/scene-frames`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
    const plan = await post({ scene: lay.scene, plan: true });
    const { frames } = await post({ scene: lay.scene });
    const sheet = await post({ sheet: frames.map((f) => ({ url: f.url, label: `${f.order}${f.phase === 'end' ? 'B' : 'A'}` })) });
    fs.writeFileSync(`${OUT}/urls.json`, JSON.stringify({ plan: plan.url, sheet: sheet.url }, null, 1));
  } catch (e) {
    fs.writeFileSync(`${OUT}/error.txt`, String(e.stack || e));
    throw e;
  }
}, 600000);
