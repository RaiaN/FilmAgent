import { getEndpointUrl, ARK_KEY_MISSING } from '../../utils/config';
import { arkKey } from '../../utils/server/cloudKeys';

// Seedream 5.5 endpoint — used when a request doesn't name a model.
// The Image tab sends the selected endpoint in the request body.
const DEFAULT_SEEDREAM_MODEL_ID = process.env.MODELARK_MODEL_SEEDREAM_55 || null; // REQUIRED via env — no built-in default

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '50mb',
    },
  },
};

async function seedreamHandler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  const {
    model, prompt, size, watermark, responseFormat, image,
    sequential_image_generation, sequential_image_generation_options,
    optimize_prompt_options, output_format, guidance_scale
  } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required' });
  }

  let token;

  try { token = await arkKey(); } catch (e) { return res.status(500).json({ error: e.message }); }
  if (!token) {
    return res.status(500).json({ error: ARK_KEY_MISSING });
  }

  // NO fallbacks: the model comes from the request or .env, the base URL from .env alone — else a clear error.
  if (!model && !DEFAULT_SEEDREAM_MODEL_ID) {
    return res.status(500).json({ error: "Model 'seedream55' is not configured — set MODELARK_MODEL_SEEDREAM_55 in .env.local (see .env.example)." });
  }
  let endpoint;
  try {
    endpoint = getEndpointUrl('image');
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }

  try {
    const payload = {
      model: model || DEFAULT_SEEDREAM_MODEL_ID, // guarded below
      prompt,
      size: size || '2K',
      watermark: watermark ?? false,
      response_format: responseFormat || 'url',
    };

    if (image) payload.image = image;
    
    // Sequential Generation
    if (sequential_image_generation) {
      payload.sequential_image_generation = sequential_image_generation;
      if (sequential_image_generation === 'auto' && sequential_image_generation_options) {
        payload.sequential_image_generation_options = sequential_image_generation_options;
      }
    }

    // Optimize Prompt (5.0/4.5/4.0)
    if (optimize_prompt_options) {
      payload.optimize_prompt = true; // arms the options block (per the Pro thinking doc)
      payload.optimize_prompt_options = optimize_prompt_options;
    }

    // Output Format (5.0-lite only)
    if (output_format) {
      payload.output_format = output_format;
    }

    // Guidance Scale (3.0 only)
    if (guidance_scale !== undefined && guidance_scale !== null) {
      payload.guidance_scale = guidance_scale;
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ error: 'Seedream request failed', details: data });
    }

    if (!data?.data || data.data.length === 0) {
      return res.status(500).json({ error: 'No image returned', details: data });
    }

    // Return all images
    return res.status(200).json({ 
      images: data.data, 
      imageUrl: data.data[0].url || null 
    });
  } catch (error) {
    return res.status(500).json({ error: 'Request failed', details: error.message });
  }
}

export default seedreamHandler;
