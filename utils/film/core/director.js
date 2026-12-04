// Auto Director — reasoning operations (L1 core). Pure: each takes typed input
// + ctx { client, config } and returns typed results; only the injected `client`
// differs per caller. These reason with the Seed 2.0 Pro VLM (ctx.client.reason)
// and parse tolerant JSON. No canvas, no browser, no network here.

import { getModel, getRuntime } from '../suiteConfig';
import { promptStep } from '../skills';

// Seed 2.0 Pro thinking depth for these (heavy) reasoning calls.
const effort = (config) => getRuntime(config).reasoningEffort;

// Tolerant JSON: strip code fences, try a direct parse, else grab the first
// balanced object/array. Returns null when nothing parses. (Exported — the
// core reads reuse it.)
export const parseJson = (text) => {
  const cleaned = String(text || '').replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
  if (!cleaned) return null;
  try { return JSON.parse(cleaned); } catch { /* fall through */ }
  const m = cleaned.match(/[[{][\s\S]*[\]}]/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* */ } }
  return null;
};

// ---- intake: VLM classifies a pile of uploaded assets into bible roles ----------
// The front of the Concierge: "drop everything → I'll organize it." Reads each
// attached image + the idea, assigns one role per image (by index), and reports the
// REQUIRED roles that have no asset — what the agent then asks "do you have XYZ?".
// `roles` = the recipe's role vocabulary; `requiredRoles` = what it must have.
export const classifyAssets = async ({ images = [], idea = '', roles = [], requiredRoles = [], config } = {}, ctx) => {
  if (!images.length) return { assets: [], gaps: (requiredRoles || []).slice() };
  const prompt = await promptStep('reference-roles', 'classify-user', { idea: idea || await promptStep('reference-roles', 'no-idea'), roles: roles.join(', '), count: images.length });
  const systemPrompt = await promptStep('reference-roles', 'classify', { roles: roles.join(', ') });
  // One classification per input image, by its index. An image with no entry, a role outside the
  // vocabulary or no name is a problem to correct: nothing is given a role the model did not give it.
  const ask = async (extra) => {
    const { content } = await ctx.client.reason({ prompt: prompt + extra, systemPrompt, images, modelId: getModel('reasoner', config), reasoningEffort: effort(config) });
    const parsed = parseJson(content);
    const arr = Array.isArray(parsed) ? parsed : [];
    const problems = [];
    const assets = images.map((_, i) => {
      const m = arr.find((a) => Number(a?.index) === i);
      if (!m) { problems.push(`image ${i} has no entry`); return null; }
      if (!roles.includes(m.role)) problems.push(`image ${i}: the role ${JSON.stringify(m.role ?? null)} is not one of ${roles.join(', ')}`);
      if (!String(m.name || '').trim()) problems.push(`image ${i} has no name`);
      return { index: i, role: m.role, name: String(m.name || '').slice(0, 60), confidence: typeof m.confidence === 'number' ? Math.max(0, Math.min(1, m.confidence)) : null };
    });
    return { assets, problems };
  };
  let out = await ask('');
  if (out.problems.length) out = await ask(`\n\n${await promptStep('reference-roles', 'fix', { problems: out.problems.map((p) => `- ${p}`).join('\n') })}`);
  if (out.problems.length) throw new Error(`The pictures could not be sorted into roles: ${out.problems.join('; ')}.`);
  const present = new Set(out.assets.map((a) => a.role));
  const gaps = (requiredRoles || []).filter((r) => !present.has(r));
  return { assets: out.assets, gaps };
};
