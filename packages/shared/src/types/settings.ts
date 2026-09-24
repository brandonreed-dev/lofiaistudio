// ============================================
// Settings Types
// ============================================

import type { CloudProviderConfig } from './modality.js';
import type { TextGenerationParams, ImageGenerationParams, AudioParams, VideoGenerationParams } from './params.js';

export interface AppSettings {
  runtimes: {
    ollama?: string;
    comfyui?: string;
    /** Unsloth Desktop local API (OpenAI-compatible; default :8888). */
    unsloth?: string;
    /** `sk-unsloth-…` key created in the Unsloth app (optional on keyless installs). */
    unslothApiKey?: string;
    qwen3Audio?: string;
    a1111?: string;
  };
  outputDir: string;
  theme: 'light' | 'dark' | 'system';
  cloudProviders: CloudProviderConfig[];
  defaultParams: {
    text?: TextGenerationParams;
    image?: ImageGenerationParams;
    audio?: AudioParams;
    video?: VideoGenerationParams;
  };
}