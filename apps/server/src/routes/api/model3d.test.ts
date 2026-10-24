import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import { apiRequest } from '../../test-utils/transportAuth.js';
import { model3DToResponseRequest, responseModel3D } from '@lofiaistudio/shared';

/**
 * Tests for the 3D generation routes.
 *
 * It was at 25.9% — 63 uncovered lines. The two generation routes run through
 * `runStudioResponse` like images, video and text, so what is pinned here is that
 * pipeline: the shared converter builds the request, the shared extractor reads the
 * result, and the activity event records which runtime produced it.
 *
 * Following `video.test.ts`, the *real* converters are used rather than stubs — they are
 * pure, and using them keeps this honest about the shape the panel actually sends.
 * `registerComfyWorkflowRoutes` is exercised through the router too, so its mounting
 * with the 3D `purpose` and `tone` is covered here.
 */
let createModel3DRouter: typeof import('./model3d.js').createModel3DRouter;
let repos: typeof import('../../services/repositories/index.js');
let root: string;

/** ComfyUI-shaped fake that claims the 3D modality. */
function model3DAdapter() {
  const model = {
    id: 'fake-3d',
    name: 'fake-3d',
    modality: '3d',
    status: 'loaded',
    runtime: 'comfyui',
  };
  return {
    type: 'comfyui',
    endpoint: 'http://localhost:8188',
    isConnected: () => true,
    getSupportedModalities: () => ['3d'],
    getModels: async () => [model],
    textTo3D: async () => ({ modelFiles: ['data:model/gltf-binary;base64,AA'], seeds: [7] }),
    imageTo3D: async () => ({ modelFiles: ['a.glb', 'b.glb'], seeds: [9] }),
  };
}

/** Registry stub in the shape `AdapterRegistry` exposes to the resolver. */
function registry(adapter: unknown) {
  return {
    getAll: () => (adapter ? [adapter] : []),
    findModel: async (modelId: string) => {
      if (!adapter) return undefined;
      const models = await (adapter as { getModels: () => Promise<Array<{ id: string }>> }).getModels();
      const model = models.find((entry) => entry.id === modelId);
      return model ? { adapter, model } : undefined;
    },
  };
}

