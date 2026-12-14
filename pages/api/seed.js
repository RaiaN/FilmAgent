import { CONFIG, getEndpointUrl, ARK_KEY_MISSING } from '../../utils/config';
import { arkKey, assertArkKeyCovers } from '../../utils/server/cloudKeys';
import { getModel, resolveModelId, REASONER_OPTIONS, REASONING_EFFORTS_ALL, MODEL_ENV_VARS } from '../../utils/film/suiteConfig';
import { supportsReasoningEffort } from '../../utils/modelCapabilities';
import { storeKeyFromUrl, readStoreBytes, checkInBytes } from '../../utils/server/mediaStore';
import { presignStoreKey, presignStoreUrl } from '../../utils/server/presignStore';
import sharp from 'sharp';
import '../../utils/server/longCalls';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '200mb',
    },
  },
};

async function seedHandler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  const { prompt, modelId, systemPrompt, images, video, reasoningEffort } = req.body;
  const imageList = Array.isArray(images) ? images : (images ? [images] : []);

  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required' });
  }

  let token;

  try { token = await arkKey(); } catch (e) { return res.status(500).json({ error: e.message }); }
  if (!token) {
    return res.status(500).json({ error: ARK_KEY_MISSING });
  }

  // The key goes to the base URL the server is configured with, and nowhere else.
  if (!CONFIG.API_BASE_URL) return res.status(500).json({ error: 'MODELARK_API_BASE_URL is not configured — set it in .env.local (see .env.example).' });
  // Honor a caller-provided model; else the env-configured reasoner — NO built-in default.
  let resolvedModelId = modelId;
  if (!resolvedModelId) {
    try { resolvedModelId = getModel('reasoner'); } catch (e) { return res.status(500).json({ error: e.message }); }
  }
  try { assertArkKeyCovers(resolvedModelId); } catch (e) { return res.status(400).json({ error: e.message }); }
  // Only the LLM endpoints configured in .env.local (the planner slots) are callable:
  // a standard model name or a stale id is refused, naming the variables to set.
  const reasonerIds = REASONER_OPTIONS.map((o) => resolveModelId(o.key)).filter(Boolean);
  if (!reasonerIds.includes(resolvedModelId)) {
    const vars = REASONER_OPTIONS.map((o) => MODEL_ENV_VARS[o.key]).join(' / ');
    return res.status(400).json({ error: `"${resolvedModelId}" is not a configured LLM endpoint. Use one of the endpoints set in .env.local (${vars}).` });
  }

  // The reasoner takes a picture of at most 10 MiB and only looks at what it is sent. A picture in
  // the media store rides as a signed link to its cloud copy, like a video; one bigger than that
  // rides as its reading copy, a JPEG no wider or taller than 2048 px, made once and kept in the
  // store. A picture from anywhere else (an expiring link of another service) is downloaded here
  // and inlined, so the model never fetches it itself.
  const READABLE_BYTES = 9 * 1024 * 1024;
  const reading = async (buffer) => sharp(buffer).resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
  const inline = async (buffer, contentType) => {
    if (buffer.length <= READABLE_BYTES) return `data:${contentType};base64,${buffer.toString('base64')}`;
    return `data:image/jpeg;base64,${(await reading(buffer)).toString('base64')}`;
  };
  const readingKeys = globalThis.modelarkReadingKeys || (globalThis.modelarkReadingKeys = new Map());
  const linkOf = async (storeKey) => {
    let key = readingKeys.get(storeKey);
    if (!key) {
      const { buffer } = await readStoreBytes(storeKey);
      key = buffer.length <= READABLE_BYTES ? storeKey : (await checkInBytes(await reading(buffer), 'image/jpeg')).key;
      readingKeys.set(storeKey, key);
    }
    const url = await presignStoreKey(key, { expires: 3600 });
    if (!url) throw new Error('A picture could not be presigned for the reasoner — check TOS credentials in .env.local.');
    return url;
  };
  const inlineImage = async (ref) => {
    if (typeof ref !== 'string') return ref;
    // A media-STORE url (relative or absolutized) — read the store DIRECTLY in-process
    // (disk, else the TOS mirror). Never fetch http://<self>: that breaks behind proxies.
    const storeKey = storeKeyFromUrl(ref);
    if (storeKey) return linkOf(storeKey);
    if (!/^https?:\/\//i.test(ref)) return ref;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const resp = await fetch(ref, { signal: ctrl.signal });
      if (!resp.ok) {
        throw new Error(`Reference image could not be loaded (HTTP ${resp.status}). Generated images expire after ~24h — regenerate the plate, then try again.`);
      }
      const type = resp.headers.get('content-type') || 'image/jpeg';
      return inline(Buffer.from(await resp.arrayBuffer()), type);
    } finally { clearTimeout(timer); }
  };

  try {
    const inlinedImages = await Promise.all(imageList.map(inlineImage));
    // A VIDEO rides by URL, never inline, so the backend must be able to fetch it. A
    // media-store url points at this server — presign its TOS copy first.
    const videoUrl = video ? await presignStoreUrl(video, { expires: 3600 }) : null;
    if (video && !videoUrl) {
      return res.status(400).json({ error: 'The video could not be presigned for the reasoner — check TOS credentials in .env.local, or re-check-in the clip.' });
    }
    // WHICH API SHAPE: every configured LLM slot
    // speaks /responses; MODELARK_REASONER_PROTOCOL=chat points a deployment at chat
    // completions instead.
    // DEEP-REASONING EFFORT: sent only to a model that takes it ('minimal' = off).
    const effort = supportsReasoningEffort(resolvedModelId) && REASONING_EFFORTS_ALL.includes(reasoningEffort) ? reasoningEffort : null;
    const useResponses = String(process.env.MODELARK_REASONER_PROTOCOL || '').trim() !== 'chat';
    
    // Planner slots: /responses with input formatting.
    if (useResponses) {
      const inputContent = [{ type: 'input_text', text: prompt }];
      inlinedImages.forEach(img => {
          inputContent.push({ type: 'input_image', image_url: img });
      });
      if (videoUrl) {
          inputContent.push({
              type: 'input_video',
              video_url: videoUrl
          });
      }

      const inputMessages = [];
      if (systemPrompt) {
          inputMessages.push({
              role: 'system',
              content: [{ type: 'input_text', text: systemPrompt }],
          });
      }
      inputMessages.push({ role: 'user', content: inputContent });

      const payload = {
          model: resolvedModelId,
          stream: false, // Stream false for simpler REST handling in StarterKit
          input: inputMessages,
      };
      // Thinking is on by default for these models; effort sets how deep it goes.
      if (effort) payload.reasoning = { effort };

      const responsesEndpoint = getEndpointUrl('responses');
      const callResponses = (body) => fetch(responsesEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });

      const response = await callResponses(payload);

      const responseText = await response.text();
      let data;
      try { data = JSON.parse(responseText); } catch {
        return res.status(502).json({ error: 'API returned a non-JSON response', details: responseText.slice(0, 300) });
      }
      if (!response.ok) {
        // Surface the ACTUAL ModelArk message, not a generic 'Request failed'.
        const apiMsg = data?.error?.message
          || data?.message
          || (typeof data?.error === 'string' ? data.error : null)
          || `Seed API error (${response.status})`;
        return res.status(response.status).json({ error: apiMsg, details: data });
      }
      
      // Adapt /responses output to match standard /chat/completions for frontend.
      // With thinking enabled the output[] leads with a `reasoning` item (the model's
      // private thinking) and the assistant `message` follows — take text from the
      // MESSAGE only, never the reasoning, and concatenate every text part (a long
      // JSON answer can span several parts).
      const outputItems = Array.isArray(data.output) ? data.output : [];
      const assistantText = outputItems
        .filter((item) => item?.type !== 'reasoning')
        .flatMap((item) => (Array.isArray(item.content) ? item.content : []))
        .map((part) => (typeof part?.text === 'string' ? part.text : ''))
        .join('')
        .trim();
      const content = assistantText || (typeof data.output_text === 'string' ? data.output_text.trim() : '');
      if (!content) {
        // No assistant text — surface the real envelope (its `status` /
        // `incomplete_details` says e.g. max_output_tokens) instead of masking it as
        // fake content the downstream JSON parser then chokes on.
        console.warn('[seed] /responses returned no assistant text:', JSON.stringify(data).slice(0, 800));
        return res.status(502).json({ error: 'Reasoning model returned no assistant text', details: data });
      }

      // The thinking SUMMARY (what these models return instead of raw thinking) — shown
      // by the AI Analysis tab; agents ignore it.
      const reasoning = outputItems
        .filter((item) => item?.type === 'reasoning')
        .flatMap((item) => (Array.isArray(item.summary) ? item.summary : []))
        .map((part) => (typeof part?.text === 'string' ? part.text : ''))
        .join('\n\n')
        .trim();
      return res.status(200).json({ content, ...(reasoning ? { reasoning } : {}), raw: data });
    }

    // Chat completions (MODELARK_REASONER_PROTOCOL=chat).
    const messages = systemPrompt ? [{ role: 'system', content: systemPrompt }] : [];

    if (imageList.length > 0 || videoUrl) {
      const content = [{ type: 'text', text: prompt }];
      inlinedImages.forEach(img => {
        content.push({ type: 'image_url', image_url: { url: img } });
      });
      if (videoUrl) {
        content.push({ type: 'video_url', video_url: { url: videoUrl } });
      }
      messages.push({ role: 'user', content });
    } else {
      messages.push({ role: 'user', content: prompt });
    }

    const chatEndpoint = getEndpointUrl('chat');

    const response = await fetch(chatEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: resolvedModelId,
        messages: messages,
        ...(effort ? { reasoning_effort: effort } : {}),
      }),
    });

    const responseText = await response.text();
    let data;
    try { data = JSON.parse(responseText); } catch {
      return res.status(502).json({ error: 'API returned a non-JSON response', details: responseText.slice(0, 300) });
    }
    if (!response.ok) {
      return res.status(response.status).json({ error: 'Seed request failed', details: data });
    }

    const content = data?.choices?.[0]?.message?.content;
    if (!content) {
      return res.status(500).json({ error: 'No response text returned', details: data });
    }

    const reasoning = String(data?.choices?.[0]?.message?.reasoning_content || '').trim();
    return res.status(200).json({ content, ...(reasoning ? { reasoning } : {}) });
  } catch (error) {
    // Node's fetch buries the real network reason (ECONNRESET / ENOTFOUND / ETIMEDOUT)
    // in error.cause — surface it, or "fetch failed" is all anyone ever sees.
    const cause = [error.cause?.code, error.cause?.message].filter(Boolean).join(' ');
    const reason = cause ? `${error.message} (${cause})` : error.message;
    console.error('[seed] request failed:', reason);
    return res.status(500).json({ error: reason });
  }
}

export default seedHandler;
