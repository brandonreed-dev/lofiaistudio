import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { Webhook } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the webhook routes.
 *
 * It was at 30.4% — 48 uncovered lines, and almost all of them are
 * `POST /webhooks/trigger/:token`: the only endpoint in the app meant to be called by
 * another tool, and the only one that fires a workflow without waiting for it.
 *
 * The rate limiter is mounted by the route but skipped under test —
 * `LOFIAISTUDIO_DISABLE_RATE_LIMIT=1` is set by the runner so a suite's hundreds of
 * requests do not trip their own limiter. Its 429 behaviour, and `webhookRateLimit()`
 * itself, are covered in `services/rateLimit.test.ts`; what is proven here is that the
 * route still answers normally with the limiter in the chain.
 */
let createWebhooksRouter: typeof import('./webhooks.js').createWebhooksRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

/** Resolves by default; a test can make it reject to exercise the fire-and-forget path. */
const runWorkflow = vi.fn(async () => ({ id: 'run-1', status: 'completed' }));
/** The job-event seam: the trigger endpoint emits `webhook.received`. */
const emit = vi.fn(async () => [] as string[]);

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-webhooks-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createWebhooksRouter } = await import('./webhooks.js'));
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/webhooks', createWebhooksRouter({ runWorkflow: runWorkflow as never, emit }));
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** Stores a webhook directly, so a test only has to name the fields it cares about. */
function seedWebhook(overrides: Partial<Webhook> & { id: string }): Webhook {
  const webhook = { name: overrides.id, enabled: true, workflowId: 'w1', token: 'tok-1', ...overrides } as Webhook;
  repos.webhookRepository.add(webhook as never);
  return webhook;
}

/** The stored webhook, read back from the repository. */
function storedWebhook(id: string): Webhook | undefined {
  return repos.webhookRepository.list().find((webhook) => webhook.id === id);
}

