import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { CloudProviderConfig } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the cloud-provider routes.
 *
 * It was at 14.5% — 105 uncovered lines, the largest route gap left. Two things here
 * matter more than the CRUD: the API key must never come back out of the API, and a
 * key change has to rebuild the shared adapter registry so the new key is usable
 * without a server restart.
 *
 * The live model catalog is stubbed — the route's job is the envelope, and the
 * catalog has its own tests.
 */
vi.mock('../../services/cloudModelCatalog.js', () => ({
  listCloudModels: vi.fn(async () => ({ models: [{ id: 'gpt-4o', name: 'gpt-4o' }], degraded: false })),
}));

let createCloudProvidersRouter: typeof import('./cloudProviders.js').createCloudProvidersRouter;
let MASKED_KEY: typeof import('./cloudProviders.js').MASKED_KEY;
let cloudKeys: typeof import('../../services/cloudKeys.js');
let cloudModelCatalog: typeof import('../../services/cloudModelCatalog.js');
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

const RAW_KEY = 'sk-super-secret-value-1234';

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-cloudproviders-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createCloudProvidersRouter, MASKED_KEY } = await import('./cloudProviders.js'));
  cloudKeys = await import('../../services/cloudKeys.js');
  cloudModelCatalog = await import('../../services/cloudModelCatalog.js');
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/cloud-providers', createCloudProvidersRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/**
 * Stores a provider through the API. Deliberately not `async`: supertest's `.expect()`
 * lives on the request the verb returns, and awaiting first would drop it.
 */
function putProvider(id: string, body: Record<string, unknown>) {
  return apiRequest(app).put(`/api/cloud-providers/${id}`).send(body);
}

/** The stored record, read straight from the repository. */
function stored(id: string): CloudProviderConfig | undefined {
  return repos.cloudProviderRepository.list().find((provider) => provider.id === id);
}

