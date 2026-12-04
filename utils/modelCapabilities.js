// Model capability registry — keyed by SLOT, not by endpoint id. Endpoint ids are
// deployment-specific (env-configured, account-scoped `ep-…` values), so a literal
// id key would silently stop matching on any other account. getModelCapabilities()
// resolves the caller's model id back to its slot at LOOKUP time via the same
// env-backed registry the routes use.
import { resolveModelId, reasonerOptionOfId, IMAGE_REF_CAP, RES_BY_MODEL, draftFinalsOf, videoTraits } from './film/suiteConfig';

// What a slot's own traits in suiteConfig already say, read from there: reference-image cap,
// resolutions (as the API spells them, lowercase), draft mode, first/last-frame control.
const imageCaps = (slot) => ({ max_ref_images: IMAGE_REF_CAP[slot] });
const videoCaps = (slot) => ({
    resolutions: RES_BY_MODEL[slot].map((r) => r.toLowerCase()),
    supports_draft: draftFinalsOf(slot).length > 0,
    supports_first_frame: videoTraits(slot).keyframes,
    supports_last_frame: videoTraits(slot).keyframes,
});

const SLOT_CAPABILITIES = {
    // --- SEEDREAM (IMAGE) ---
    // Seedream 5.0 Lite (Tools → Image default).
    seedream: {
        sizes: ['2K', '4K'],
        optimize_prompt_modes: ['standard'],
        sequential_generation: true,
        guidance_scale: false,
        supports_watermark: true,
        output_format: true,
        ...imageCaps('seedream'),
    },
    // Seedream 5.0 Pro — output area caps at 2048² (4.19MP): no 4K, so explicit
    // sub-cap sizes.
    // 'thinking' = optimize_prompt_options {thinking:'enabled'}.
    seedreamPro: {
        sizes: ['2560x1440', '1440x2560', '2048x2048'],
        optimize_prompt_modes: ['standard', 'thinking'],
        sequential_generation: true,
        guidance_scale: false,
        supports_watermark: true,
        output_format: false,
        ...imageCaps('seedreamPro'),
    },

    // Seedream 5.5 — the 2K preset, or any WxH up to 3840x2160 (8.3MP: 4K goes as
    // explicit sizes); takes no thinking field at all.
    seedream55: {
        sizes: ['2K', '3840x2160', '2160x3840', '2880x2880'],
        optimize_prompt_modes: [],
        sequential_generation: true,
        guidance_scale: false,
        supports_watermark: true,
        output_format: true,
        ...imageCaps('seedream55'),
    },

    // --- SEEDANCE (VIDEO) ---
    // Seedance 2.0 (default)
    seedance: {
        ...videoCaps('seedance'),
        ratios: ['16:9', '9:16', '1:1', '21:9'],
        supports_audio: true,
        supports_ref_images: true,
        supports_ref_videos: true,
        supports_ref_audios: true,
    },
    // Seedance 2.0 Fast — faster than the default.
    seedanceFast: {
        ...videoCaps('seedanceFast'),
        ratios: ['16:9', '9:16', '1:1', '21:9'],
        supports_audio: true,
        supports_ref_images: true,
        supports_ref_videos: true,
        supports_ref_audios: true,
    },
    // Seedance 2.5 — 30s single takes, 30 image + 10 video + 10
    // audio refs. It DOES take role first_frame/last_frame: that form is exact and LOCKS
    // the output ratio to the first-frame image, while designating a reference_image in
    // the prompt ("Image 1 is the first frame") is approximate and leaves ratio alone.
    // The SHOT card offers both — see data.keyframeMode.
    seedance25: {
        ...videoCaps('seedance25'),
        ratios: ['adaptive', '16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
        supports_audio: true,
        supports_ref_images: true,
        supports_ref_videos: true,
        supports_ref_audios: true,
    },
    // Seedance 2.5 Premium — 2.5's capability set, plus 4K output.
    seedance25Premium: {
        ...videoCaps('seedance25Premium'),
        ratios: ['adaptive', '16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
        supports_audio: true,
        supports_ref_images: true,
        supports_ref_videos: true,
        supports_ref_audios: true,
    },
    // Seedance 2.0 Mini — cheaper/faster.
    seedanceMini: {
        ...videoCaps('seedanceMini'),
        ratios: ['16:9', '9:16', '1:1', '21:9'],
        supports_audio: true,
        supports_ref_images: true,
        supports_ref_videos: true,
        supports_ref_audios: true,
    },

    // --- LLM / AI ANALYSIS ---
    reasoner: {
        input_modalities: ['text', 'image', 'video', 'audio'],
        supportsImage: true,
        supportsVideo: true,
    },
};

// PUBLIC catalog names — portable across accounts (standard model names, never
// account-scoped endpoint ids), so a literal key is safe here.
const CATALOG_CAPABILITIES = {
    'seedream-5-0-260128': {
        sizes: ['2K', '3K', '4K', 'Custom'],
        optimize_prompt_modes: ['standard'],
        sequential_generation: true,
        guidance_scale: false,
        supports_watermark: true,
        output_format: true,
        max_ref_images: 14,
    },
};

export const DEFAULT_CAPABILITIES = {
    // Seedream defaults
    sizes: ['2K', '4K', 'Custom'],
    optimize_prompt_modes: ['standard'],
    sequential_generation: false,
    guidance_scale: false,
    supports_watermark: true,
    output_format: false,

    // Seedance defaults
    resolutions: ['480p', '720p', '1080p', '4k'],
    ratios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'],
    supports_audio: true,
    supports_draft: false,
    supports_ref_images: true,
    supports_ref_videos: true,
    supports_ref_audios: true,
    supports_last_frame: false,
    supports_first_frame: false,

    // LLM defaults
    input_modalities: ['text', 'image', 'video'],
};

// Does this LLM take a deep-reasoning effort? Only configured planner slots are used,
// and each declares it (its endpoint was probed — Seed-SC's rejects effort).
export const supportsReasoningEffort = (modelId) => !!reasonerOptionOfId(modelId)?.effort;

// Always returns an object (DEFAULT_CAPABILITIES when the id is unknown/unset).
export const getModelCapabilities = (modelId) => {
    const id = String(modelId || '');
    if (!id) return DEFAULT_CAPABILITIES;
    for (const [slot, caps] of Object.entries(SLOT_CAPABILITIES)) {
        if (resolveModelId(slot) === id) return caps;
    }
    return CATALOG_CAPABILITIES[id] || DEFAULT_CAPABILITIES;
};
