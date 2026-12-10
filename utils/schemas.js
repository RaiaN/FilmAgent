import { resolveModelId, REASONER_OPTIONS, reasonerSlotOf, imageOptionLabel, videoOptionLabel } from './film/suiteConfig';

// Seedream (image) endpoints for the Tools → Image dropdown. Endpoint ids
// come from the suite-config registry (ROOT_CONFIG.models) so the tab and the film suite
// share one source; `label` is the dropdown name. `.filter` drops any id not configured yet.
// LIVE lookups, evaluated at ACCESS time — model ids are env-configured with NO
// built-in defaults, and the browser only learns them when /api/film/config hydrates
// (applyDeployModels). A module-load capture here froze `null` into every dropdown
// ("model is required" on the Tools tabs even with a fully configured .env.local).
const seedreamEndpointsLive = () => [
    { value: resolveModelId('seedream55'), label: imageOptionLabel('seedream55') },
    { value: resolveModelId('seedreamPro'), label: imageOptionLabel('seedreamPro') },
].filter((o) => o.value);
const defaultSeedreamModel = () => seedreamEndpointsLive()[0]?.value || null; // first CONFIGURED endpoint — never a hardcoded id

// Seedance (video) endpoints for the Tools → Video dropdown. Endpoint ids come from
// the suite-config registry (ROOT_CONFIG.models) so they live in one place; `label`
// is the human name shown in the dropdown. `.filter` drops any id not configured yet.
const seedanceEndpointsLive = () => [
    { value: resolveModelId('seedance25'), label: videoOptionLabel('seedance25') },
    { value: resolveModelId('seedance25Flash'), label: videoOptionLabel('seedance25Flash') },
    { value: resolveModelId('seedance'), label: videoOptionLabel('seedance') },
].filter((o) => o.value);
const defaultSeedanceModel = () => seedanceEndpointsLive()[0]?.value || null; // first CONFIGURED endpoint — never a hardcoded id

// LLM Models — exactly the planner slots configured in .env.local (MODELARK_MODEL_REASONER*),
// named as in Project settings. Nothing is listed that the deployment did not configure.
const llmModelsLive = () => REASONER_OPTIONS
    .map((o) => ({ value: resolveModelId(o.key), label: o.label }))
    .filter((o) => o.value);
const defaultLlmModel = () => resolveModelId(reasonerSlotOf()) || llmModelsLive()[0]?.value || null;

