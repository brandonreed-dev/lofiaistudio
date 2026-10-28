import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import { apiRequest } from '../../test-utils/transportAuth.js';
import { imageToResponseRequest, responseImages } from '@lofiaistudio/shared';

/**
 * Tests for the image generation routes.
 *
 * It had no test file at all and sat at 63% — 41 uncovered lines. Both generation routes
 * run through `runStudioResponse`, so what is pinned is that pipeline: the shared
 * converter builds the request, the shared extractor reads the result, and the activity
 * event records which runtime produced it.
 *
 * Following `video.test.ts` and `model3d.test.ts`, the *real* converters are used rather
 * than stubs — they are pure, and it keeps the test honest about the shape the panel
 * actually sends.
 *
 * `image.ts` differs from `model3d.ts` in one way worth testing: it forwards the request's
 * `runtime`, so the `studioResponse.runtime ?? 'local'` fallback has both branches
 * reachable here.
 */
let createImageRouter: typeof import('./image.js').createImageRouter;
let repos: typeof import('../../services/repositories/index.js');
let root: string;

/** ComfyUI-shaped fake that claims the image modality. */
function imageAdapter() {
  const model = {
    id: 'fake-image',
    name: 'fake-image',
    modality: 'image',
    status: 'loaded',
    runtime: 'comfyui',
  };
  return {
    type: 'comfyui',
    endpoint: 'http://localhost:8188',
    isConnected: () => true,
    getSupportedModalities: () => ['image'],
    getModels: async () => [model],
    textToImage: async () => ({ images: ['data:image/png;base64,AA'], seeds: [7] }),
    imageToImage: async () => ({ images: ['a.png', 'b.png'], seeds: [9, 10] }),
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

function app(adapter: unknown, cloud: CloudAdapterRegistry = new CloudAdapterRegistry()): Express {
  const instance = express();
  instance.use(express.json({ limit: '5mb' }));
  instance.use(
    '/api/image',
    createImageRouter({
      adapterRegistry: registry(adapter) as never,
      cloudAdapterRegistry: cloud,
      loadShared: async () => ({ imageToResponseRequest, responseImages }),
    }),
  );
  return instance;
}

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-image-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createImageRouter } = await import('./image.js'));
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

