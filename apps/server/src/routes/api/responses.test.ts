import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for `POST /api/responses` — the generic Studio dispatch route.
 *
 * It had no test file. `responses.ts` (the dispatcher) is tested directly in
 * `src/responses.test.ts`; what is pinned here is the route's own work: the body schema,
 * the two envelopes, and the one thing only the route does — wrap the call in
 * `measureUsage` so the Dashboard sees one row per request, with the runtime and token
 * counts taken from the response rather than the request.
 *
 * `modality` is validated as any string by the schema, so the dispatcher is the gate for
 * what can actually run; both a missing model and an unknown modality are pinned as 500s.
 */
let createResponsesRouter: typeof import('./responses.js').createResponsesRouter;
let repos: typeof import('../../services/repositories/index.js');
let root: string;

/** A text adapter that reports its token counts, like a real runtime does. */
function textAdapter(overrides: Record<string, unknown> = {}) {
  const model = { id: 'fake-text', name: 'fake-text', modality: 'text', status: 'loaded', runtime: 'ollama' };
  return {
    type: 'ollama',
    endpoint: 'http://localhost:11434',
    isConnected: () => true,
    getSupportedModalities: () => ['text'],
    getModels: async () => [model],
    complete: async (
      _id: string,
      _prompt: string,
      _params: unknown,
      _onDelta?: unknown,
      onUsage?: (usage: unknown) => void,
    ) => {
      onUsage?.({ prompt: 9, completion: 4, total: 13 });
      return 'generated text';
    },
    chat: async () => 'generated chat',
    ...overrides,
  };
}

/** Registry stub in the shape `AdapterRegistry` exposes to the dispatcher. */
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
    '/api/responses',
    createResponsesRouter({
      adapterRegistry: registry(adapter) as never,
      cloudAdapterRegistry: new CloudAdapterRegistry(),
    }),
  );
  return instance;
}

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module resolves its
  // path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-responses-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createResponsesRouter } = await import('./responses.js'));
  repos = await import('../../services/repositories/index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** The most recent usage row, which is what the Dashboard reads. */
function latestUsage() {
  return repos.usageEventRepository.list().at(-1);
}

describe('POST /api/responses', () => {
  it('400s a body with no model or no input', async () => {
    const instance = app(textAdapter());

    const noModel = await apiRequest(instance).post('/api/responses').send({ input: 'hi' }).expect(400);
    expect(noModel.body.success).toBe(false);
    expect(noModel.body.error).toContain('model');

    const noInput = await apiRequest(instance).post('/api/responses').send({ model: 'fake-text' }).expect(400);
    expect(noInput.body.success).toBe(false);
  });

  it('runs a text completion and returns the Studio response', async () => {
    const res = await apiRequest(app(textAdapter()))
      .post('/api/responses')
      .send({ model: 'fake-text', input: 'write something' })
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      object: 'response',
      status: 'completed',
      model: 'fake-text',
      outputText: 'generated text',
      provider: 'local',
    });
  });

  it('records one usage row per request, with the tokens the response reported', async () => {
    await apiRequest(app(textAdapter()))
      .post('/api/responses')
      .send({ model: 'fake-text', input: 'write something' })
      .expect(200);

    expect(latestUsage()).toMatchObject({
      modality: 'text',
      operation: 'response',
      source: 'api',
      status: 'completed',
      modelId: 'fake-text',
      // The response carried no runtime, so the selector falls back to the provider.
      runtime: 'local',
      tokens: { prompt: 9, completion: 4, total: 13 },
    });
  });

  it('takes the runtime from the response, not the request', async () => {
    await apiRequest(app(textAdapter()))
      .post('/api/responses')
      .send({ model: 'fake-text', input: 'hi', runtime: 'ollama' })
      .expect(200);

    expect(latestUsage()).toMatchObject({ runtime: 'ollama' });
  });

  it('carries the modality through to the usage row', async () => {
    // `modality` is only a string to the schema; the dispatcher decides whether it runs.
    await apiRequest(app(textAdapter()))
      .post('/api/responses')
      .send({ model: 'fake-text', input: 'hi', modality: 'text' })
      .expect(200);

    expect(latestUsage()).toMatchObject({ modality: 'text' });
  });

  it('404s a model the registry does not have', async () => {
    // A model id nothing serves is the caller's mistake, not a server fault: it used to read as a 500
    // in the log and in the client, which is what made a typo look like an outage.
    const res = await apiRequest(app(textAdapter()))
      .post('/api/responses')
      .send({ model: 'nope', input: 'hi' })
      .expect(404);

    expect(res.body).toMatchObject({ success: false, error: 'Text model not found: nope' });
  });

  it('records the failed attempt too, without a runtime', async () => {
    // The Dashboard's error rate needs the attempt, and a failure has no result to read a
    // runtime from, so the row omits it rather than guessing.
    await apiRequest(app(textAdapter())).post('/api/responses').send({ model: 'nope', input: 'hi' }).expect(404);

    const row = latestUsage();
    expect(row).toMatchObject({
      status: 'failed',
      error: 'Text model not found: nope',
      modality: 'text',
      operation: 'response',
    });
    expect(row?.runtime).toBeUndefined();
  });

  it('503s a runtime that is not running, rather than 500ing it', async () => {
    // The model exists and the server is healthy; the *runtime* is not up. That is a service state a
    // client can wait out, not a fault.
    const res = await apiRequest(app(textAdapter({ isConnected: () => false })))
      .post('/api/responses')
      .send({ model: 'fake-text', input: 'hi' })
      .expect(503);

    expect(res.body).toMatchObject({ success: false, error: 'ollama adapter not connected' });
  });

  it('501s a modality the dispatcher does not handle', async () => {
    // Not implemented is the honest code: the request is well formed and the server is healthy.
    const res = await apiRequest(app(textAdapter()))
      .post('/api/responses')
      .send({ model: 'fake-text', input: 'hi', modality: 'telepathy' })
      .expect(501);

    expect(res.body).toMatchObject({ success: false, error: 'Responses do not handle telepathy requests yet.' });
    expect(latestUsage()).toMatchObject({ modality: 'telepathy', status: 'failed' });
  });

  it('reports a thrown non-Error as its string form', async () => {
    const adapter = textAdapter({
      complete: async () => {
        throw 'not an Error';
      },
    });

    const res = await apiRequest(app(adapter))
      .post('/api/responses')
      .send({ model: 'fake-text', input: 'hi' })
      .expect(500);

    expect(res.body.success).toBe(false);
    expect(latestUsage()).toMatchObject({ status: 'failed', error: 'not an Error' });
  });
});