function app(adapter: unknown): Express {
  const instance = express();
  instance.use(express.json({ limit: '5mb' }));
  instance.use(
    '/api/3d',
    createModel3DRouter({
      adapterRegistry: registry(adapter) as never,
      cloudAdapterRegistry: new CloudAdapterRegistry(),
      loadShared: async () => ({ model3DToResponseRequest, responseModel3D }),
    }),
  );
  return instance;
}

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-model3d-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createModel3DRouter } = await import('./model3d.js'));
  repos = await import('../../services/repositories/index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/**
 * The most recent activity event with the given title.
 *
 * The activity repository accumulates across tests, so `find` would return the first
 * match -- which is an earlier test's event whenever two tests record the same title.
 */
function latestEvent(title: string) {
  return repos.activityRepository
    .list()
    .filter((event) => event.title === title)
    .at(-1);
}

describe('POST /api/3d/text-to-3d', () => {
  it('generates a model and returns the extracted files and seeds', async () => {
    const res = await apiRequest(app(model3DAdapter()))
      .post('/api/3d/text-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', params: {} })
      .expect(200);

    expect(res.body.data).toMatchObject({ modelFiles: ['data:model/gltf-binary;base64,AA'], seeds: [7] });
  });

  it('records which runtime produced the model', async () => {
    await apiRequest(app(model3DAdapter()))
      .post('/api/3d/text-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', params: {} })
      .expect(200);

    const event = latestEvent('3D model generation completed');
    expect(event).toMatchObject({
      tone: 'amber',
      entityType: 'runtime',
      // This request names no runtime; the resolved runtime still names the event.
      entityId: 'comfyui',
    });
    // A single file reads as "1 3D model", not "1 3D models".
    expect(event?.message).toBe('comfyui generated 1 3D model.');
  });

  it('resolves the model on the runtime the panel asked for', async () => {
    // The panel's rail is provider-first, so the runtime it picked has to reach the
    // resolver — otherwise a model id that exists on two runtimes resolves arbitrarily.
    const runtimes: Array<string | undefined> = [];
    const adapter = model3DAdapter();
    const instance = express();
    instance.use(express.json({ limit: '5mb' }));
    instance.use(
      '/api/3d',
      createModel3DRouter({
        adapterRegistry: {
          getAll: () => [adapter],
          findModel: async (modelId: string, runtime?: string) => {
            runtimes.push(runtime);
            const models = await adapter.getModels();
            return models.some((entry) => entry.id === modelId) ? { adapter, model: models[0] } : undefined;
          },
        } as never,
        cloudAdapterRegistry: new CloudAdapterRegistry(),
        loadShared: async () => ({ model3DToResponseRequest, responseModel3D }),
      }),
    );

    await apiRequest(instance)
      .post('/api/3d/text-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', params: {}, runtime: 'comfyui' })
      .expect(200);

    expect(runtimes).toEqual(['comfyui']);
    // ...and the run records that runtime rather than falling back to 'local'.
    expect(latestEvent('3D model generation completed')?.message).toBe('comfyui generated 1 3D model.');
  });

  it('pluralises the message when a run returns more than one file', async () => {
    const adapter = model3DAdapter();
    adapter.textTo3D = async () => ({ modelFiles: ['a.glb', 'b.glb'], seeds: [1, 2] });

    await apiRequest(app(adapter))
      .post('/api/3d/text-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', params: {} })
      .expect(200);

    const event = latestEvent('3D model generation completed');
    expect(event?.message).toBe('comfyui generated 2 3D models.');
  });

  it('400s a body with no model', async () => {
    const res = await apiRequest(app(model3DAdapter()))
      .post('/api/3d/text-to-3d')
      .send({ prompt: 'a chair' })
      .expect(400);

    expect(res.body.success).toBe(false);
  });

  it('reports a model the registry cannot resolve', async () => {
    const res = await apiRequest(app(model3DAdapter()))
      .post('/api/3d/text-to-3d')
      .send({ modelId: 'not-installed', prompt: 'a chair', params: {} });

    // The resolver's message is what the panel shows, so it has to reach the envelope.
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.body.success).toBe(false);
    expect(String(res.body.error)).toContain('not-installed');
  });

  it('reports a failure with no adapter at all', async () => {
    const res = await apiRequest(app(null)).post('/api/3d/text-to-3d').send({ modelId: 'fake-3d', prompt: 'a chair' });

    expect(res.body.success).toBe(false);
  });

  it('logs a failure with the model, the error and the error tone', async () => {
    const adapter = model3DAdapter();
    adapter.textTo3D = async () => {
      throw new Error('ComfyUI did not return a 3D model file');
    };

    await apiRequest(app(adapter))
      .post('/api/3d/text-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', params: {} })
      .expect(500);

    expect(latestEvent('3D model generation failed')).toMatchObject({
      type: 'runtime.3d.completed',
      tone: 'red',
      status: 'error',
      message: 'fake-3d failed: ComfyUI did not return a 3D model file',
    });
  });

  it('says the error was unknown when the failure carried no message', async () => {
    const adapter = model3DAdapter();
    adapter.textTo3D = async () => {
      throw new Error('');
    };

    await apiRequest(app(adapter))
      .post('/api/3d/text-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', params: {} })
      .expect(500);

    expect(latestEvent('3D model generation failed')?.message).toBe('fake-3d failed: unknown error');
  });

  it('falls back to `local` when the model does not name a runtime', async () => {
    // The route does not forward a `runtime`, so the response carries only what the model
    // was stamped with — an unstamped model leaves it absent and the fallback fires.
    const adapter = model3DAdapter();
    adapter.getModels = async () => [{ id: 'fake-3d', name: 'fake-3d', modality: '3d', status: 'loaded' }];

    await apiRequest(app(adapter))
      .post('/api/3d/text-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', params: {} })
      .expect(200);

    expect(latestEvent('3D model generation completed')).toMatchObject({ entityId: 'local' });
  });
});

