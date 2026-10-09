import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { legacyEncryptSecret } from '../test-utils/legacyCipher.js';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';

/**
 * `cloudProviderRegistry` is the point where stored (encrypted) cloud keys are
 * turned into live adapters. It is also the one-time migration site for keys
 * written before the AES-256-GCM change, so both behaviors are pinned here.
 */

const configDir = mkdtempSync(join(tmpdir(), 'lofiai-cloud-registry-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.CLOUD_ENCRYPTION_KEY = 'registry-test-key';

const { refreshCloudAdapterRegistry, resetCloudAdapterRegistry } = await import('./cloudProviderRegistry.js');
const { dbOperations } = await import('../db/index.js');
const { decrypt, encrypt } = await import('./cloudKeys.js');

type StoredProvider = { id: string; name?: string; apiKey?: string };

const storedProvider = (id: string) =>
  dbOperations.getCollection<StoredProvider>('cloudProviders').find((p) => p.id === id);

describe('cloudProviderRegistry', () => {
  beforeEach(() => {
    dbOperations.setCollection('cloudProviders', []);
    resetCloudAdapterRegistry();
  });

  afterAll(async () => {
    await cleanupIsolatedStore(configDir);
  });

  it('re-encrypts a legacy key in place on first use', () => {
    const legacy = legacyEncryptSecret('sk-legacy-openai', 'registry-test-key');
    dbOperations.addToCollection('cloudProviders', { id: 'openai', name: 'OpenAI', apiKey: legacy });

    const registry = refreshCloudAdapterRegistry();

    const after = storedProvider('openai');
    expect(after?.apiKey).not.toBe(legacy);
    expect(after?.apiKey?.startsWith('enc:v1:')).toBe(true);
    expect(decrypt(after!.apiKey!)).toBe('sk-legacy-openai');
    // The adapter is built from the migrated key.
    expect(registry.get('openai')).toBeDefined();
  });

  it('leaves an already-versioned key untouched', () => {
    const modern = encrypt('sk-modern-openai');
    dbOperations.addToCollection('cloudProviders', { id: 'openai', name: 'OpenAI', apiKey: modern });

    refreshCloudAdapterRegistry();

    expect(storedProvider('openai')?.apiKey).toBe(modern);
  });

  it('builds no adapter for a provider without a key', () => {
    dbOperations.addToCollection('cloudProviders', { id: 'anthropic', name: 'Anthropic' });

    const registry = refreshCloudAdapterRegistry();

    expect(registry.get('anthropic')).toBeUndefined();
  });

  it('keeps one stable registry instance across refreshes', () => {
    const first = refreshCloudAdapterRegistry();
    const second = refreshCloudAdapterRegistry();
    expect(second).toBe(first);
  });
});
