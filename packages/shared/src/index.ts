// Core types
import type { CloudProvider, Model3DFormat, RuntimeType } from './types/index.js';

export * from './types/index.js';
export * from './skillExecution.js';
export * from './studioOperations.js';
export * from './workflowNodes.js';
export * from './template.js';
export * from './branch.js';
export * from './runtimeServices.js';
export * from './dashboardRange.js';
export * from './cron.js';
export * from './jobTriggers.js';
export * from './jobEvents.js';
export * from './defined.js';
export * from './ids.js';
export * from './converters.js';
export * from './skillHttp.js';
export * from './skillVersions.js';
export * from './responseConverters.js';
export * from './groupChatLimits.js';
export * from './emailProviders.js';
export * from './socialPlatforms.js';
export * from './craftApps.js';
export * from './emailThreadParser.js';
export * from './authPolicy.js';
export * from './securityPolicy.js';
export * from './roles.js';
export * from './workflowFormat.js';
export * from './projects.js';
export * from './modelMetadata.js';
export * from './modelRole.js';
export * from './projectInfo.js';
export * from './inboxRules.js';
export * from './seed.js';
export * from './schemas/index.js';

// Constants
export const MODALITIES = {
  text: {
    id: 'text',
    // The panel was renamed Chat (the route stays `/text`). This label is the
    // shared registry's name for the modality, so it must match the app's
    // `VIEW_LABELS.text` — the two used to disagree.
    label: 'Chat',
    icon: 'MessageSquare',
    description: 'Chat and text generation with LLMs',
  },
  image: {
    id: 'image',
    label: 'Image',
    icon: 'Image',
    description: 'Text-to-image and image-to-image generation',
  },
  audio: {
    id: 'audio',
    label: 'Audio',
    icon: 'Music',
    description: 'Speech-to-text and text-to-speech',
  },
  video: {
    id: 'video',
    label: 'Video',
    icon: 'Video',
    description: 'Text-to-video and image-to-video generation',
  },
  '3d': {
    id: '3d',
    label: '3D Models',
    icon: 'Box',
    description: 'Text-to-3D and image-to-3D model generation',
  },
} as const;

/**
 * The cloud catalogue — every provider the Studio knows about.
 *
 * A row here is **not** a promise that the provider generates. `implemented` says whether an
 * adapter exists, and the Integrations panel renders a provider without one as "no adapter yet"
 * rather than offering a key field that can only produce a 404 at generation time. That is the
 * same rule the runtime union follows (`a1111`/`svd`/`animatediff` were removed for it) and the
 * one `docs/context/integrations.md` documents.
 *
 * `baseUrl` is the provider's own default. A stored `baseUrl` overrides it — that is how a
 * self-hosted proxy or a regional endpoint is pointed at without a code change.
 */
export const CLOUD_PROVIDERS = {
  openai: {
    id: 'openai',
    name: 'OpenAI',
    supportedModalities: ['text', 'image', 'audio'],
    implemented: true,
    baseUrl: 'https://api.openai.com/v1',
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    supportedModalities: ['text'],
    implemented: true,
    baseUrl: 'https://api.anthropic.com/v1',
  },
  deepseek: {
    id: 'deepseek',
    name: 'Deepseek',
    supportedModalities: ['text'],
    implemented: true,
    baseUrl: 'https://api.deepseek.com/v1',
  },
  'stability-ai': {
    id: 'stability-ai',
    name: 'Stability AI',
    supportedModalities: ['image'],
    implemented: true,
    baseUrl: 'https://api.stability.ai',
  },
  elevenlabs: {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    supportedModalities: ['audio'],
    implemented: true,
    baseUrl: 'https://api.elevenlabs.io',
  },
  replicate: {
    id: 'replicate',
    name: 'Replicate',
    supportedModalities: [],
    implemented: false,
    baseUrl: 'https://api.replicate.com/v1',
    note: 'Replicate runs arbitrary model versions through a create-then-poll job, which is a different shape from a chat request. No adapter yet.',
  },
  'fal-ai': {
    id: 'fal-ai',
    name: 'Fal.ai',
    supportedModalities: [],
    implemented: false,
    baseUrl: 'https://fal.run',
    note: 'Fal.ai is a queue-based runner with a per-model schema. No adapter yet.',
  },
  'together-ai': {
    id: 'together-ai',
    name: 'Together.ai',
    supportedModalities: ['text'],
    implemented: true,
    baseUrl: 'https://api.together.xyz/v1',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    supportedModalities: ['text'],
    implemented: true,
    baseUrl: 'https://openrouter.ai/api/v1',
  },
  opencode: {
    id: 'opencode',
    name: 'OpenCode Console',
    supportedModalities: ['text'],
    implemented: true,
    baseUrl: 'https://opencode.ai/inference/openai/v1',
    docsUrl: 'https://opencode.ai/docs/zen/',
  },
  'opencode-go': {
    id: 'opencode-go',
    name: 'OpenCode Go',
    supportedModalities: ['text'],
    implemented: true,
    baseUrl: 'https://opencode.ai/inference/go/v1',
    docsUrl: 'https://opencode.ai/docs/go/',
    note: 'A monthly subscription ($10 / $40) on the same OpenAI-compatible gateway. Go asks clients to identify themselves and send a session id; Studio sends both.',
  },
  cline: {
    id: 'cline',
    name: 'Cline',
    supportedModalities: ['text'],
    implemented: true,
    baseUrl: 'https://api.cline.bot/api/v1',
    docsUrl: 'https://docs.cline.bot/api/getting-started',
  },
} as const;

