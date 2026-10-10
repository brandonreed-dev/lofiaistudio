import express from 'express';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { ProviderDescriptor } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * `GET /api/providers` is the single source of truth for the panels' Provider
 * selectors: local runtime adapters and cloud providers in one shape.
 */
let createProvidersRouter: typeof import('./providers.js').createProvidersRouter;
let app: Express;
let root: string;

const ollamaAdapter = {
  type: 'ollama',
  endpoint: 'http://localhost:11434',
  isConnected: () => true,
  getSupportedModalities: () => ['text'],
  getModels: async () => [{ id: 'gemma3', name: 'gemma3', modality: 'text', status: 'loaded', runtime: 'ollama' }],
};

const comfyAdapter = {
  type: 'comfyui',
  endpoint: 'http://localhost:8188',
  isConnected: () => false,
  getSupportedModalities: () => ['image'],
  getModels: async () => [{ id: 'flux', name: 'flux', modality: 'image', status: 'unloaded', runtime: 'comfyui' }],
};

/** Fails to enumerate models — must not hide the provider from the list. */
const brokenAdapter = {
  type: 'a1111',
  endpoint: 'http://localhost:7860',
  isConnected: () => false,
  getSupportedModalities: () => ['image', 'text'],
  getModels: async () => {
    throw new Error('offline');
  },
};

const adapterRegistry = {
  getAll: () => [ollamaAdapter, comfyAdapter, brokenAdapter],
};

// Only openai is "configured" (has a stored key).
const cloudAdapterRegistry = {
  getAll: () => [{ provider: 'openai', name: 'OpenAI', supportedModalities: ['text'] }],
  get: (id: string) => (id === 'openai' ? { provider: 'openai' } : undefined),
};

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-providers-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createProvidersRouter } = await import('./providers.js'));

  app = express();
  app.use(
    '/api/providers',
    createProvidersRouter({
      adapterRegistry: adapterRegistry as never,
      cloudAdapterRegistry: cloudAdapterRegistry as never,
    }),
  );
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

async function fetchProviders(query = ''): Promise<ProviderDescriptor[]> {
  const res = await apiRequest(app).get(`/api/providers${query}`).expect(200);
  expect(res.body.success).toBe(true);
  return res.body.data as ProviderDescriptor[];
}

describe('GET /api/providers', () => {
  it('lists local runtimes with connection state and model counts', async () => {
    const providers = await fetchProviders('?modality=text');
    const ollama = providers.find((p) => p.id === 'ollama');

    expect(ollama).toMatchObject({
      kind: 'local',
      connected: true,
      endpoint: 'http://localhost:11434',
      modelCount: 1,
    });
  });

  it('filters by modality', async () => {
    const providers = await fetchProviders('?modality=image');

    expect(providers.some((p) => p.id === 'comfyui')).toBe(true);
    // Ollama is text-only.
    expect(providers.some((p) => p.id === 'ollama')).toBe(false);
  });

  it('still lists an adapter whose model enumeration fails', async () => {
    const providers = await fetchProviders('?modality=text');
    const a1111 = providers.find((p) => p.id === 'a1111');

    expect(a1111).toBeDefined();
    expect(a1111?.modelCount).toBe(0);
  });

  it('lists cloud providers with their configured state and key requirement', async () => {
    const providers = await fetchProviders('?modality=text');

    const openai = providers.find((p) => p.id === 'openai');
    expect(openai).toMatchObject({ kind: 'cloud', connected: true, requiresApiKey: true });

    // Known but keyless providers are still listed so users can discover them.
    const anthropic = providers.find((p) => p.id === 'anthropic');
    expect(anthropic).toMatchObject({ kind: 'cloud', connected: false });
    expect(anthropic?.modelCount).toBe(0);
  });

  it('excludes cloud providers that do not serve the requested modality', async () => {
    const providers = await fetchProviders('?modality=text');
    // ElevenLabs is audio-only.
    expect(providers.some((p) => p.id === 'elevenlabs')).toBe(false);
  });
});
