// Must be first: pins the store to a tmp dir before the route tree (and thus
// `db/index.ts`) resolves any path. See test-utils/isolatedStore.ts.
import { isolatedStoreDir } from '../test-utils/isolatedStore.js';
import express from 'express';
import { join } from 'path';
import { describe, it, expect, beforeAll } from 'vitest';
import { Router } from 'express';
import { createApiRouteHelpers } from '../routes/api/context.js';
import { registerApiRoutes } from '../routes/api/registerApiRoutes.js';
import { makeFakeTextAdapter, makeFakeAdapterRegistry, testLoadShared } from '../test-utils/sharedTestLoaders.js';
import { apiRequest } from '../test-utils/transportAuth.js';

// Minimal fake adapter to exercise runStudioResponse for text modality is supplied by sharedTestLoaders

describe('API integration (registerApiRoutes)', () => {
  let app: express.Express;

  beforeAll(async () => {
    // Seed the (isolated) store so `/api/settings` has an `app` settings record
    // to return. Without this the route's `getSetting('app')!` yields undefined
    // and the assertion below passes only against a developer's live store.
    const { initializeDatabase } = await import('../db/index.js');
    initializeDatabase();

    app = express();
    app.use(express.json());

    const router = Router();
    const helpers = createApiRouteHelpers(router);

    const fakeAdapter = makeFakeTextAdapter();
    const fakeRegistry = makeFakeAdapterRegistry(fakeAdapter);

    // Provide minimal context expected by registerApiRoutes
    const context = {
      router,
      adapterRegistry: fakeRegistry,
      ...helpers,
      runWorkflow: async () => ({ id: 'wf', trigger: 'test', status: 'completed' }),
      getTtsModel: async () => undefined,
      getVideoModel: async () => undefined,
    } as any;

    registerApiRoutes(context, { loadShared: testLoadShared });
    app.use('/api', router);
  });

  it('GET /api/settings returns app settings', async () => {
    const res = await apiRequest(app).get('/api/settings').expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toBeDefined();
  });

  it('GET /api/settings/storage-paths reports the resolved media and store roots', async () => {
    const res = await apiRequest(app).get('/api/settings/storage-paths').expect(200);
    expect(res.body.success).toBe(true);

    const data = res.body.data;
    // This harness pins LOFIAISTUDIO_CONFIG_DIR, which sets both roots.
    expect(data.overridden).toBe(true);
    expect(data.dataDir).toBe(data.databaseDir);
    expect(data.storePath.startsWith(data.databaseDir)).toBe(true);
    expect(data.outputsDir.startsWith(data.dataDir)).toBe(true);
    expect(data.encryptionKeyPath.startsWith(data.databaseDir)).toBe(true);
    // The models root defaults to <media root>/models.
    expect(data.modelsDir).toBe(data.defaultModelsDir);
    expect(data.modelsDir).toBe(join(data.dataDir, 'models'));
    expect(data.envVars).toEqual({
      data: 'LOFIAISTUDIO_DATA_DIR',
      database: 'LOFIAISTUDIO_DB_DIR',
      master: 'LOFIAISTUDIO_CONFIG_DIR',
    });
  });

  it('PUT /api/settings rejects a relative modelsDir but accepts an absolute one', async () => {
    const rejected = await apiRequest(app).put('/api/settings').send({ modelsDir: 'relative/models' }).expect(400);
    expect(rejected.body.success).toBe(false);
    expect(rejected.body.error).toMatch(/absolute path/);

    const absolute = join(isolatedStoreDir, 'custom-models');
    const accepted = await apiRequest(app).put('/api/settings').send({ modelsDir: absolute }).expect(200);
    expect(accepted.body.data.modelsDir).toBe(absolute);

    // The reported models root follows the setting without a restart.
    const after = await apiRequest(app).get('/api/settings/storage-paths').expect(200);
    expect(after.body.data.modelsDir).toBe(absolute);

    // An empty string resets to the default.
    const reset = await apiRequest(app).put('/api/settings').send({ modelsDir: '' }).expect(200);
    expect(reset.body.data.modelsDir).toBeUndefined();
  });

  it('POST /api/responses for text modality returns generated text', async () => {
    const payload = {
      model: 'fake-text-model',
      input: 'hello world',
      providerOptions: { localai: { modality: 'text' } },
    };

    const res = await apiRequest(app).post('/api/responses').send(payload).expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveProperty('output');
    const outputText = res.body.data.outputText as string;
    expect(outputText).toContain('hello world');
  });

  /**
   * Request validation. These bodies used to be cast (`req.body as { … }`), so a
   * missing required field reached an adapter and surfaced as a 500 — or, worse,
   * was stored. They must now fail at the boundary with the offending field named.
   */
  describe('request validation', () => {
    it('rejects a completion with no prompt, naming the field', async () => {
      const res = await apiRequest(app).post('/api/text/complete').send({ modelId: 'm' }).expect(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/prompt/);
    });

    it('rejects a chat request with an empty message list', async () => {
      const res = await apiRequest(app).post('/api/text/chat').send({ modelId: 'm', messages: [] }).expect(400);
      expect(res.body.error).toMatch(/messages/);
    });

    it('rejects a generation param of the wrong type', async () => {
      const res = await apiRequest(app)
        .post('/api/image/text-to-image')
        .send({ modelId: 'm', prompt: 'p', params: { steps: 'twenty' } })
        .expect(400);
      expect(res.body.error).toMatch(/params\.steps/);
    });

    it('rejects a Studio response with no model', async () => {
      const res = await apiRequest(app).post('/api/responses').send({ input: 'hello' }).expect(400);
      expect(res.body.error).toMatch(/model/);
    });

    it('rejects an image-to-image request with no reference image', async () => {
      const res = await apiRequest(app)
        .post('/api/image/image-to-image')
        .send({ modelId: 'm', prompt: 'p' })
        .expect(400);
      expect(res.body.error).toMatch(/referenceImage/);
    });

    it('rejects a CRUD create with no name and a non-object body', async () => {
      const noName = await apiRequest(app).post('/api/agents').send({ role: 'helper' }).expect(400);
      expect(noName.body.error).toMatch(/name/);

      const arrayBody = await apiRequest(app)
        .post('/api/agents')
        .send([{ name: 'x' }])
        .expect(400);
      expect(arrayBody.body.error).toMatch(/Invalid request body/);
    });

    it('accepts a well-formed CRUD create and keeps fields the schema does not model', async () => {
      const res = await apiRequest(app)
        .post('/api/agents')
        .send({ name: 'Validation Agent', systemPrompt: 'hi', customField: 'kept' })
        .expect(201);

      expect(res.body.data.name).toBe('Validation Agent');
      expect(res.body.data.id).toBeTruthy();
      // Loose schema: unknown keys are preserved rather than stripped.
      expect(res.body.data.customField).toBe('kept');

      const updated = await apiRequest(app)
        .put(`/api/agents/${res.body.data.id}`)
        .send({ description: 'changed' })
        .expect(200);
      expect(updated.body.data.description).toBe('changed');
      expect(updated.body.data.name).toBe('Validation Agent');
    });
  });
});