/**
 * Narrow a value to a `CloudProvider`.
 *
 * The catalogue above is the runtime list, so this is the one place that can answer
 * "is this provider id one the app knows?" without a cast at every call site — the
 * workflow runner reads `node.config.cloudProvider` out of an untyped JSON blob, and a
 * provider id that is not in the catalogue must resolve to nothing rather than to a
 * registry miss dressed as a supported provider.
 */
export function isCloudProvider(value: unknown): value is CloudProvider {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CLOUD_PROVIDERS, value);
}

/**
 * Kokoro's `model_type`.
 *
 * The built-in audio engine has to treat this family specially on both sides:
 * transformers.js's `text-to-audio` pipeline has no candidate class for it (so the
 * adapter drives the model class directly), it ships its voices as
 * `voices/<name>.bin` packs, and its speed is a model parameter — pitch is
 * preserved — rather than the resampling every other TTS family gets.
 */
export const KOKORO_MODEL_TYPE = 'style_text_to_speech_2';

export const RUNTIME_LABELS: Record<RuntimeType, string> = {
  'llama-cpp': 'Built-in (llama.cpp)',
  ollama: 'Ollama',
  transformers: 'Built-in (transformers.js)',
  comfyui: 'ComfyUI',
  unsloth: 'Unsloth',
  'qwen3-asr': 'Qwen3 ASR',
  'qwen3-tts': 'Qwen3 TTS',
  'openai-compatible': 'OpenAI-compatible server',
};

export const DEFAULT_RUNTIME_ENDPOINTS = {
  ollama: 'http://localhost:11434',
  comfyui: 'http://localhost:8188',
  unsloth: 'http://localhost:8888',
  qwen3Audio: 'http://localhost:8001',
} as const;

/**
 * Last-resort cloud model ids, used when a provider's live `/models` call
 * fails (offline machine, bad key, rate limit). Deliberately small — the UI
 * also accepts a free-form custom model id.
 */
export const CLOUD_PROVIDER_FALLBACK_MODELS: Partial<Record<CloudProvider, string[]>> = {
  openai: ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'gpt-3.5-turbo'],
  anthropic: ['claude-3-5-sonnet-20241022', 'claude-3-opus-20240229', 'claude-3-haiku-20240307'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  openrouter: ['openai/gpt-4o-mini', 'anthropic/claude-3.5-sonnet'],
  // Curated from each provider's own published list, for the case where its `/models` call
  // fails (offline machine, bad key). The picker also accepts a free-form id, so a list that
  // ages badly is an inconvenience rather than a dead end.
  'together-ai': ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'Qwen/Qwen2.5-72B-Instruct-Turbo'],
  opencode: ['gpt-5.5'],
  'opencode-go': ['kimi-k3', 'glm-5.3'],
  cline: ['anthropic/claude-sonnet-4-6', 'minimax/minimax-m2.5'],
  // The two adapters with no `/models` call: the id selects the service (Stability) or the
  // model in the request body (ElevenLabs), so these are the values that actually work.
  'stability-ai': ['stable-image-core', 'stable-image-sd3', 'stable-image-ultra'],
  elevenlabs: ['eleven_multilingual_v2', 'eleven_turbo_v2'],
};

export const DEFAULT_TEXT_PARAMS = {
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  repeatPenalty: 1.1,
  maxTokens: 2048,
} as const;

export const DEFAULT_MEMORY_CONFIG = {
  enabled: false,
  mode: 'window' as const,
  windowSize: 50,
  summaryFrequency: 30,
} as const;

export const DEFAULT_IMAGE_PARAMS = {
  steps: 20,
  cfgScale: 7.5,
  sampler: 'euler',
  scheduler: 'normal',
  width: 512,
  height: 512,
  batchSize: 1,
} as const;

export const DEFAULT_AUDIO_PARAMS = {
  language: 'auto',
  speed: 1.0,
  pitch: 1.0,
  outputFormat: 'wav',
} as const;

export const DEFAULT_VIDEO_PARAMS = {
  steps: 15,
  cfgScale: 5,
  sampler: 'uni_pc',
  scheduler: 'simple',
  width: 768,
  height: 512,
  frames: 16,
  fps: 20,
} as const;

export const DEFAULT_3D_PARAMS = {
  steps: 25,
  cfgScale: 7.5,
  // No default seed: leaving it out means "let the runtime pick", which is the
  // only way to express that under `exactOptionalPropertyTypes`.
  format: 'glb' as Model3DFormat,
  textureResolution: 1024,
  batchSize: 1,
  guidanceScale: 7.5,
  octreeResolution: 256,
  denoisingStrength: 1.0,
} as const;