describe('cloud provider key handling', () => {
  it('stores the key encrypted rather than in the clear', async () => {
    await putProvider('openai', { apiKey: RAW_KEY }).expect(200);

    const record = stored('openai');
    expect(record?.apiKey).toBeTruthy();
    expect(record?.apiKey).not.toBe(RAW_KEY);
    // It has to be reversible, or the adapter could never use it.
    expect(cloudKeys.decrypt(record!.apiKey!)).toBe(RAW_KEY);
  });

  it('never returns the raw key from the list endpoint', async () => {
    await putProvider('openai', { apiKey: RAW_KEY }).expect(200);

    const res = await apiRequest(app).get('/api/cloud-providers').expect(200);

    // The whole body, not just the field -- the key must not leak through a spread
    // somewhere else in the record either.
    expect(JSON.stringify(res.body)).not.toContain(RAW_KEY);
    // …and no fragment of the **ciphertext** either (S-7): the old mask was built by
    // slicing `enc:v1:<iv>.<tag>.<ct>`, so every provider read `enc:v1:...xxxx`.
    expect(JSON.stringify(res.body)).not.toContain('enc:v1:');
    const provider = (res.body.data as CloudProviderConfig[]).find((entry) => entry.id === 'openai');
    expect(provider?.apiKey).toBe(MASKED_KEY);
    expect((provider as unknown as { hasKey: boolean }).hasKey).toBe(true);
  });

  it('never returns the raw key from the single-provider endpoint', async () => {
    await putProvider('openai', { apiKey: RAW_KEY }).expect(200);

    const res = await apiRequest(app).get('/api/cloud-providers/openai').expect(200);

    expect(JSON.stringify(res.body)).not.toContain(RAW_KEY);
    expect(JSON.stringify(res.body)).not.toContain('enc:v1:');
    expect(res.body.data.apiKey).toBe(MASKED_KEY);
  });

  it('ignores a mask echoed back, instead of encrypting it over the stored key', async () => {
    // The panel's draft starts blank rather than with the mask, but a client that echoed a
    // read straight back would otherwise have replaced the credential with bullets.
    await putProvider('openai', { apiKey: RAW_KEY }).expect(200);
    const before = stored('openai')?.apiKey;

    await putProvider('openai', { apiKey: MASKED_KEY }).expect(200);

    expect(stored('openai')?.apiKey).toBe(before);
    expect(cloudKeys.decrypt(stored('openai')!.apiKey!)).toBe(RAW_KEY);
  });

  it('ignores the legacy `xxxx...yyyy` mask shape too', async () => {
    // A client built against the old mask (12 characters of ciphertext) may still send one
    // back on a stale draft; it must not be stored as a key.
    await putProvider('perplexity', { apiKey: RAW_KEY }).expect(200);
    const before = stored('perplexity')?.apiKey;

    await putProvider('perplexity', { apiKey: 'enc:v1:a...b123' }).expect(200);

    expect(stored('perplexity')?.apiKey).toBe(before);
  });

  it('refuses a key that is not a string', async () => {
    // A number or an object would be encrypted into nonsense; the validator names the field.
    const res = await putProvider('grok', { apiKey: 1234 as never }).expect(400);

    expect(res.body.error).toBe('apiKey must be a string');
  });

  it('reports no key at all when none is stored', async () => {
    await putProvider('deepseek', { name: 'DeepSeek' }).expect(200);

    const res = await apiRequest(app).get('/api/cloud-providers/deepseek').expect(200);

    // Absent, not an empty-string mask -- the UI keys off this to show "add a key".
    expect(res.body.data).not.toHaveProperty('apiKey');
    expect(res.body.data.hasKey).toBe(false);
  });

  it('keeps the stored key when an update does not carry one', async () => {
    // Changing only the base URL must not wipe the credential.
    await putProvider('anthropic', { apiKey: RAW_KEY }).expect(200);
    const before = stored('anthropic')?.apiKey;

    await putProvider('anthropic', { baseUrl: 'https://proxy.test' }).expect(200);

    expect(stored('anthropic')?.apiKey).toBe(before);
    expect(stored('anthropic')?.baseUrl).toBe('https://proxy.test');
  });

  it('replaces the key when an update carries a new one', async () => {
    await putProvider('openrouter', { apiKey: RAW_KEY }).expect(200);

    await putProvider('openrouter', { apiKey: 'sk-rotated-key-9999' }).expect(200);

    expect(cloudKeys.decrypt(stored('openrouter')!.apiKey!)).toBe('sk-rotated-key-9999');
  });

  it('omits the key field entirely in the list for a provider with none', async () => {
    await putProvider('keyless', { name: 'Keyless' }).expect(200);

    const res = await apiRequest(app).get('/api/cloud-providers').expect(200);
    const provider = (res.body.data as CloudProviderConfig[]).find((entry) => entry.id === 'keyless');

    // Absent rather than an empty mask, so the UI can tell "no key" from "a key".
    expect(provider).not.toHaveProperty('apiKey');
  });

  it('404s the single-provider endpoint for an id that is not stored', async () => {
    const res = await apiRequest(app).get('/api/cloud-providers/absent').expect(404);

    expect(res.body.error).toBe('Provider not found');
  });
});

describe('cloud provider CRUD', () => {
  it('creates an entry with the id as the fallback name', async () => {
    await putProvider('groq', { apiKey: RAW_KEY }).expect(200);

    expect(stored('groq')).toMatchObject({ id: 'groq', name: 'groq' });
  });

  it('keeps an explicit name and the supported modalities', async () => {
    await putProvider('together', {
      name: 'Together AI',
      supportedModalities: ['text'],
      apiKey: RAW_KEY,
    }).expect(200);

    expect(stored('together')).toMatchObject({ name: 'Together AI', supportedModalities: ['text'] });
  });

  it('defaults the modalities to an empty list', async () => {
    await putProvider('bare', { apiKey: RAW_KEY }).expect(200);

    expect(stored('bare')?.supportedModalities).toEqual([]);
  });

  it('deletes a provider', async () => {
    await putProvider('temp', { apiKey: RAW_KEY }).expect(200);

    const res = await apiRequest(app).delete('/api/cloud-providers/temp').expect(200);

    expect(res.body.data).toEqual({ id: 'temp' });
    expect(stored('temp')).toBeUndefined();
  });

  it('makes a saved key usable without a restart', async () => {
    // The route refreshes the shared registry after a key change; the point is that
    // chat and workflow routes pick the new key up immediately.
    await putProvider('openai', { apiKey: RAW_KEY }).expect(200);

    const { getCloudAdapterRegistry } = await import('../../services/cloudProviderRegistry.js');
    expect(getCloudAdapterRegistry().get('openai' as never)).toBeTruthy();
  });
});

