import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { AgentRun } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the agent-run routes.
 *
 * The route is read-mostly by design — a run is written by the recorder at the
 * moment the agent does the work — so the interesting parts are the filters the
 * panel's one-window read depends on, and that cancel refuses a run it cannot
 * stop (a finished one) rather than pretending to.
 */
let createAgentRunsRouter: typeof import('./agentRuns.js').createAgentRunsRouter;
let repos: typeof import('../../services/repositories/index.js');
let recorder: typeof import('../../services/agents/agentRunRecorder.js');
let app: Express;
let root: string;

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-agent-runs-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createAgentRunsRouter } = await import('./agentRuns.js'));
  repos = await import('../../services/repositories/index.js');
  recorder = await import('../../services/agents/agentRunRecorder.js');

  app = express();
  app.use(express.json());
  app.use('/api/agentRuns', createAgentRunsRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** Seed a finished run directly, the way the recorder would have left it. */
function seedRun(overrides: Partial<AgentRun> & { id: string }): AgentRun {
  const run: AgentRun = {
    agentId: 'a1',
    label: 'Summarize the inbox',
    trigger: 'chat',
    status: 'completed',
    modelId: 'gemma4:e4b',
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    durationMs: 1200,
    ...overrides,
  };
  repos.agentRunRepository.add(run);
  return run;
}

describe('GET /api/agentRuns', () => {
  it('lists runs newest first', async () => {
    seedRun({ id: 'older', startedAt: '2026-01-01T00:00:00.000Z' });
    seedRun({ id: 'newer', startedAt: '2026-02-01T00:00:00.000Z' });

    const res = await apiRequest(app).get('/api/agentRuns').expect(200);
    const ids = (res.body.data as AgentRun[]).map((run) => run.id);

    expect(ids.indexOf('newer')).toBeLessThan(ids.indexOf('older'));
  });

  it('filters by agentId, status and trigger', async () => {
    seedRun({ id: 'other-agent', agentId: 'a2' });
    seedRun({ id: 'failed-run', status: 'failed' });
    seedRun({ id: 'channel-run', trigger: 'channel' });

    const byAgent = await apiRequest(app).get('/api/agentRuns?agentId=a2').expect(200);
    expect((byAgent.body.data as AgentRun[]).map((run) => run.id)).toEqual(['other-agent']);

    const byStatus = await apiRequest(app).get('/api/agentRuns?status=failed').expect(200);
    expect((byStatus.body.data as AgentRun[]).map((run) => run.id)).toContain('failed-run');

    const byTrigger = await apiRequest(app).get('/api/agentRuns?trigger=channel').expect(200);
    expect((byTrigger.body.data as AgentRun[]).map((run) => run.id)).toEqual(['channel-run']);
  });

  it('filters by `from` so the panel can ask for one window', async () => {
    seedRun({ id: 'ancient', startedAt: '2025-01-01T00:00:00.000Z' });
    seedRun({ id: 'fresh', startedAt: '2026-03-01T00:00:00.000Z' });

    const res = await apiRequest(app).get('/api/agentRuns?from=2026-01-01T00:00:00.000Z').expect(200);
    const ids = (res.body.data as AgentRun[]).map((run) => run.id);

    expect(ids).toContain('fresh');
    expect(ids).not.toContain('ancient');
  });

  it('honours the limit', async () => {
    const res = await apiRequest(app).get('/api/agentRuns?limit=1').expect(200);
    expect(res.body.data).toHaveLength(1);
  });
});

describe('POST /api/agentRuns/:id/cancel', () => {
  it('aborts an in-flight run and records it as cancelled', async () => {
    const started = recorder.startAgentRun({
      agentId: 'a1',
      label: 'Long task',
      trigger: 'manual',
      modelId: 'gemma4:e4b',
    });

    const res = await apiRequest(app).post(`/api/agentRuns/${started.run.id}/cancel`).send({}).expect(200);

    expect(res.body.data).toMatchObject({ id: started.run.id, status: 'cancelled' });
    expect(started.signal.aborted).toBe(true);
    expect(repos.agentRunRepository.list().find((run) => run.id === started.run.id)).toMatchObject({
      status: 'cancelled',
    });
  });

  it('409s a run that has already finished', async () => {
    const finished = seedRun({ id: 'done', status: 'completed' });

    const res = await apiRequest(app).post(`/api/agentRuns/${finished.id}/cancel`).send({}).expect(409);
    expect(res.body.error).toContain('already completed');
  });

  it('404s an unknown run', async () => {
    const res = await apiRequest(app).post('/api/agentRuns/absent/cancel').send({}).expect(404);
    expect(res.body.error).toContain('not found');
  });
});
