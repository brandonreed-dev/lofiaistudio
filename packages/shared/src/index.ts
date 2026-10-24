// Core types
import type { CloudProvider, Model3DFormat, RuntimeType } from './types/index.js';

export * from './types/index.js';
export * from './runtimeServices.js';
export * from './dashboardRange.js';
export * from './cron.js';
export * from './jobTriggers.js';
export * from './jobEvents.js';
export * from './defined.js';
export * from './converters.js';
export * from './skillHttp.js';
export * from './skillVersions.js';
export * from './responseConverters.js';
export * from './groupChatLimits.js';
export * from './emailProviders.js';
export * from './emailThreadParser.js';
export * from './authPolicy.js';
export * from './securityPolicy.js';
export * from './roles.js';
export * from './workflowFormat.js';
export * from './modelMetadata.js';
export * from './projectInfo.js';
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

export const CLOUD_PROVIDERS = {
  openai: {
    id: 'openai',
    name: 'OpenAI',
    supportedModalities: ['text', 'image', 'audio'],
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    supportedModalities: ['text'],
  },
  deepseek: {
    id: 'deepseek',
    name: 'Deepseek',
    supportedModalities: ['text'],
  },
  'stability-ai': {
    id: 'stability-ai',
    name: 'Stability AI',
    supportedModalities: ['image', 'video'],
  },
  elevenlabs: {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    supportedModalities: ['audio'],
  },
  replicate: {
    id: 'replicate',
    name: 'Replicate',
    supportedModalities: ['text', 'image', 'audio', 'video'],
  },
  'fal-ai': {
    id: 'fal-ai',
    name: 'Fal.ai',
    supportedModalities: ['image', 'audio', 'video'],
  },
  'together-ai': {
    id: 'together-ai',
    name: 'Together.ai',
    supportedModalities: ['text', 'image'],
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    supportedModalities: ['text'],
  },
} as const;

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