export const baseSchemas = {
  seedream: {
    id: 'seedream',
    name: 'Seedream Image',
    description: 'Seedream images/generations',
    fields: [
      {
        key: 'model',
        label: 'Model',
        type: 'enum',
        get options() { return seedreamEndpointsLive(); },
        get defaultValue() { return defaultSeedreamModel(); },
        description: 'Seedream endpoint. 5.5 renders 4K UHD (3840×2160) and other aspect ratios up to 8.3 MP, with up to 10 reference images; Pro takes 10 refs but caps output area at 2048² (no 4K).',
      },
      {
        key: 'prompt',
        label: 'Prompt',
        type: 'text',
        required: true,
        description: 'Primary text prompt. Max ~600 words.',
      },
      {
        key: 'image',
        label: 'Reference Images',
        type: 'image-list',
        description: 'Optional reference images (URL or Base64) for multi-image blending. Up to 10.',
      },
      {
        key: 'size',
        label: 'Size',
        type: 'enum',
        options: ['2K', '4K'],
        defaultValue: '2K',
        description: 'Output resolution used by the workflow-style image payload.',
      },
    ],
    defaults: {
      get model() { return defaultSeedreamModel(); },
      prompt: 'A hero product shot of a premium skincare bottle on a minimal studio set.',
      size: '2K',
      image: [],
      parallelCount: 1,
    },
  },
  llm: {
    id: 'llm',
    name: 'AI Analysis',
    description: 'Multimodal AI for text, image, and video analysis.',
    fields: [
      {
        key: 'model',
        label: 'Model',
        type: 'enum',
        get options() { return llmModelsLive(); },
        get defaultValue() { return defaultLlmModel(); },
        description: 'LLM model id used for analysis.',
      },
      {
        key: 'prompt',
        label: 'Prompt',
        type: 'text',
        required: true,
        description: 'Text prompt for the analysis.',
      },
      {
        key: 'image',
        label: 'Image',
        type: 'image-list',
        description: 'Image to analyze.',
      },
      {
        key: 'video',
        label: 'Video',
        type: 'video-list', 
        description: 'Video to analyze.',
      },
    ],
    defaults: {
      get model() { return defaultLlmModel(); },
      reasoningEffort: '', // '' = the model's own default
      prompt: 'Describe this content.',
      image: [],
      video: [],
    },
  },
  seedance: {
    id: 'seedance',
    name: 'Seedance Video',
    description: 'Seedance video generation',
    fields: [
      {
        key: 'model',
        label: 'Model',
        type: 'enum',
        get options() { return seedanceEndpointsLive(); },
        get defaultValue() { return defaultSeedanceModel(); },
        description: 'Seedance endpoint used for video generation. 2.5 does takes up to 30 s at up to 4K, with Draft mode; 2.5 Flash up to 30 s at up to 720p; 2.0 up to 15 s at up to 4K.',
      },
      {
        key: 'prompt',
        label: 'Prompt',
        type: 'text',
        required: true,
        description: 'Text prompt describing the video content.',
      },
      {
        key: 'reference_image_refs',
        label: 'Reference Images',
        type: 'image-ref-list',
        description: 'Reference images in insertion order. Each entry is either a URL/local file or an Asset ID. Order is preserved in the API payload, so [Image 1] in your prompt maps to the first entry here.',
      },
      {
        key: 'reference_video_refs',
        label: 'Reference Videos',
        type: 'video-ref-list',
        description: 'Reference videos in insertion order. Each entry is either a URL/local file or an Asset ID.',
      },
      {
        key: 'reference_audios',
        label: 'Reference Audio',
        type: 'audio-list',
        description: 'Reference audio for generation. Use a public http(s) URL or upload a local file to be staged via TOS.',
      },
      {
        key: 'resolution',
        label: 'Resolution',
        type: 'enum',
        options: ['480p', '720p', '1080p', '4k'],
        defaultValue: '720p',
        description: 'Resolution of the output video. Seedance 2.5 and 2.0 render up to 4K; 2.5 Flash up to 720p.',
      },
      {
        key: 'ratio',
        label: 'Aspect Ratio',
        type: 'enum',
        options: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'],
        defaultValue: '16:9',
        description: 'Aspect ratio of the output video.',
      },
      {
        key: 'duration',
        label: 'Duration (seconds)',
        type: 'number',
        min: 0,
        max: 30,
        defaultValue: 'auto',
        description: 'Video duration, 0–30 s. 0 is Auto: no duration is sent and the model sets the length.',
      },
      {
        key: 'generate_audio',
        label: 'Generate Audio',
        type: 'boolean',
        defaultValue: true,
        description: 'Generate synchronized audio (1.5 pro only).',
      },
      {
        key: 'watermark',
        label: 'Watermark',
        type: 'boolean',
        defaultValue: false,
        description: 'Add watermark to output video.',
      },
    ],
    defaults: {
      get model() { return defaultSeedanceModel(); },
      prompt: 'A cinematic shot of a futuristic city with flying cars.',
      reference_image_refs: [],
      reference_video_refs: [],
      reference_audios: [],
      resolution: '720p',
      ratio: '16:9',
      duration: 'auto',
      parallelCount: 1,
      generate_audio: true,
      watermark: false,
    },
  },
  'film-agent': {
    id: 'film-agent',
    name: 'Film Agent',
    description: 'A freeform canvas for cinematic pre-production. Drop assets, then run agent layers — Mood Board, Character & Location Variations — to explore your film.',
    fields: [
      {
        key: 'idea',
        label: 'Film Idea',
        type: 'text',
        required: true,
        description: 'One- or two-sentence pitch. Genre, tone, and core conflict are all useful. The agent will expand this into a logline first.',
      },
      {
        key: 'language',
        label: 'Primary Language',
        type: 'enum',
        options: ['en', 'zh-CN', 'es', 'fr', 'de', 'ja', 'ko'],
        defaultValue: 'en',
        description: 'Language for dialogue, voice timbre, and on-screen text. Seedance 2.0 native audio renders in this language.',
      },
      {
        key: 'targetMinutes',
        label: 'Target Length (minutes)',
        type: 'enum',
        options: [3, 4, 5],
        defaultValue: 4,
        description: 'Total runtime. The shot list scales to fit.',
      },
    ],
    defaults: {
      idea: '',
      language: 'en',
      targetMinutes: 4,
      projectPath: '',
      projectId: null,
    },
  },
};

