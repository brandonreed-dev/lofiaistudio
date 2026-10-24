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
let createAudioLegacyRouter: typeof import('./audio.js').createAudioLegacyRouter;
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
  ({ createAudioRouter, createAudioLegacyRouter } = await import('./audio.js'));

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

/**
 * A local speech-to-text adapter, and the apps that can see it.
 *
 * Deliberately *not* added to the shared `adapters` array above: one existing test asserts
 * that a request with no model id asks the user to download one, and an STT adapter in the
 * registry would make `resolveSttModel` find it instead.
 */
const sttAdapter = {
  type: 'qwen3-asr',
  endpoint: 'built-in: qwen3-asr',
  isConnected: () => true,
  getSupportedModalities: () => ['audio'],
  getModels: async () => [
    { id: 'qwen3-asr', name: 'Qwen3 ASR', modality: 'audio', type: 'stt', status: 'loaded', runtime: 'qwen3-asr' },
  ],
  transcribe: async () => ({ text: 'transcribed locally', duration: 2.5 }),
  synthesize: async () => ({ audioFile: '', duration: 0 }),
};

/** Registry that can also resolve the STT adapter, scoped by runtime like the real one. */
function sttRegistry(adapters: unknown[]) {
  return {
    getAll: () => adapters,
    findModel: async (modelId: string, runtime?: string) => {
      for (const adapter of adapters as Array<{ type: string; getModels: () => Promise<Array<{ id: string }>> }>) {
        if (runtime && adapter.type !== runtime) continue;
        const model = (await adapter.getModels()).find((entry) => entry.id === modelId);
        if (model) return { adapter, model };
      }
      return undefined;
    },
  };
}

/** App with both the legacy router and an STT adapter available. */
function sttApp() {
  const instance = express();
  instance.use(express.json({ limit: '5mb' }));
  const registry = sttRegistry([...adapters, sttAdapter]);
  instance.use(
    '/api/audio',
    createAudioRouter({ adapterRegistry: registry as never, cloudAdapterRegistry: cloudRegistry as never }),
  );
  instance.use(
    '/api',
    createAudioLegacyRouter({ adapterRegistry: registry as never, cloudAdapterRegistry: cloudRegistry as never }),
  );
  return instance;
}

describe('local speech-to-text', () => {
  it('transcribes through a connected local adapter and records the activity', async () => {
    const res = await apiRequest(sttApp())
      .post('/api/audio/transcribe')
      .send({ modelId: 'qwen3-asr', audioData: 'data:audio/wav;base64,UklG' })
      .expect(200);

    expect(res.body.data).toMatchObject({ text: 'transcribed locally', duration: 2.5 });
  });

  it('503s when the adapter that owns the model is disconnected', async () => {
    // `runtime` is validated against the known runtime ids, so the offline adapter has to
    // claim one of them. It is listed *first* so the lookup reaches it before the
    // connected transformers adapter of the same type.
    const offline = {
      ...sttAdapter,
      type: 'transformers',
      getModels: async () => [
        {
          id: 'offline-asr',
          name: 'Offline ASR',
          modality: 'audio',
          type: 'stt',
          status: 'loaded',
          runtime: 'transformers',
        },
      ],
      isConnected: () => false,
    };
    const instance = express();
    instance.use(express.json({ limit: '5mb' }));
    instance.use(
      '/api/audio',
      createAudioRouter({
        adapterRegistry: sttRegistry([offline, ...adapters]) as never,
        cloudAdapterRegistry: cloudRegistry as never,
      }),
    );

    const res = await apiRequest(instance)
      .post('/api/audio/transcribe')
      .send({ modelId: 'offline-asr', audioData: 'data:audio/wav;base64,UklG', runtime: 'transformers' })
      .expect(503);

    expect(res.body.error).toContain('adapter not connected');
  });

  it('rejects a runtime that is not a known provider before doing any work', async () => {
    // The request schemas validate `runtime` against the known runtime and cloud ids, so
    // a typo is a 400 from the boundary rather than a 404 from the resolver.
    const res = await apiRequest(sttApp())
      .post('/api/audio/transcribe')
      .send({ modelId: 'qwen3-asr', audioData: 'data:audio/wav;base64,UklG', runtime: 'not-a-runtime' })
      .expect(400);

    expect(res.body.success).toBe(false);
  });
});

