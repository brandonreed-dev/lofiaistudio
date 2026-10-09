import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import { apiRequest } from '../../test-utils/transportAuth.js';
import { responseVideo, videoToResponseRequest } from '@lofiaistudio/shared';

/**
 * Video generation routes.
 *
 * These had no test at all, and Step 9 rewrote them to run through
 * `runStudioResponse` like images and text — so what is pinned here is the new
 * pipeline: the shared converter builds the request, the shared extractor reads the
 * result, and the cloud registry is threaded through (a provider that offers video
 * would serve it without the route knowing).
 */
const root = mkdtempSync(join(tmpdir(), 'lofi-video-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = root;

const { createVideoRouter } = await import('./video.js');

/** ComfyUI-shaped fake that claims the video modality. */
function videoAdapter() {
  const model = {
    id: 'fake-video',
    name: 'fake-video',
    modality: 'video',
    status: 'loaded',
    runtime: 'comfyui',
  };
  return {
    type: 'comfyui',
    endpoint: 'http://localhost:8188',
    isConnected: () => true,
    getSupportedModalities: () => ['video'],
    getModels: async () => [model],
    textToVideo: async () => ({ videoFile: 'data:video/mp4;base64,AA', duration: 2, frames: 16 }),
    imageToVideo: async () => ({ videoFile: 'data:video/mp4;base64,AA', duration: 3, frames: 24 }),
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
    '/api/video',
    createVideoRouter({
      adapterRegistry: registry(adapter) as never,
      cloudAdapterRegistry: new CloudAdapterRegistry(),
      // The real converters: they are pure, and using them keeps this honest about
      // the shape the panel actually sends.
      loadShared: async () => ({ videoToResponseRequest, responseVideo }),
    }),
  );
  return instance;
}

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

describe('POST /api/video/text-to-video', () => {
  it('renders through the resolved adapter', async () => {
    const res = await apiRequest(app(videoAdapter()))
      .post('/api/video/text-to-video')
      .send({ modelId: 'fake-video', prompt: 'a cat surfing' })
      .expect(200);

    expect(res.body.data).toEqual({ videoFile: 'data:video/mp4;base64,AA', duration: 2, frames: 16 });
  });

  it('reports a model nothing serves', async () => {
    const res = await apiRequest(app(undefined))
      .post('/api/video/text-to-video')
      .send({ modelId: 'none', prompt: 'a cat surfing' })
      .expect(500);

    expect(String(res.body.error)).toContain('Video model not found: none');
  });

  it('rejects a request with no prompt', async () => {
    await apiRequest(app(videoAdapter()))
      .post('/api/video/text-to-video')
      .send({ modelId: 'fake-video' })
      .expect(400);
  });
});

describe('POST /api/video/image-to-video', () => {
  it('passes the reference image through to the adapter', async () => {
    const res = await apiRequest(app(videoAdapter()))
      .post('/api/video/image-to-video')
      .send({ modelId: 'fake-video', prompt: 'animate this', referenceImage: 'data:image/png;base64,AA' })
      .expect(200);

    expect(res.body.data.frames).toBe(24);
  });
});
