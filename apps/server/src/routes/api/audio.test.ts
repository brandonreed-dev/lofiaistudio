import express from 'express';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { AudioParams } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * `POST /api/audio/synthesize` + `/transcribe` resolution.
 *
 * The panels keep the provider and the model in separate selections, so a model
 * left over from another runtime can be sent alongside a freshly picked
 * provider. These tests pin the diagnostics for that case (a bare "not found"
 * reads like the download failed) and the happy path, including the compute
 * device parameter the built-in engine consumes.
 */
let createAudioRouter: typeof import('./audio.js').createAudioRouter;
let app: Express;
let root: string;
let receivedParams: AudioParams | null;

const transformersAdapter = {
  type: 'transformers',
  endpoint: 'built-in: transformers.js',
  isConnected: () => true,
  getSupportedModalities: () => ['audio'],
  getModels: async () => [
    {
      id: 'mms-tts-eng',
      name: 'mms-tts-eng',
      modality: 'audio',
      type: 'tts',
      status: 'unloaded',
      runtime: 'transformers',
    },
  ],
  transcribe: async () => ({ text: 'hello', duration: 1 }),
  synthesize: async (_modelId: string, _text: string, params: AudioParams) => {
    receivedParams = params;
    return { audioFile: 'data:audio/wav;base64,UklG', duration: 1.5 };
  },
};

/** Offline wrapper that still advertises its default model id. */
const qwenTtsAdapter = {
  type: 'qwen3-tts',
  endpoint: 'http://localhost:8001',
  isConnected: () => false,
  getSupportedModalities: () => ['audio'],
  getModels: async () => [
    { id: 'qwen3-tts', name: 'Qwen3 TTS', modality: 'audio', type: 'tts', status: 'loaded', runtime: 'qwen3-tts' },
  ],
  transcribe: async () => ({ text: '', duration: 0 }),
  synthesize: async () => ({ audioFile: 'data:audio/wav;base64,UklG', duration: 1 }),
};

const adapters = [transformersAdapter, qwenTtsAdapter];

/** Mirrors `AdapterRegistry.findModel`: scoped to a runtime when one is given. */
const adapterRegistry = {
  getAll: () => adapters,
  findModel: async (modelId: string, runtime?: string) => {
    for (const adapter of adapters) {
      if (runtime && adapter.type !== runtime) continue;
      const model = (await adapter.getModels()).find((entry) => entry.id === modelId);
      if (model) return { adapter, model };
    }
    return undefined;
  },
};

/**
 * Cloud registry for the route. `openai` is present but unimplemented here, so the
 * cloud branch is skipped and every existing test exercises the local path; a test
 * that wants the cloud path registers an adapter with `transcribe`/`synthesize`.
 */
const cloudRegistry = new CloudAdapterRegistry();