describe('POST /api/image/text-to-image', () => {
  it('routes to a cloud image provider the panel named as its runtime', async () => {
    // The picker's choice rides in `runtime`, and a cloud id there has to reach the cloud
    // registry — this is the route-level half of `runStudioResponse`'s image opt-in.
    const textToImage = vi.fn(async () => ({ images: ['data:image/png;base64,CLOUD'], seeds: [42] }));
    const cloud = new CloudAdapterRegistry();
    cloud.register({
      provider: 'stability-ai',
      name: 'Stability AI',
      supportedModalities: ['image'],
      validateConnection: async () => true,
      chat: async () => '',
      complete: async () => '',
      textToImage,
    });

    const res = await apiRequest(app(undefined, cloud))
      .post('/api/image/text-to-image')
      .send({ modelId: 'core', prompt: 'a fox', runtime: 'stability-ai' })
      .expect(200);

    expect(res.body.data).toMatchObject({ images: ['data:image/png;base64,CLOUD'], seeds: [42] });
    expect(textToImage).toHaveBeenCalledOnce();
    // No local runtime was consulted at all.
    expect(res.body.data.runtime).toBeUndefined();
  });

  it('generates images and returns the extracted urls and seeds', async () => {
    const res = await apiRequest(app(imageAdapter()))
      .post('/api/image/text-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', params: {} })
      .expect(200);

    expect(res.body.data).toMatchObject({ images: ['data:image/png;base64,AA'], seeds: [7] });
  });

  it('records a usage event with the runtime, model and produced unit count', async () => {
    await apiRequest(app(imageAdapter()))
      .post('/api/image/text-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', params: {} })
      .expect(200);

    expect(repos.usageEventRepository.list().at(-1)).toMatchObject({
      modality: 'image',
      operation: 'text-to-image',
      source: 'api',
      runtime: 'comfyui',
      modelId: 'fake-image',
      status: 'completed',
      units: 1,
    });
  });

  it('records the runtime that produced the images', async () => {
    await apiRequest(app(imageAdapter()))
      .post('/api/image/text-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', params: {} })
      .expect(200);

    expect(latestEvent('Image generation completed')).toMatchObject({
      type: 'runtime.image.completed',
      tone: 'pink',
      entityType: 'runtime',
      // The resolved runtime is named even when the request did not choose one.
      entityId: 'comfyui',
      message: 'comfyui generated 1 image.',
    });
  });

  it('names an explicitly chosen runtime instead of falling back', async () => {
    // This is the branch `model3d.ts` cannot reach: the request's `runtime` is forwarded
    // into the converter, and `runStudioResponse` puts it on the response.
    await apiRequest(app(imageAdapter()))
      .post('/api/image/text-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', params: {}, runtime: 'comfyui' })
      .expect(200);

    expect(latestEvent('Image generation completed')).toMatchObject({
      entityId: 'comfyui',
      message: 'comfyui generated 1 image.',
    });
  });

  it('pluralises when a run returns more than one image', async () => {
    const adapter = imageAdapter();
    adapter.textToImage = async () => ({ images: ['a.png', 'b.png', 'c.png'], seeds: [1, 2, 3] });

    await apiRequest(app(adapter))
      .post('/api/image/text-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', params: {} })
      .expect(200);

    expect(latestEvent('Image generation completed')?.message).toBe('comfyui generated 3 images.');
  });

  it('400s a body with no model', async () => {
    const res = await apiRequest(app(imageAdapter()))
      .post('/api/image/text-to-image')
      .send({ prompt: 'a fox' })
      .expect(400);

    expect(res.body.success).toBe(false);
  });

  it('400s a body with an empty prompt', async () => {
    // The schema is the API boundary: an empty prompt is rejected rather than sent on.
    const res = await apiRequest(app(imageAdapter()))
      .post('/api/image/text-to-image')
      .send({ modelId: 'fake-image', prompt: '' })
      .expect(400);

    expect(res.body.success).toBe(false);
  });

  it('reports a model the registry cannot resolve', async () => {
    const res = await apiRequest(app(imageAdapter()))
      .post('/api/image/text-to-image')
      .send({ modelId: 'not-installed', prompt: 'a fox', params: {} });

    expect(res.body.success).toBe(false);
    expect(String(res.body.error)).toContain('not-installed');
  });

  it('reports a failing generation as a 500 with its message', async () => {
    const adapter = imageAdapter();
    adapter.textToImage = async () => {
      throw new Error('ComfyUI did not return an image file');
    };

    const res = await apiRequest(app(adapter))
      .post('/api/image/text-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', params: {} })
      .expect(500);

    expect(res.body).toMatchObject({ success: false, error: 'ComfyUI did not return an image file' });
  });

  it('logs a failure with the model, the error and the error tone', async () => {
    // A generation that fails writes an **error** activity row: without it the Activity
    // panel's "Errors" facet could only ever show workflow failures.
    const adapter = imageAdapter();
    adapter.textToImage = async () => {
      throw new Error('ComfyUI did not return an image file');
    };

    await apiRequest(app(adapter))
      .post('/api/image/text-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', params: {} })
      .expect(500);

    expect(latestEvent('Image generation failed')).toMatchObject({
      type: 'runtime.image.completed',
      tone: 'red',
      status: 'error',
      message: 'fake-image failed: ComfyUI did not return an image file',
    });
  });

  it('says the error was unknown when the failure carried no message', async () => {
    const adapter = imageAdapter();
    adapter.textToImage = async () => {
      throw new Error('');
    };

    await apiRequest(app(adapter))
      .post('/api/image/text-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', params: {} })
      .expect(500);

    expect(latestEvent('Image generation failed')?.message).toBe('fake-image failed: unknown error');
  });

  it('falls back to the request runtime when the model does not name one', async () => {
    // `runStudioResponse` stamps the response with the *model's* runtime, so an adapter
    // that does not stamp its models leaves it absent — and then the route's
    // `studioResponse.runtime ?? runtime` fallback is what names the run.
    const adapter = imageAdapter();
    adapter.getModels = async () => [{ id: 'fake-image', name: 'fake-image', modality: 'image', status: 'loaded' }];

    await apiRequest(app(adapter))
      .post('/api/image/text-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', params: {} })
      .expect(200);

    // No runtime anywhere, so the activity row falls back to `local`.
    expect(latestEvent('Image generation completed')).toMatchObject({ entityId: 'local' });
  });
});

