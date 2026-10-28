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
  | 'together-ai'
  /** OpenCode Console — pay-as-you-go gateway, OpenAI-compatible. */
  | 'opencode'
  /** OpenCode Go — the same gateway with a monthly subscription. */
  | 'opencode-go'
  /** Cline's public OpenAI-compatible Chat Completions API. */
  | 'cline';

export interface CloudProviderConfig {
  id: CloudProvider;
  name: string;
  apiKey?: string;
  baseUrl?: string;
  supportedModalities: Modality[];
  /**
   * Stored on/off flag, honoured by `createCloudAdapters`.
   *
   * Absent means enabled: a provider row written before the flag existed keeps working, and
   * turning one off is a real write rather than a UI-only state. Only providers whose id has an
   * adapter can be switched on at all — see `CLOUD_PROVIDERS[].implemented`.
   */
  enabled?: boolean;
}

// ============================================
// Runtime Types (shared across multiple domains)
// ============================================

/**
 * Local runtimes the Studio can route inference through.
 *
 * Every member must have a registered adapter in `apps/server/src/adapters` —
 * `a1111`, `svd` and `animatediff` used to be listed here with no implementation,
 * so selecting one could only ever fail. Add the id back alongside its adapter.
 */
export type RuntimeType =
  | 'ollama'
  | 'llama-cpp'
  | 'transformers'
  | 'comfyui'
  | 'unsloth'
  | 'qwen3-asr'
  | 'qwen3-tts'
  /**
   * Any server speaking the OpenAI HTTP surface (`/v1/models`, `/v1/chat/completions`) —
   * LM Studio, `llama.cpp --server`, vLLM. Added for the Servers panel's "Add server":
   * Studio has no dedicated adapter for those, but they are all one protocol, so one
   * adapter with a configurable endpoint covers them.
   */
  | 'openai-compatible';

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