describe('GET /api/cloud-providers/:id/models', () => {
  it('returns the catalog with its modality and degraded flag', async () => {
    const res = await apiRequest(app).get('/api/cloud-providers/openai/models').expect(200);

    expect(res.body.data).toMatchObject({
      provider: 'openai',
      modality: 'text',
      models: [{ id: 'gpt-4o', name: 'gpt-4o' }],
      degraded: false,
    });
  });

  it('defaults the modality to text when none is given', async () => {
    // The route reads `req.query.modality` defensively -- an array or a missing value
    // both have to land on text rather than reaching the catalog as a non-string.
    vi.mocked(cloudModelCatalog.listCloudModels).mockClear();

    await apiRequest(app).get('/api/cloud-providers/openai/models').expect(200);

    expect(cloudModelCatalog.listCloudModels).toHaveBeenCalledWith(expect.anything(), 'openai', 'text');
  });

  it('passes the requested modality through', async () => {
    vi.mocked(cloudModelCatalog.listCloudModels).mockClear();

    const res = await apiRequest(app).get('/api/cloud-providers/openai/models?modality=image').expect(200);

    expect(res.body.data.modality).toBe('image');
    expect(cloudModelCatalog.listCloudModels).toHaveBeenCalledWith(expect.anything(), 'openai', 'image');
  });

  it('reports a catalog failure as a 400 with its message', async () => {
    vi.mocked(cloudModelCatalog.listCloudModels).mockRejectedValueOnce(new Error('provider rejected the key'));

    const res = await apiRequest(app).get('/api/cloud-providers/openai/models').expect(400);

    expect(res.body).toMatchObject({ success: false, error: 'provider rejected the key' });
  });

  it('falls back to a generic message when the failure is not an Error', async () => {
    vi.mocked(cloudModelCatalog.listCloudModels).mockRejectedValueOnce('not an error');

    const res = await apiRequest(app).get('/api/cloud-providers/openai/models').expect(400);

    expect(res.body.error).toBe('Failed to list cloud models');
  });
});

