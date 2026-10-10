import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudAdapterRegistry } from '../adapters/cloud/index.js';
import { clearCloudModelCache, listCloudModels } from './cloudModelCatalog.js';

function registryWith(adapter?: unknown): CloudAdapterRegistry {
  return { get: () => adapter } as unknown as CloudAdapterRegistry;
}

function cloudAdapter(overrides: Record<string, unknown> = {}) {
  return {
    provider: 'openai',
    name: 'OpenAI',
    supportedModalities: ['text'],
    validateConnection: async () => true,
    chat: async () => '',
    complete: async () => '',
    ...overrides,
  };
}

describe('listCloudModels', () => {
  beforeEach(() => {
    clearCloudModelCache();
  });

  it('throws an actionable error when the provider has no key', async () => {
    await expect(listCloudModels(registryWith(undefined), 'openai', 'text')).rejects.toThrow('not configured');
  });

  it('rejects modalities the provider does not support', async () => {
    const adapter = cloudAdapter({ supportedModalities: ['text'] });
    await expect(listCloudModels(registryWith(adapter), 'openai', 'image')).rejects.toThrow('does not support image');
  });

  it('returns live models and caches them for subsequent calls', async () => {
    const listModels = vi.fn(async () => [
      { id: 'gpt-4o', name: 'gpt-4o', provider: 'openai', modality: 'text' },
      { id: 'gpt-4o-mini', name: 'gpt-4o-mini', provider: 'openai', modality: 'text' },
      { id: 'dall-e-3', name: 'dall-e-3', provider: 'openai', modality: 'image' },
    ]);
    const registry = registryWith(cloudAdapter({ listModels }));

    const first = await listCloudModels(registry, 'openai', 'text');
    // Image models are filtered out of a text request.
    expect(first.models.map((m) => m.id)).toEqual(['gpt-4o', 'gpt-4o-mini']);
    expect(first.degraded).toBe(false);

    const second = await listCloudModels(registry, 'openai', 'text');
    expect(second.models).toHaveLength(2);
    // Cached: the provider endpoint is hit once.
    expect(listModels).toHaveBeenCalledTimes(1);
  });

  it('falls back to the curated list when the provider call fails', async () => {
    const registry = registryWith(
      cloudAdapter({
        listModels: async () => {
          throw new Error('429 rate limited');
        },
      }),
    );

    const result = await listCloudModels(registry, 'openai', 'text');

    expect(result.degraded).toBe(true);
    expect(result.models.map((m) => m.id)).toContain('gpt-4o');
    expect(result.models.every((m) => m.provider === 'openai')).toBe(true);
  });

  it('falls back when the provider returns an empty catalog', async () => {
    const registry = registryWith(cloudAdapter({ listModels: async () => [] }));

    const result = await listCloudModels(registry, 'openai', 'text');

    expect(result.degraded).toBe(true);
    expect(result.models.length).toBeGreaterThan(0);
  });

  it('treats an adapter without listModels as degraded', async () => {
    const registry = registryWith(cloudAdapter());

    const result = await listCloudModels(registry, 'openai', 'text');

    expect(result.degraded).toBe(true);
    expect(result.models.length).toBeGreaterThan(0);
  });
});
