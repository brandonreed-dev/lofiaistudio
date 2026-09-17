import type { CloudProvider, Modality, TextGenerationParams, ImageGenerationParams, ChatMessage, CloudCatalogModel } from '@lofiaistudio/shared';
import { OpenAIAdapter } from './openai.js';
import { AnthropicAdapter } from './anthropic.js';
import { DeepseekAdapter } from './deepseek.js';
import { OpenRouterAdapter } from './openrouter.js';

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
    onToken?: (token: string) => void
  ): Promise<string>;

  complete(
    modelId: string,
    prompt: string,
    params: TextGenerationParams,
    onToken?: (token: string) => void
  ): Promise<string>;

  // Image generation (for providers that support it)
  textToImage?(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    params: ImageGenerationParams
  ): Promise<{ images: string[]; seeds: number[] }>;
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
 */
export function createCloudAdapters(
  apiKeys: Record<string, string>,
  baseUrls: Record<string, string | undefined> = {}
): CloudAdapter[] {
  const adapters: CloudAdapter[] = [];

  if (apiKeys.openai) {
    adapters.push(new OpenAIAdapter(apiKeys.openai, baseUrls.openai));
  }

  if (apiKeys.anthropic) {
    adapters.push(new AnthropicAdapter(apiKeys.anthropic, baseUrls.anthropic));
  }

  if (apiKeys.deepseek) {
    adapters.push(new DeepseekAdapter(apiKeys.deepseek, baseUrls.deepseek));
  }

  if (apiKeys.openrouter) {
    adapters.push(new OpenRouterAdapter(apiKeys.openrouter, baseUrls.openrouter));
  }

  return adapters;
}

export function createCloudAdapterRegistry(
  apiKeys: Record<string, string>,
  baseUrls: Record<string, string | undefined> = {}
): CloudAdapterRegistry {
  const registry = new CloudAdapterRegistry();
  registry.replaceAll(createCloudAdapters(apiKeys, baseUrls));
  return registry;
}