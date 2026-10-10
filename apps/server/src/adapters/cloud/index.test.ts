import { describe, expect, it } from 'vitest';
import { CloudAdapterRegistry, createCloudAdapters, createCloudAdapterRegistry } from './index.js';

/**
 * The factory used to call `require()` inside an ESM module, which threw as
 * soon as an API key was configured. These tests pin the static-import
 * behavior and the in-place refresh used when keys change.
 */
describe('createCloudAdapters / createCloudAdapterRegistry', () => {
  it('registers an adapter for every provider that has a key', () => {
    const registry = createCloudAdapterRegistry({ openai: 'sk-test', openrouter: 'or-test' });

    expect(registry.get('openai')).toBeDefined();
    expect(registry.get('openrouter')).toBeDefined();
    // No key → no adapter (the UI reports it as "not configured").
    expect(registry.get('anthropic')).toBeUndefined();
    expect(registry.get('deepseek')).toBeUndefined();
  });

  it('returns no adapters when nothing is configured', () => {
    expect(createCloudAdapters({})).toEqual([]);
    expect(createCloudAdapterRegistry({}).getAll()).toEqual([]);
  });

  it('replaceAll swaps the adapter set in place, keeping the instance identity', () => {
    const registry = new CloudAdapterRegistry();
    expect(registry.get('openai')).toBeUndefined();

    registry.replaceAll(createCloudAdapters({ openai: 'sk-test' }));
    expect(registry.get('openai')).toBeDefined();

    // Rotating/removing a key replaces the set without a new registry object,
    // so routes that captured the registry at startup see the change.
    registry.replaceAll(createCloudAdapters({ anthropic: 'sk-ant' }));
    expect(registry.get('openai')).toBeUndefined();
    expect(registry.get('anthropic')).toBeDefined();
    expect(registry.getAll()).toHaveLength(1);
  });
});