describe('POST /api/webhooks/trigger/:token', () => {
  beforeAll(() => {
    // The workflow the seeded webhooks point at, plus one to prove the lookup filters.
    repos.workflowRepository.add({ id: 'w1', name: 'Nightly render', project: '' } as never);
  });

  beforeEach(() => {
    runWorkflow.mockClear();
    runWorkflow.mockResolvedValue({ id: 'run-1', status: 'completed' } as never);
    emit.mockClear();
  });

  it('emits a job event naming the webhook and the workflow', async () => {
    seedWebhook({ id: 'evt', token: 'tok-evt', name: 'Deploy hook' });

    await apiRequest(app).post('/api/webhooks/trigger/tok-evt').send({ topic: 'release' }).expect(200);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'webhook.received',
        payload: expect.objectContaining({
          webhookId: 'evt',
          webhookName: 'Deploy hook',
          workflowId: 'w1',
          body: { topic: 'release' },
        }),
      }),
    );
  });

  it('keeps the webhook token out of the event payload', async () => {
    seedWebhook({ id: 'secret', token: 'super-secret-token' });

    await apiRequest(app).post('/api/webhooks/trigger/super-secret-token').send({}).expect(200);

    // A payload is stored as the run's `input` and rendered in the panel; the token is the caller's
    // credential, and a webhook that leaked it into a job's history would be a poor trade.
    expect(JSON.stringify(emit.mock.calls)).not.toContain('super-secret-token');
  });

  it('contains a throwing job-event listener', async () => {
    // Same containment as the workflow runner's: a webhook call must not fail because the
    // job dispatcher did. The emit is awaited inside a try/catch, so this answers 200.
    seedWebhook({ id: 'contained', token: 'tok-contained' });
    emit.mockRejectedValueOnce(new Error('dispatcher down'));

    await apiRequest(app).post('/api/webhooks/trigger/tok-contained').send({}).expect(200);
  });

  it('still fires when no job-event listener is wired at all', async () => {
    // `emit` is optional on the deps object — a caller that does not wire job events must
    // still be able to trigger a webhook.
    const bare = express();
    bare.use(express.json());
    bare.use('/api/webhooks', createWebhooksRouter({ runWorkflow: runWorkflow as never }));
    seedWebhook({ id: 'no-emit', token: 'tok-no-emit' });

    await apiRequest(bare).post('/api/webhooks/trigger/tok-no-emit').send({}).expect(200);
  });

  it('404s a token that matches no webhook', async () => {
    const res = await apiRequest(app).post('/api/webhooks/trigger/absent').send({}).expect(404);

    expect(res.body.error).toBe('Webhook not found or disabled');
    expect(runWorkflow).not.toHaveBeenCalled();
  });

  it('404s a webhook that is disabled', async () => {
    // Disabling a webhook has to stop it firing, not just hide it from the list.
    seedWebhook({ id: 'off', token: 'tok-off', enabled: false });

    const res = await apiRequest(app).post('/api/webhooks/trigger/tok-off').send({}).expect(404);

    expect(res.body.error).toBe('Webhook not found or disabled');
    expect(runWorkflow).not.toHaveBeenCalled();
  });

  it('answers an unknown token and a disabled webhook identically', async () => {
    // Enumeration: the response must not distinguish "no such token" from "that token is
    // switched off". This endpoint is reachable without the launch token (S-11), so the
    // token is the credential and probing it must not be informative.
    seedWebhook({ id: 'off-parity', token: 'tok-off-parity', enabled: false });

    const unknown = await apiRequest(app).post('/api/webhooks/trigger/no-such-token-at-all').send({}).expect(404);
    const disabled = await apiRequest(app).post('/api/webhooks/trigger/tok-off-parity').send({}).expect(404);

    expect(disabled.body).toEqual(unknown.body);
    expect(disabled.status).toBe(unknown.status);
  });

  it('skips a row that has no token rather than matching an empty presentation', async () => {
    // A hand-edited row (or an older import) can lack a token. "No stored token" must not be
    // treated as a match for whatever was presented.
    seedWebhook({ id: 'tokenless', token: undefined as never });

    const res = await apiRequest(app).post('/api/webhooks/trigger/anything-at-all').send({}).expect(404);

    expect(runWorkflow).not.toHaveBeenCalled();
    expect(res.body.error).toBe('Webhook not found or disabled');
  });

  it('404s when the webhook points at a workflow that is gone', async () => {
    seedWebhook({ id: 'dangling', token: 'tok-dangling', workflowId: 'w-deleted' });

    const res = await apiRequest(app).post('/api/webhooks/trigger/tok-dangling').send({}).expect(404);

    expect(res.body.error).toBe('Workflow not found: w-deleted');
    expect(runWorkflow).not.toHaveBeenCalled();
  });

  it('accepts the trigger and names the workflow it fired', async () => {
    seedWebhook({ id: 'accept', token: 'tok-accept' });

    const res = await apiRequest(app).post('/api/webhooks/trigger/tok-accept').send({}).expect(200);

    expect(res.body.data).toEqual({ accepted: true, workflowName: 'Nightly render' });
  });

  it('passes the request body through as the workflow input', async () => {
    seedWebhook({ id: 'body', token: 'tok-body' });

    await apiRequest(app).post('/api/webhooks/trigger/tok-body').send({ topic: 'release notes' }).expect(200);

    expect(runWorkflow).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'w1' }),
      'task',
      expect.objectContaining({ topic: 'release notes' }),
    );
  });

  it('records when the webhook last fired', async () => {
    seedWebhook({ id: 'fired', token: 'tok-fired' });

    await apiRequest(app).post('/api/webhooks/trigger/tok-fired').send({}).expect(200);

    expect(storedWebhook('fired')?.lastTriggeredAt).toBeTruthy();
  });

  it('records an activity event naming both the webhook and the workflow', async () => {
    seedWebhook({ id: 'activity', token: 'tok-activity', name: 'Deploy hook' });

    await apiRequest(app).post('/api/webhooks/trigger/tok-activity').send({}).expect(200);

    const event = repos.activityRepository.list().find((entry) => entry.entityId === 'activity');
    expect(event).toMatchObject({
      type: 'webhook.triggered',
      tone: 'purple',
      message: 'Webhook "Deploy hook" triggered workflow "Nightly render".',
    });
  });

  it('answers accepted even when the run fails, because it does not wait for it', async () => {
    // The whole point of the endpoint is to acknowledge and get out of the way. A
    // failing run is logged, not returned -- the caller has already been told yes.
    seedWebhook({ id: 'failing', token: 'tok-failing' });
    runWorkflow.mockRejectedValueOnce(new Error('executor exploded'));

    const res = await apiRequest(app).post('/api/webhooks/trigger/tok-failing').send({}).expect(200);

    expect(res.body.data).toMatchObject({ accepted: true });
  });

  it('reports a failing store as a 500 in the standard envelope', async () => {
    const spy = vi.spyOn(repos.webhookRepository, 'list').mockImplementation(() => {
      throw new Error('store unavailable');
    });
    try {
      const res = await apiRequest(app).post('/api/webhooks/trigger/anything').send({}).expect(500);

      expect(res.body).toMatchObject({ success: false, error: 'store unavailable' });
    } finally {
      spy.mockRestore();
    }
  });
});

describe('webhook CRUD', () => {
  it('creates and lists a webhook', async () => {
    const res = await apiRequest(app).post('/api/webhooks').send({ name: 'New hook' }).expect(201);

    expect(res.body.data).toMatchObject({ name: 'New hook' });
    const list = await apiRequest(app).get('/api/webhooks').expect(200);
    expect((list.body.data as Webhook[]).map((webhook) => webhook.name)).toContain('New hook');
  });
});
