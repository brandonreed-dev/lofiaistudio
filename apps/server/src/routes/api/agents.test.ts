import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { Agent } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the agent routes.
 *
 * Two things beyond plain CRUD, and both are why this file exists: a validator that
 * refuses an agent the panel could not draw (a status that is not a status, a
 * `"false"` capability that would read as *on*), and `POST /:id/run` — the action
 * that turns the panel's ▶ Run into a recorded agent run.
 */
let createAgentsRouter: typeof import('./agents.js').createAgentsRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

/** One chat-capable model, and no Ollama (so an agent runs without its tools). */
const chat = vi.fn(async () => 'the reply');
const adapterRegistry = {
  findModel: vi.fn(async () => ({ adapter: { chat }, model: { id: 'gemma4:e4b', runtime: 'llama-cpp' } })),
  get: () => undefined,
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-agents-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createAgentsRouter } = await import('./agents.js'));
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/agents', createAgentsRouter({ adapterRegistry: adapterRegistry as never }));
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** A valid create body, overridable per test. */
function agentBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { name: 'Scout', role: 'Researcher', model: 'gemma4:e4b', ...overrides };
}

async function createAgent(body: Record<string, unknown>): Promise<Agent> {
  const res = await apiRequest(app).post('/api/agents').send(body).expect(201);
  return res.body.data as Agent;
}

describe('agent validation', () => {
  it('rejects a status outside the union', async () => {
    const res = await apiRequest(app)
      .post('/api/agents')
      .send(agentBody({ status: 'sleeping' }))
      .expect(400);

    expect(res.body.error).toContain('status must be one of active, idle, busy, disabled');
  });

  it('rejects a non-boolean capability', async () => {
    // `"false"` is the case that matters: it reads as *checked* to a human and as
    // truthy to a capability check.
    const res = await apiRequest(app)
      .post('/api/agents')
      .send(agentBody({ capabilities: { skillRead: 'false' } }))
      .expect(400);

    expect(res.body.error).toContain('capabilities.skillRead must be a boolean');
  });

  it('rejects a capability map that is not an object', async () => {
    const res = await apiRequest(app)
      .post('/api/agents')
      .send(agentBody({ capabilities: [] }))
      .expect(400);

    expect(res.body.error).toContain('capabilities must be an object');
  });

  it('rejects skillIds that are not a list of strings', async () => {
    const res = await apiRequest(app)
      .post('/api/agents')
      .send(agentBody({ skillIds: [1, 2] }))
      .expect(400);

    expect(res.body.error).toContain('skillIds must be an array of strings');
  });

  it('rejects subagentIds that are not a list of strings', async () => {
    const res = await apiRequest(app)
      .post('/api/agents')
      .send(agentBody({ subagentIds: [1] }))
      .expect(400);

    expect(res.body.error).toContain('subagentIds must be an array of strings');
  });

  it('rejects craftAppIds that are not a list of strings', async () => {
    const res = await apiRequest(app)
      .post('/api/agents')
      .send(agentBody({ craftAppIds: [1] }))
      .expect(400);

    expect(res.body.error).toContain('craftAppIds must be an array of strings');
  });

  it('rejects mcpServerIds that are not a list of strings', async () => {
    const res = await apiRequest(app)
      .post('/api/agents')
      .send(agentBody({ mcpServerIds: [1] }))
      .expect(400);

    expect(res.body.error).toContain('mcpServerIds must be an array of strings');
  });

  it('accepts a partial update and leaves the stored status alone', async () => {
    const agent = await createAgent(agentBody({ id: 'a-rename', name: 'Before', status: 'idle' }));

    const res = await apiRequest(app).put(`/api/agents/${agent.id}`).send({ name: 'After' }).expect(200);

    expect(res.body.data).toMatchObject({ name: 'After', status: 'idle' });
  });
});

describe('POST /api/agents/:id/run', () => {
  it('runs the agent, records a run, and reports whether tools were available', async () => {
    await createAgent(agentBody({ id: 'a-run', name: 'Runner', systemPrompt: 'You are Runner.' }));

    const res = await apiRequest(app).post('/api/agents/a-run/run').send({ prompt: 'Summarize the inbox' }).expect(201);

    expect(res.body.data).toMatchObject({ reply: 'the reply', toolsEnabled: false });
    expect(res.body.data.run).toMatchObject({
      agentId: 'a-run',
      label: 'Summarize the inbox',
      trigger: 'manual',
      status: 'completed',
      modelId: 'gemma4:e4b',
    });

    // The run is in the collection the panel reads, and the agent carries the stamp.
    const runs = repos.agentRunRepository.list().filter((run) => run.agentId === 'a-run');
    expect(runs).toHaveLength(1);
    expect(repos.agentRepository.list().find((entry) => entry.id === 'a-run')?.lastRunStatus).toBe('completed');
    // One activity row too, so the Activity log's "Agents" filter sees it.
    expect(
      repos.activityRepository
        .list()
        .filter((entry) => entry.type === 'agent.run.completed' && entry.entityId === 'a-run'),
    ).toHaveLength(1);
  });

  it('keeps the token counts the runtime reported on the run row', async () => {
    // The counts are known only after the call, so they travel from the adapter's
    // listener into the run row — this is the path that a selector once dropped.
    await createAgent(agentBody({ id: 'a-usage', name: 'Counter' }));
    chat.mockImplementationOnce(
      async (
        _modelId: string,
        _messages: unknown,
        _params: unknown,
        _onToken: unknown,
        onUsage?: (usage: { completion: number }) => void,
      ) => {
        onUsage?.({ completion: 12 });
        return 'counted';
      },
    );

    const res = await apiRequest(app).post('/api/agents/a-usage/run').send({ prompt: 'count' }).expect(201);

    expect(res.body.data.run).toMatchObject({ tokens: { completion: 12 }, status: 'completed' });
    expect(typeof res.body.data.run.durationMs).toBe('number');
  });

  it('400s a run with no prompt', async () => {
    await createAgent(agentBody({ id: 'a-noprompt', name: 'Quiet' }));

    const res = await apiRequest(app).post('/api/agents/a-noprompt/run').send({ prompt: '   ' }).expect(400);

    expect(res.body.error).toContain('prompt is required');
  });

  it('404s a run for an agent that is not there', async () => {
    const res = await apiRequest(app).post('/api/agents/absent/run').send({ prompt: 'x' }).expect(404);

    expect(res.body.error).toContain('Agent not found: absent');
  });

  it('records a failed run and answers with the reason when the model refuses', async () => {
    await createAgent(agentBody({ id: 'a-fail', name: 'Broken' }));
    chat.mockRejectedValueOnce(new Error('runtime is offline'));

    const res = await apiRequest(app).post('/api/agents/a-fail/run').send({ prompt: 'do it' }).expect(500);

    expect(res.body.error).toContain('runtime is offline');
    // The attempt is recorded as a failure rather than disappearing.
    const run = repos.agentRunRepository.list().find((entry) => entry.agentId === 'a-fail');
    expect(run).toMatchObject({ status: 'failed', error: 'runtime is offline' });
  });

  it('explains itself when the agent has no model', async () => {
    await createAgent(agentBody({ id: 'a-nomodel', name: 'Model-less', model: '' }));

    const res = await apiRequest(app).post('/api/agents/a-nomodel/run').send({ prompt: 'x' }).expect(500);

    expect(res.body.error).toContain('has no model');
  });
});