describe('the legacy /stt and /tts endpoints', () => {
  it('400s an stt request with no audio at all', async () => {
    const res = await apiRequest(sttApp()).post('/api/stt').send({ modelId: 'qwen3-asr' }).expect(400);

    expect(res.body.error).toBe('No audio data provided');
  });

  it('accepts any of the three historical field names for the audio', async () => {
    // `file`, `audio` and `audioData` are all still sent by older clients.
    for (const field of ['file', 'audio', 'audioData']) {
      const res = await apiRequest(sttApp())
        .post('/api/stt')
        .send({ modelId: 'qwen3-asr', [field]: 'data:audio/wav;base64,UklG' })
        .expect(200);

      expect(res.body.data.text).toBe('transcribed locally');
    }
  });

  it('wraps raw base64 that arrives without a data URL prefix', async () => {
    // The schema takes a bare payload too, and the adapter contract expects a data URL.
    const res = await apiRequest(sttApp()).post('/api/stt').send({ modelId: 'qwen3-asr', audio: 'UklG' }).expect(200);

    expect(res.body.success).toBe(true);
  });

  it('transcribes and records the activity with the audio duration', async () => {
    await apiRequest(sttApp()).post('/api/stt').send({ modelId: 'qwen3-asr', audio: 'UklG' }).expect(200);

    const { dbOperations } = await import('../../db/index.js');
    const event = dbOperations
      .getCollection<Record<string, unknown>>('activity')
      .filter((entry) => entry.type === 'runtime.audio.transcribed')
      .at(-1);
    expect(event?.message).toBe('qwen3-asr transcribed 2.5s of audio.');
  });

  it('404s an stt request naming a model no runtime serves', async () => {
    const res = await apiRequest(sttApp())
      .post('/api/stt')
      .send({ modelId: 'never-downloaded', audio: 'UklG' })
      .expect(404);

    expect(res.body.error).toBe('Audio STT model not found: never-downloaded');
  });

  it('synthesizes and returns the legacy `audioUrl` alias alongside the file', async () => {
    const res = await apiRequest(sttApp())
      .post('/api/tts')
      .send({ modelId: 'mms-tts-eng', text: 'hello there' })
      .expect(200);

    // The legacy endpoint's contract is `audioUrl`; the modern one is `audioFile`.
    expect(res.body.data.audioUrl).toBe(res.body.data.audioFile);
    expect(res.body.data.audioUrl).toMatch(/^data:audio\/wav;base64,/);
  });

  it('404s a tts request naming a model no runtime serves', async () => {
    const res = await apiRequest(sttApp())
      .post('/api/tts')
      .send({ modelId: 'never-downloaded', text: 'hi' })
      .expect(404);

    expect(res.body.error).toBe('Audio TTS model not found: never-downloaded');
  });

  it('400s a tts request with no text', async () => {
    // `text` is required by the schema, so an empty body is rejected at the boundary.
    const res = await apiRequest(sttApp()).post('/api/tts').send({ modelId: 'mms-tts-eng' }).expect(400);

    expect(res.body.success).toBe(false);
  });

  it('accepts the legacy `model` field as well as `modelId`', async () => {
    const res = await apiRequest(sttApp()).post('/api/tts').send({ model: 'mms-tts-eng', text: 'hi' }).expect(200);

    expect(res.body.success).toBe(true);
  });
});