describe('POST /api/cloud-providers/:id/validate', () => {
  it('404s a provider with no stored key', async () => {
    // Validating is a real round-trip, so there is nothing to validate without a key.
    await putProvider('deepseek', { name: 'DeepSeek' }).expect(200);

    const res = await apiRequest(app).post('/api/cloud-providers/deepseek/validate').send({}).expect(404);

    expect(res.body.error).toBe('Provider not configured');
  });

  it('404s a provider that does not exist at all', async () => {
    const res = await apiRequest(app).post('/api/cloud-providers/absent/validate').send({}).expect(404);

    expect(res.body.error).toBe('Provider not configured');
  });

  it('400s a key whose provider has no adapter', async () => {
    // A stored key for a provider this build does not ship an adapter for is a
    // configuration mistake worth naming, rather than a crash.
    await putProvider('not-a-provider', { apiKey: RAW_KEY }).expect(200);

    const res = await apiRequest(app).post('/api/cloud-providers/not-a-provider/validate').send({}).expect(400);

    expect(res.body.error).toContain('No adapter for provider: not-a-provider');
  });

  it('reports whether the connection validated', async () => {
    await putProvider('openai', { apiKey: RAW_KEY }).expect(200);
    const { getCloudAdapterRegistry } = await import('../../services/cloudProviderRegistry.js');
    const adapter = getCloudAdapterRegistry().get('openai' as never)!;
    const spy = vi.spyOn(adapter, 'validateConnection').mockResolvedValue(true);
    try {
      const res = await apiRequest(app).post('/api/cloud-providers/openai/validate').send({}).expect(200);

      expect(res.body.data).toEqual({ valid: true });
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('reports a failed validation as a valid:false rather than an error', async () => {
    await putProvider('openai', { apiKey: RAW_KEY }).expect(200);
    const { getCloudAdapterRegistry } = await import('../../services/cloudProviderRegistry.js');
    const adapter = getCloudAdapterRegistry().get('openai' as never)!;
    const spy = vi.spyOn(adapter, 'validateConnection').mockResolvedValue(false);
    try {
      const res = await apiRequest(app).post('/api/cloud-providers/openai/validate').send({}).expect(200);

      // A bad key is a normal answer to "is this configured?", not a 500.
      expect(res.body.data).toEqual({ valid: false });
    } finally {
      spy.mockRestore();
    }
  });

  it('reports a throwing validation as a 500 with its message', async () => {
    await putProvider('openai', { apiKey: RAW_KEY }).expect(200);
    const { getCloudAdapterRegistry } = await import('../../services/cloudProviderRegistry.js');
    const adapter = getCloudAdapterRegistry().get('openai' as never)!;
    const spy = vi.spyOn(adapter, 'validateConnection').mockRejectedValue(new Error('network unreachable'));
    try {
      const res = await apiRequest(app).post('/api/cloud-providers/openai/validate').send({}).expect(500);

      expect(res.body).toMatchObject({ success: false, error: 'network unreachable' });
    } finally {
      spy.mockRestore();
    }
  });

  it('falls back to a generic message when validation throws a non-Error', async () => {
    await putProvider('openai', { apiKey: RAW_KEY }).expect(200);
    const { getCloudAdapterRegistry } = await import('../../services/cloudProviderRegistry.js');
    const adapter = getCloudAdapterRegistry().get('openai' as never)!;
    const spy = vi.spyOn(adapter, 'validateConnection').mockRejectedValue('not an error');
    try {
      const res = await apiRequest(app).post('/api/cloud-providers/openai/validate').send({}).expect(500);

      expect(res.body.error).toBe('Validation failed');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('cloud provider enable switch', () => {
  it('stores enabled:false and keeps the key', async () => {
    await putProvider('cline', { apiKey: RAW_KEY }).expect(200);
    await putProvider('cline', { enabled: false }).expect(200);

    const record = stored('cline');
    expect(record?.enabled).toBe(false);
    // Switching off is not forgetting: the key is still there, decrypted on demand.
    expect(record?.apiKey).toBeTruthy();
  });

  it('drops a disabled provider from the adapter registry, and restores it when switched on', async () => {
    const { getCloudAdapterRegistry, refreshCloudAdapterRegistry } =
      await import('../../services/cloudProviderRegistry.js');

    await putProvider('cline', { apiKey: RAW_KEY, enabled: true }).expect(200);
    refreshCloudAdapterRegistry();
    expect(getCloudAdapterRegistry().get('cline')).toBeDefined();

    await putProvider('cline', { enabled: false }).expect(200);
    expect(getCloudAdapterRegistry().get('cline')).toBeUndefined();

    await putProvider('cline', { enabled: true }).expect(200);
    expect(getCloudAdapterRegistry().get('cline')).toBeDefined();
  });

  it('refuses a non-boolean flag rather than storing a truthy string', async () => {
    const res = await putProvider('openai', { enabled: 'false' }).expect(400);

    expect(res.body.error).toBe('enabled must be a boolean');
    // Nothing was written.
    expect(stored('openai')?.enabled).toBeUndefined();
  });

  it('can create a row that is already switched off', async () => {
    await putProvider('opencode-go', { apiKey: RAW_KEY, enabled: false }).expect(200);

    expect(stored('opencode-go')?.enabled).toBe(false);
  });
});