beforeAll(async () => {
  // The router writes activity rows; point the DB at a throwaway config dir
  // *before* importing (the db module resolves its path at import time).
  root = mkdtempSync(join(tmpdir(), 'lofi-audio-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createAudioRouter } = await import('./audio.js'));

  app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(
    '/api/audio',
    createAudioRouter({ adapterRegistry: adapterRegistry as never, cloudAdapterRegistry: cloudRegistry as never }),
  );
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

describe('POST /api/audio/synthesize', () => {
  it('names the runtime that owns the model when the request names another one', async () => {
    const res = await apiRequest(app)
      .post('/api/audio/synthesize')
      .send({ modelId: 'qwen3-tts', text: 'Hi', runtime: 'transformers' })
      .expect(404);

    expect(res.body.success).toBe(false);
    expect(res.body.error).toContain(
      "Audio TTS model 'qwen3-tts' is provided by the qwen3-tts runtime, not transformers",
    );
  });

  it('reports a plain not-found for an id no runtime serves', async () => {
    const res = await apiRequest(app)
      .post('/api/audio/synthesize')
      .send({ modelId: 'never-downloaded', text: 'Hi', runtime: 'transformers' })
      .expect(404);

    expect(res.body.error).toBe('Audio TTS model not found: never-downloaded');
  });

  it('synthesizes through the built-in engine and forwards the compute device', async () => {
    receivedParams = null;
    const res = await apiRequest(app)
      .post('/api/audio/synthesize')
      .send({
        modelId: 'mms-tts-eng',
        text: 'Hello there',
        runtime: 'transformers',
        params: { speed: 1, outputFormat: 'wav', device: 'gpu' },
      })
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data.audioFile).toMatch(/^data:audio\/wav;base64,/);
    expect(receivedParams).toMatchObject({ speed: 1, device: 'gpu' });
  });
});

describe('POST /api/audio/transcribe', () => {
  it('asks for a download when no speech-to-text model exists at all', async () => {
    const res = await apiRequest(app)
      .post('/api/audio/transcribe')
      .send({ audioData: 'data:audio/wav;base64,UklG' })
      .expect(404);

    expect(res.body.error).toContain('No STT model configured');
  });
});

describe('cloud parity', () => {
  /** A cloud provider that implements the audio contract. */
  function cloudWithAudio() {
    const registry = new CloudAdapterRegistry();
    const transcribe = async () => ({ text: 'cloud transcript' });
    const synthesize = async () => ({ audioData: 'data:audio/wav;base64,UklG' });
    registry.register({
      provider: 'openai',
      name: 'OpenAI',
      supportedModalities: ['audio'],
      validateConnection: async () => true,
      chat: async () => '',
      complete: async () => '',
      transcribe,
      synthesize,
    } as never);
    return registry;
  }

  /** App whose audio router can reach the cloud provider above. */
  function cloudApp() {
    const cloud = express();
    cloud.use(express.json({ limit: '5mb' }));
    cloud.use(
      '/api/audio',
      createAudioRouter({
        adapterRegistry: adapterRegistry as never,
        cloudAdapterRegistry: cloudWithAudio(),
      }),
    );
    return cloud;
  }

  it('transcribes through the provider named in `runtime`', async () => {
    const res = await apiRequest(cloudApp())
      .post('/api/audio/transcribe')
      .send({ modelId: 'whisper-1', audioData: 'data:audio/wav;base64,UklG', runtime: 'openai' })
      .expect(200);

    expect(res.body.data.text).toBe('cloud transcript');
  });

  it('synthesizes through the provider named in `runtime`, as a data URL', async () => {
    const res = await apiRequest(cloudApp())
      .post('/api/audio/synthesize')
      .send({ modelId: 'tts-1', text: 'hello there', runtime: 'openai' })
      .expect(200);

    // `audioFile` is what the panel plays, `audioUrl` is the legacy alias.
    expect(res.body.data.audioFile).toContain('data:audio/wav;base64,');
    expect(res.body.data.audioUrl).toBe(res.body.data.audioFile);
  });

  it('still refuses a local model id that the named provider cannot serve', async () => {
    // A provider that implements neither method: the request falls through to local
    // resolution, which reports the usual not-found diagnostic.
    const cloud = express();
    cloud.use(express.json({ limit: '5mb' }));
    const registry = new CloudAdapterRegistry();
    registry.register({
      provider: 'anthropic',
      name: 'Anthropic',
      supportedModalities: ['text'],
      validateConnection: async () => true,
      chat: async () => '',
      complete: async () => '',
    } as never);
    cloud.use(
      '/api/audio',
      createAudioRouter({ adapterRegistry: adapterRegistry as never, cloudAdapterRegistry: registry }),
    );

    await apiRequest(cloud)
      .post('/api/audio/transcribe')
      .send({ modelId: 'whisper-tiny', audioData: 'data:audio/wav;base64,UklG', runtime: 'anthropic' })
      .expect(404);
  });
});