describe('POST /api/image/image-to-image', () => {
  it('transforms a reference image and returns the results', async () => {
    const res = await apiRequest(app(imageAdapter()))
      .post('/api/image/image-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', referenceImage: 'data:image/png;base64,AA', params: {} })
      .expect(200);

    expect(res.body.data).toMatchObject({ images: ['a.png', 'b.png'], seeds: [9, 10] });
  });

  it('names the source image and the model it was transformed with', async () => {
    await apiRequest(app(imageAdapter()))
      .post('/api/image/image-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', referenceImage: 'data:image/png;base64,AA', params: {} })
      .expect(200);

    // Unlike text-to-image, this message does not count -- it names what was transformed.
    expect(latestEvent('Image transformation completed')).toMatchObject({
      tone: 'pink',
      message: 'comfyui transformed an image with fake-image.',
    });
  });

  it('400s a body with no reference image', async () => {
    const res = await apiRequest(app(imageAdapter()))
      .post('/api/image/image-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', params: {} })
      .expect(400);

    expect(res.body.success).toBe(false);
  });

  it('400s an empty reference image', async () => {
    // `z.string().min(1)`, so an empty string is as missing as an absent key.
    const res = await apiRequest(app(imageAdapter()))
      .post('/api/image/image-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', referenceImage: '', params: {} })
      .expect(400);

    expect(res.body.success).toBe(false);
  });

  it('reports a failing transformation as a 500 with its message', async () => {
    const adapter = imageAdapter();
    adapter.imageToImage = async () => {
      throw new Error('ComfyUI did not return an image file');
    };

    const res = await apiRequest(app(adapter))
      .post('/api/image/image-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', referenceImage: 'data:image/png;base64,AA', params: {} })
      .expect(500);

    expect(res.body).toMatchObject({ success: false, error: 'ComfyUI did not return an image file' });
  });

  it('logs a failed transformation with the error tone', async () => {
    const adapter = imageAdapter();
    adapter.imageToImage = async () => {
      throw new Error('reference image rejected');
    };

    await apiRequest(app(adapter))
      .post('/api/image/image-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', referenceImage: 'data:image/png;base64,AA', params: {} })
      .expect(500);

    expect(latestEvent('Image transformation failed')).toMatchObject({
      tone: 'red',
      status: 'error',
      message: 'fake-image failed: reference image rejected',
    });
  });

  it('falls back to `local` when the model does not name a runtime', async () => {
    const adapter = imageAdapter();
    adapter.getModels = async () => [{ id: 'fake-image', name: 'fake-image', modality: 'image', status: 'loaded' }];

    await apiRequest(app(adapter))
      .post('/api/image/image-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', referenceImage: 'data:image/png;base64,AA', params: {} })
      .expect(200);

    expect(latestEvent('Image transformation completed')).toMatchObject({
      entityId: 'local',
      message: 'local transformed an image with fake-image.',
    });
  });

  it('says the error was unknown when a transformation failed with no message', async () => {
    const adapter = imageAdapter();
    adapter.imageToImage = async () => {
      throw new Error('');
    };

    await apiRequest(app(adapter))
      .post('/api/image/image-to-image')
      .send({ modelId: 'fake-image', prompt: 'a fox', referenceImage: 'data:image/png;base64,AA', params: {} })
      .expect(500);

    expect(latestEvent('Image transformation failed')?.message).toBe('fake-image failed: unknown error');
  });
});

describe('the image workflow library routes', () => {
  it('is mounted under /api/image', async () => {
    // `registerComfyWorkflowRoutes` is shared by the image, video and 3D routers; the
    // only differences are the purpose and tone passed here.
    const res = await apiRequest(app(imageAdapter())).get('/api/image/workflows').expect(200);

    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
  });
});