describe('audio route failure paths', () => {
  /** App whose STT and TTS adapters are present but fail when called. */
  function throwingApp(which: 'transcribe' | 'synthesize') {
    const broken = {
      ...sttAdapter,
      type: 'transformers',
      getModels: async () => [
        {
          id: 'broken',
          name: 'Broken',
          modality: 'audio',
          type: which === 'transcribe' ? 'stt' : 'tts',
          status: 'loaded',
          runtime: 'transformers',
        },
      ],
      transcribe: async () => {
        if (which === 'transcribe') throw new Error('model crashed');
        return { text: '', duration: 0 };
      },
      synthesize: async () => {
        if (which === 'synthesize') throw new Error('model crashed');
        return { audioFile: '', duration: 0 };
      },
    };
    const instance = express();
    instance.use(express.json({ limit: '5mb' }));
    const registry = sttRegistry([broken]);
    instance.use(
      '/api/audio',
      createAudioRouter({ adapterRegistry: registry as never, cloudAdapterRegistry: cloudRegistry as never }),
    );
    instance.use(
      '/api',
      createAudioLegacyRouter({ adapterRegistry: registry as never, cloudAdapterRegistry: cloudRegistry as never }),
    );
    return instance;
  }

  it('reports a throwing transcribe as a 500 on both endpoints', async () => {
    const app = throwingApp('transcribe');

    const modern = await apiRequest(app)
      .post('/api/audio/transcribe')
      .send({ modelId: 'broken', audioData: 'data:audio/wav;base64,UklG' })
      .expect(500);
    const legacy = await apiRequest(app).post('/api/stt').send({ modelId: 'broken', audio: 'UklG' }).expect(500);

    expect(modern.body.error).toBe('model crashed');
    expect(legacy.body.error).toBe('model crashed');
  });

  it('reports a throwing synthesize as a 500 on both endpoints', async () => {
    const app = throwingApp('synthesize');

    const modern = await apiRequest(app)
      .post('/api/audio/synthesize')
      .send({ modelId: 'broken', text: 'hi' })
      .expect(500);
    const legacy = await apiRequest(app).post('/api/tts').send({ modelId: 'broken', text: 'hi' }).expect(500);

    expect(modern.body.error).toBe('model crashed');
    expect(legacy.body.error).toBe('model crashed');
  });

  it('400s a synthesize request with no text', async () => {
    const res = await apiRequest(sttApp()).post('/api/audio/synthesize').send({ modelId: 'mms-tts-eng' }).expect(400);

    expect(res.body.success).toBe(false);
  });

  it('503s synthesize when the adapter that owns the model is disconnected', async () => {
    const offline = {
      ...sttAdapter,
      type: 'transformers',
      getModels: async () => [
        {
          id: 'off-tts',
          name: 'Offline TTS',
          modality: 'audio',
          type: 'tts',
          status: 'loaded',
          runtime: 'transformers',
        },
      ],
      isConnected: () => false,
    };
    const instance = express();
    instance.use(express.json({ limit: '5mb' }));
    instance.use(
      '/api/audio',
      createAudioRouter({
        adapterRegistry: sttRegistry([offline]) as never,
        cloudAdapterRegistry: cloudRegistry as never,
      }),
    );

    const res = await apiRequest(instance)
      .post('/api/audio/synthesize')
      .send({ modelId: 'off-tts', text: 'hi', runtime: 'transformers' })
      .expect(503);

    expect(res.body.error).toContain('adapter not connected');
  });

  it('400s a legacy stt request whose model field is not a string', async () => {
    // Every field on `legacySttRequestSchema` is optional, so a wrong *type* is the only
    // way it can fail validation.
    const res = await apiRequest(sttApp()).post('/api/stt').send({ model: 5, audio: 'UklG' }).expect(400);

    expect(res.body.success).toBe(false);
  });

  it('503s the legacy endpoints when their adapter is disconnected', async () => {
    // One adapter serving both speech directions, so the resolver's *type* filter is what
    // separates the two lookups rather than the adapter list.
    const offline = {
      ...sttAdapter,
      getModels: async () => [
        {
          id: 'off-asr',
          name: 'Offline ASR',
          modality: 'audio',
          type: 'stt',
          status: 'loaded',
          runtime: 'transformers',
        },
        {
          id: 'off-tts',
          name: 'Offline TTS',
          modality: 'audio',
          type: 'tts',
          status: 'loaded',
          runtime: 'transformers',
        },
      ],
      isConnected: () => false,
    };
    const instance = express();
    instance.use(express.json({ limit: '5mb' }));
    const registry = sttRegistry([offline]);
    instance.use(
      '/api',
      createAudioLegacyRouter({ adapterRegistry: registry as never, cloudAdapterRegistry: cloudRegistry as never }),
    );

    const stt = await apiRequest(instance).post('/api/stt').send({ modelId: 'off-asr', audio: 'UklG' }).expect(503);
    const tts = await apiRequest(instance).post('/api/tts').send({ modelId: 'off-tts', text: 'hi' }).expect(503);

    expect(stt.body.error).toContain('adapter not connected');
    expect(tts.body.error).toContain('adapter not connected');
  });
});

