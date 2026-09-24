// ============================================
// Modality Types
// ============================================

export type Modality = 'text' | 'image' | 'audio' | 'video' | '3d';

export interface ModalityConfig {
  id: Modality;
  label: string;
  icon: string;
  description: string;
}

// ============================================
// Execution Mode Types
// ============================================

export type ExecutionMode = 'local' | 'cloud';

export interface ExecutionModeState {
  mode: ExecutionMode;
  provider?: CloudProvider;
}

export type CloudProvider =
  | 'openai'
  | 'anthropic'
  | 'deepseek'
  | 'openrouter'
  | 'stability-ai'
  | 'elevenlabs'
  | 'replicate'
  | 'fal-ai'
  | 'together-ai';

export interface CloudProviderConfig {
  id: CloudProvider;
  name: string;
  apiKey?: string;
  baseUrl?: string;
  supportedModalities: Modality[];
}

// ============================================
// Runtime Types (shared across multiple domains)
// ============================================

export type RuntimeType =
  | 'ollama'
  | 'llama-cpp'
  | 'transformers'
  | 'comfyui'
  | 'unsloth'
  | 'a1111'
  | 'qwen3-asr'
  | 'qwen3-tts'
  | 'svd'
  | 'animatediff';

// ============================================
// Provider Types (unified local runtimes + cloud APIs)
// ============================================

/** Where a provider runs: on this machine, or behind a cloud API. */
export type ProviderKind = 'local' | 'cloud';

/**
 * Every id the app can route inference through: a local runtime adapter
 * (`RuntimeType`) or a cloud API (`CloudProvider`). Users pick one of these
 * *before* picking a model, so a model id is never ambiguous across runtimes.
 */
export type ProviderId = RuntimeType | CloudProvider;

/** UI-facing description of a provider. Returned by `GET /api/providers`. */
export interface ProviderDescriptor {
  id: ProviderId;
  kind: ProviderKind;
  /** Display name (see `RUNTIME_LABELS` / `CLOUD_PROVIDERS` in the shared index). */
  name: string;
  supportedModalities: Modality[];
  /** Local: adapter is connected. Cloud: an API key is configured. */
  connected: boolean;
  endpoint?: string;
  /** Models the provider currently advertises (local runtimes only). */
  modelCount?: number;
  requiresApiKey?: boolean;
}