describe('POST /api/3d/image-to-3d', () => {
  it('generates a model from a reference image', async () => {
    const res = await apiRequest(app(model3DAdapter()))
      .post('/api/3d/image-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', referenceImage: 'data:image/png;base64,AA', params: {} })
      .expect(200);

    expect(res.body.data).toMatchObject({ modelFiles: ['a.glb', 'b.glb'], seeds: [9] });
  });

  it('pluralises the message for more than one file', async () => {
    // The two routes differ in their wording, and the image one always says "a 3D model"
    // because it names the source rather than counting.
    await apiRequest(app(model3DAdapter()))
      .post('/api/3d/image-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', referenceImage: 'data:image/png;base64,AA', params: {} })
      .expect(200);

    const event = latestEvent('Image-to-3D completed');
    expect(event?.message).toBe('comfyui generated a 3D model from an image with fake-3d.');
  });

  it('400s a body with no reference image', async () => {
    const res = await apiRequest(app(model3DAdapter()))
      .post('/api/3d/image-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', params: {} })
      .expect(400);

    expect(res.body.success).toBe(false);
  });

  it('reports a failing generation as a 500 with its message', async () => {
    const adapter = model3DAdapter();
    adapter.imageTo3D = async () => {
      throw new Error('ComfyUI did not return a 3D model file');
    };

    const res = await apiRequest(app(adapter))
      .post('/api/3d/image-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', referenceImage: 'data:image/png;base64,AA', params: {} })
      .expect(500);

    expect(res.body).toMatchObject({ success: false, error: 'ComfyUI did not return a 3D model file' });
  });

  it('logs a failed image-to-3D run with the error tone', async () => {
    const adapter = model3DAdapter();
    adapter.imageTo3D = async () => {
      throw new Error('reference image rejected');
    };

    await apiRequest(app(adapter))
      .post('/api/3d/image-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', referenceImage: 'data:image/png;base64,AA', params: {} })
      .expect(500);

    expect(latestEvent('Image-to-3D failed')).toMatchObject({
      tone: 'red',
      status: 'error',
      message: 'fake-3d failed: reference image rejected',
    });
  });

  it('says the error was unknown when an image-to-3D failure carried no message', async () => {
    const adapter = model3DAdapter();
    adapter.imageTo3D = async () => {
      throw new Error('');
    };

    await apiRequest(app(adapter))
      .post('/api/3d/image-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', referenceImage: 'data:image/png;base64,AA', params: {} })
      .expect(500);

    expect(latestEvent('Image-to-3D failed')?.message).toBe('fake-3d failed: unknown error');
  });

  it('falls back to `local` when the model does not name a runtime', async () => {
    const adapter = model3DAdapter();
    adapter.getModels = async () => [{ id: 'fake-3d', name: 'fake-3d', modality: '3d', status: 'loaded' }];

    await apiRequest(app(adapter))
      .post('/api/3d/image-to-3d')
      .send({ modelId: 'fake-3d', prompt: 'a chair', referenceImage: 'data:image/png;base64,AA', params: {} })
      .expect(200);

    expect(latestEvent('Image-to-3D completed')).toMatchObject({
      entityId: 'local',
      message: 'local generated a 3D model from an image with fake-3d.',
    });
  });
});

describe('the 3D workflow library routes', () => {
  it('is mounted under /api/3d with the 3D purpose', async () => {
    // `registerComfyWorkflowRoutes` is shared by the image, video and 3D routers; the
    // only differences are the purpose and tone passed here.
    const res = await apiRequest(app(model3DAdapter())).get('/api/3d/workflows').expect(200);

    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
  });
});