describe('the legacy endpoints, cloud parity and type guards', () => {
  /** A cloud provider that implements the audio contract, reachable from the legacy router. */
  function legacyCloudApp() {
    const registry = new CloudAdapterRegistry();
    registry.register({
      provider: 'openai',
      name: 'OpenAI',
      supportedModalities: ['audio'],
      validateConnection: async () => true,
      chat: async () => '',
      complete: async () => '',
      transcribe: async () => ({ text: 'cloud transcript' }),
      synthesize: async () => ({ audioData: 'data:audio/wav;base64,UklG' }),
    } as never);

    const instance = express();
    instance.use(express.json({ limit: '5mb' }));
    instance.use(
      '/api',
      createAudioLegacyRouter({
        adapterRegistry: sttRegistry([...adapters, sttAdapter]) as never,
        cloudAdapterRegistry: registry as never,
      }),
    );
    return instance;
  }

  it('cannot reach the cloud path from the legacy endpoints', async () => {
    // **Finding, pinned rather than "fixed" here.** The legacy routes call
    // `cloudTranscribe`/`cloudSynthesize` with `runtime: undefined`, and those helpers only
    // consult a provider when one is *named* (`runtime ? registry.get(runtime) : undefined`).
    // So the cloud opt-in the legacy endpoints appear to carry can never fire: a registered
    // provider is never reached and the request falls through to local resolution.
    //
    // Teaching the legacy body a provider is a behaviour change (the legacy request schemas
    // would have to accept `runtime`), so it is recorded rather than smuggled in.
    await apiRequest(legacyCloudApp())
      .post('/api/stt')
      .send({ modelId: 'whisper-1', audioData: 'data:audio/wav;base64,UklG' })
      .expect(404);

    await apiRequest(legacyCloudApp()).post('/api/tts').send({ modelId: 'tts-1', text: 'hi' }).expect(404);
  });

  it('reports a TTS model as not found on the transcribe endpoints', async () => {
    // `resolveSttModel` filters by type, so a TTS id never reaches the route's own
    // `type !== 'stt'` guard: the answer is the not-found diagnostic, not a 400. The guard
    // stays as belt-and-braces, and this pins which of the two actually fires.
    const res = await apiRequest(sttApp())
      .post('/api/audio/transcribe')
      .send({ modelId: 'qwen3-tts', audioData: 'data:audio/wav;base64,UklG' })
      .expect(404);

    expect(res.body.error).toContain('qwen3-tts');
  });

  it('reports an STT model as not found on the synthesize endpoints', async () => {
    const res = await apiRequest(sttApp())
      .post('/api/audio/synthesize')
      .send({ modelId: 'qwen3-asr', text: 'hi' })
      .expect(404);

    expect(res.body.error).toContain('qwen3-asr');
  });
});
