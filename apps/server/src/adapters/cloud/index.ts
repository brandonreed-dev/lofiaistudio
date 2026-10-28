import type {
  CloudProvider,
  Modality,
  TextGenerationParams,
  ImageGenerationParams,
  VideoGenerationParams,
  ChatMessage,
  CloudCatalogModel,
  GenerationTokenUsage,
} from '@lofiaistudio/shared';
import { OpenAIAdapter } from './openai.js';
import { AnthropicAdapter } from './anthropic.js';
import { DeepseekAdapter } from './deepseek.js';
import { OpenRouterAdapter } from './openrouter.js';
import { TogetherAiAdapter } from './togetherAi.js';
import { OpenCodeAdapter } from './opencode.js';
import { ClineAdapter } from './cline.js';
import { StabilityAiAdapter } from './stabilityAi.js';
import { ElevenLabsAdapter } from './elevenLabs.js';

// ============================================
// Cloud Adapter Interface
// ============================================

export interface CloudAdapter {
  readonly provider: CloudProvider;
  readonly name: string;
  readonly supportedModalities: Modality[];

  // Connection / validation
  validateConnection(): Promise<boolean>;

  /**
   * Live model catalog for this provider (its `/models` endpoint), when the
   * provider exposes one. Optional: the UI falls back to a curated list.
   */
  listModels?(): Promise<CloudCatalogModel[]>;

  // Text generation
  chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: (usage: GenerationTokenUsage) => void,
  ): Promise<string>;

  complete(
    modelId: string,
    prompt: string,
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: (usage: GenerationTokenUsage) => void,
  ): Promise<string>;

  // Image generation (for providers that support it)
  textToImage?(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    params: ImageGenerationParams,
  ): Promise<{ images: string[]; seeds: number[] }>;

  // Speech-to-text and text-to-speech (OpenAI-compatible providers).
  transcribe?(
    modelId: string,
    audioData: string,
    params: { language?: string; translate?: boolean },
  ): Promise<{ text: string }>;

  synthesize?(
    modelId: string,
    text: string,
    params: { speed?: number; pitch?: number; outputFormat?: string; voice?: string },
  ): Promise<{ audioData: string }>;

  /**
   * Video generation, for providers that offer it.
   *
   * No provider in the catalog does today, so nothing implements these — they exist
   * so the video route can go through `runStudioResponse` and gain cloud parity the
   * moment one does, rather than needing the route rewritten again.
   */
  textToVideo?(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    params: VideoGenerationParams,
  ): Promise<{ videoFile: string; duration: number; frames: number }>;

  imageToVideo?(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    referenceImage: string,
    params: VideoGenerationParams,
  ): Promise<{ videoFile: string; duration: number; frames: number }>;
}

// ============================================
// Cloud Adapter Registry
// ============================================

export class CloudAdapterRegistry {
  private adapters: Map<CloudProvider, CloudAdapter> = new Map();

  register(adapter: CloudAdapter): void {
    this.adapters.set(adapter.provider, adapter);
  }

  /**
   * Replace every registered adapter in place.
   *
   * Used when stored API keys change: the registry instance identity stays
   * stable so routes that captured it at startup immediately see the update
   * (no server restart required).
   */
  replaceAll(adapters: CloudAdapter[]): void {
    this.adapters.clear();
    for (const adapter of adapters) {
      this.register(adapter);
    }
  }

  get(provider: CloudProvider): CloudAdapter | undefined {
    return this.adapters.get(provider);
  }

  getAll(): CloudAdapter[] {
    return Array.from(this.adapters.values());
  }

  getForModality(modality: Modality): CloudAdapter[] {
    return this.getAll().filter((a) => a.supportedModalities.includes(modality));
  }
}

// ============================================
// Factory
// ============================================

/**
 * Build the cloud adapters for the given (decrypted) API keys.
 *
 * Uses static imports — this module is ESM (`"type": "module"` /
 * `module: NodeNext`), where `require()` is not defined, so the previous
 * `require('./openai.js')` calls threw as soon as a key was configured.
 *
 * `enabled` is the stored per-provider flag (`CloudProviderConfig.enabled`). Absent means on, so
 * a row written before the switch existed keeps working; `false` leaves the provider out of the
 * registry entirely, which is what makes the Integrations panel's switch real rather than a
 * label. Every listed provider here has an adapter — the catalogue's `implemented: false` rows
 * (replicate, fal-ai) are deliberately absent.
 */
export function createCloudAdapters(
  apiKeys: Record<string, string>,
  baseUrls: Record<string, string | undefined> = {},
  enabled: Record<string, boolean | undefined> = {},
): CloudAdapter[] {
  const adapters: CloudAdapter[] = [];
  /** A key that exists and a provider that is not switched off. */
  const on = (provider: CloudProvider): boolean => Boolean(apiKeys[provider]) && enabled[provider] !== false;

  if (on('openai')) {
    adapters.push(new OpenAIAdapter(apiKeys.openai!, baseUrls.openai));
  }

  if (on('anthropic')) {
    adapters.push(new AnthropicAdapter(apiKeys.anthropic!, baseUrls.anthropic));
  }

  if (on('deepseek')) {
    adapters.push(new DeepseekAdapter(apiKeys.deepseek!, baseUrls.deepseek));
  }

  if (on('openrouter')) {
    adapters.push(new OpenRouterAdapter(apiKeys.openrouter!, baseUrls.openrouter));
  }

  if (on('together-ai')) {
    adapters.push(new TogetherAiAdapter(apiKeys['together-ai']!, baseUrls['together-ai']));
  }

  if (on('opencode')) {
    adapters.push(new OpenCodeAdapter('console', apiKeys.opencode!, baseUrls.opencode));
  }

  if (on('opencode-go')) {
    adapters.push(new OpenCodeAdapter('go', apiKeys['opencode-go']!, baseUrls['opencode-go']));
  }

  if (on('cline')) {
    adapters.push(new ClineAdapter(apiKeys.cline!, baseUrls.cline));
  }

  if (on('stability-ai')) {
    adapters.push(new StabilityAiAdapter(apiKeys['stability-ai']!, baseUrls['stability-ai']));
  }

  if (on('elevenlabs')) {
    adapters.push(new ElevenLabsAdapter(apiKeys.elevenlabs!, baseUrls.elevenlabs));
  }

  return adapters;
}

export function createCloudAdapterRegistry(
  apiKeys: Record<string, string>,
  baseUrls: Record<string, string | undefined> = {},
  enabled: Record<string, boolean | undefined> = {},
): CloudAdapterRegistry {
  const registry = new CloudAdapterRegistry();
  registry.replaceAll(createCloudAdapters(apiKeys, baseUrls, enabled));
  return registry;
}
