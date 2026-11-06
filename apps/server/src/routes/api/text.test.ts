import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { AdapterRegistry } from '../../adapters/index.js';
import type { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';
import { makeFakeAdapterRegistry, makeFakeTextAdapter } from '../../test-utils/sharedTestLoaders.js';

/**
 * The text generation surface (`/chat` and `/complete`).
 *
 * Three behaviours matter beyond "it answers":
 *
 * 1. **the body is validated at the boundary** — a missing `modelId` is a 400 naming the field,
 *    never a 500 from deep inside a dispatch;
 * 2. **an unknown model is a 404**, not a 500 — a client mistake must not read as a server fault
 *    (I-29 in `docs/refactor/04-issues.md`, found by the e2e smoke);
 * 3. **every attempt is measured**, success or failure, so the Dashboard's error rate includes work
 *    that did not finish.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-text-route-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

const { createTextRouter } = await import('./text.js');
const { usageEventRepository, activityRepository } = await import('../../services/repositories/index.js');

let app: Express;

/** The shared converters are the real ones — this suite is about the route, not the mapping. */
const loadShared = async () => await import('@lofiaistudio/shared');

beforeAll(() => {
  const registry = makeFakeAdapterRegistry(makeFakeTextAdapter());
  app = express();
  app.use(express.json());
  app.use(
    '/api/text',
    createTextRouter({
      adapterRegistry: registry,
      cloudAdapterRegistry: { get: () => undefined } as unknown as CloudAdapterRegistry,
      loadShared,
    }),
  );
});

beforeEach(() => {
  usageEventRepository.replace([]);
  activityRepository.replace([]);
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

describe('POST /api/text/chat', () => {
  it('answers with the model’s reply and records one usage event', async () => {
    const res = await apiRequest(app)
      .post('/api/text/chat')
      .send({ modelId: 'fake-text-model', messages: [{ role: 'user', content: 'hello' }] })
      .expect(200);

    expect(res.body.data.text).toBe('chat: hello');

    const usage = usageEventRepository.list();
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ modality: 'text', operation: 'chat', source: 'api', status: 'completed' });
  });

  it('refuses a body with no modelId, naming the field', async () => {
    const res = await apiRequest(app)
      .post('/api/text/chat')
      .send({ messages: [{ role: 'user', content: 'hello' }] })
      .expect(400);

    expect(res.body.success).toBe(false);
    expect(String(res.body.error)).toMatch(/modelId/i);
    expect(usageEventRepository.list()).toEqual([]);
  });

  it('refuses an unknown model as a 404, not a server fault', async () => {
    // A registry that resolves nothing: the request is well formed, the model simply is not served.
    const registry = {
      get: () => undefined,
      getAll: () => [],
      findModel: async () => undefined,
      getStatuses: async () => [],
    } as unknown as AdapterRegistry;

    const empty = express();
    empty.use(express.json());
    empty.use(
      '/api/text',
      createTextRouter({
        adapterRegistry: registry,
        cloudAdapterRegistry: { get: () => undefined } as unknown as CloudAdapterRegistry,
        loadShared,
      }),
    );

    const res = await apiRequest(empty)
      .post('/api/text/chat')
      .send({ modelId: 'nobody-serves-this', messages: [{ role: 'user', content: 'hi' }] });

    expect(res.status).toBe(404);
    expect(String(res.body.error)).toContain('nobody-serves-this');
  });
});

describe('POST /api/text/complete', () => {
  it('answers with the completion and measures it', async () => {
    const res = await apiRequest(app)
      .post('/api/text/complete')
      .send({ modelId: 'fake-text-model', prompt: 'summarise this' })
      .expect(200);

    expect(res.body.data.text).toBe('completed: summarise this');
    expect(usageEventRepository.list()[0]).toMatchObject({ operation: 'completion', modality: 'text' });
  });

  it('refuses a body with no prompt', async () => {
    const res = await apiRequest(app).post('/api/text/complete').send({ modelId: 'fake-text-model' }).expect(400);

    expect(String(res.body.error)).toMatch(/prompt/i);
  });
});
