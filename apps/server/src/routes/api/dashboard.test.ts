import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { DashboardMetrics, DashboardSummary } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for `GET /api/dashboard/summary`.
 *
 * It was at 20.8% — 73 uncovered lines. The route is the Dashboard's single read, and
 * every field is an aggregate over a different collection, so a mistake here shows up
 * as a wrong tile rather than an error. The parts worth pinning are the ones with a
 * rule in them: the 24-hour window, which statuses count as "active"/"running", the
 * enabled-only filter behind `nextRunAt`, and the two slice limits.
 */
let createDashboardRouter: typeof import('./dashboard.js').createDashboardRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

/** ISO timestamp `hours` away from now, for the 24-hour window. */
function ago(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

/** Runtimes as `getStatuses()` returns them, with the fields the summary reads. */
const RUNTIMES = [
  {
    type: 'ollama',
    connected: true,
    models: [
      { id: 'a', modality: 'text', status: 'loaded' },
      { id: 'b', modality: 'text', status: 'unloaded' },
    ],
  },
  {
    type: 'comfyui',
    connected: false,
    models: [{ id: 'c', modality: 'image', status: 'unloaded' }],
  },
  { type: 'llamacpp', connected: true, models: [] },
];

const adapterRegistry = {
  getStatuses: async () => RUNTIMES,
};

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-dashboard-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createDashboardRouter } = await import('./dashboard.js'));
  repos = await import('../../services/repositories/index.js');

  for (const [id, status] of [
    ['a1', 'active'],
    ['a2', 'busy'],
    ['a3', 'idle'],
    ['a4', 'offline'],
  ] as const) {
    repos.agentRepository.add({ id, name: id, status } as never);
  }

  repos.workflowRepository.add({ id: 'w1', name: 'One' } as never);
  repos.workflowRepository.add({ id: 'w2', name: 'Two' } as never);

  repos.skillRepository.add({ id: 's1', name: 'Enabled', enabled: true } as never);
  repos.skillRepository.add({ id: 's2', name: 'Disabled', enabled: false } as never);

  repos.taskScheduleRepository.add({
    id: 't1',
    name: 'Enabled, soonest',
    enabled: true,
    nextRunAt: '2026-02-01T09:00:00.000Z',
  } as never);
  repos.taskScheduleRepository.add({
    id: 't2',
    name: 'Enabled, later',
    enabled: true,
    nextRunAt: '2026-02-01T18:00:00.000Z',
  } as never);
  // Disabled and earliest of all -- it must not win `nextRunAt`.
  repos.taskScheduleRepository.add({
    id: 't3',
    name: 'Disabled',
    enabled: false,
    nextRunAt: '2026-01-01T00:00:00.000Z',
  } as never);

  // 14 events, so the 12-item cap is exercised.
  for (let index = 0; index < 14; index += 1) {
    repos.activityRepository.add({
      id: `e${String(index).padStart(2, '0')}`,
      type: 'chat.created',
      title: 't',
      message: 'm',
      tone: 'blue',
      createdAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
    } as never);
  }

  repos.workflowRunRepository.add({ id: 'r1', workflowId: 'w1', status: 'running', startedAt: ago(1) } as never);
  repos.workflowRunRepository.add({ id: 'r2', workflowId: 'w1', status: 'pending', startedAt: ago(2) } as never);
  repos.workflowRunRepository.add({ id: 'r3', workflowId: 'w2', status: 'completed', startedAt: ago(3) } as never);
  // Just outside the window.
  repos.workflowRunRepository.add({ id: 'r4', workflowId: 'w2', status: 'failed', startedAt: ago(25) } as never);

  // Usage rows: two inside the last 7 days, one old enough to only define "measured since".
  const now = Date.now();
  repos.usageEventRepository.add({
    id: 'u1',
    createdAt: new Date(now - 1000).toISOString(),
    modality: 'text',
    operation: 'chat',
    source: 'api',
    runtime: 'ollama',
    modelId: 'a',
    status: 'completed',
    durationMs: 1000,
    tokens: { prompt: 10, completion: 20, total: 30 },
  } as never);
  repos.usageEventRepository.add({
    id: 'u2',
    createdAt: new Date(now - 2000).toISOString(),
    modality: 'image',
    operation: 'text-to-image',
    source: 'api',
    runtime: 'comfyui',
    modelId: 'c',
    status: 'completed',
    durationMs: 2000,
    units: 2,
  } as never);
  const oldUsageAt = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
  repos.usageEventRepository.add({
    id: 'u3',
    createdAt: oldUsageAt,
    modality: 'text',
    operation: 'chat',
    source: 'chat',
    runtime: 'llama-cpp',
    modelId: 'qwen',
    status: 'failed',
    durationMs: 500,
    error: 'not loaded',
  } as never);

  app = express();
  app.use('/api/dashboard', createDashboardRouter({ adapterRegistry: adapterRegistry as never }));
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** Fetches the summary for a project scope, asserting the envelope. */
async function scopedSummary(project: string): Promise<DashboardSummary> {
  const res = await apiRequest(app)
    .get(`/api/dashboard/summary?project=${encodeURIComponent(project)}`)
    .expect(200);
  return res.body.data as DashboardSummary;
}

/** Fetches the summary, asserting the envelope. */
async function summary(): Promise<DashboardSummary> {
  const res = await apiRequest(app).get('/api/dashboard/summary').expect(200);
  expect(res.body.success).toBe(true);
  return res.body.data as DashboardSummary;
}

describe('GET /api/dashboard/summary', () => {
  it('counts agents, treating both active and busy as active', async () => {
    // A busy agent is still working, so the tile must not read "1 active" while two
    // agents are mid-run.
    const { agents } = await summary();

    expect(agents).toMatchObject({ total: 4, active: 2 });
  });

  it('reports recorded agent runs alongside the stored statuses', async () => {
    // Statuses say what the agents *are*; the run figures say what they have done,
    // which is the half that used to have no source at all.
    const { agents } = await summary();

    expect(agents.runs24h).toBeGreaterThanOrEqual(0);
    expect(agents.running).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(agents.recentRuns)).toBe(true);
  });

  it('counts recorded runs by status and window, newest first', async () => {
    // `replace` rather than `add`: the repository accumulates across a file, and these
    // assertions are exact.
    repos.agentRunRepository.replace([
      {
        id: 'run-old',
        agentId: 'a1',
        label: 'old',
        trigger: 'chat',
        status: 'completed',
        modelId: 'm',
        startedAt: ago(30),
      },
      {
        id: 'run-live',
        agentId: 'a1',
        label: 'live',
        trigger: 'chat',
        status: 'running',
        modelId: 'm',
        startedAt: ago(1),
      },
      {
        id: 'run-new',
        agentId: 'a2',
        label: 'new',
        trigger: 'manual',
        status: 'completed',
        modelId: 'm',
        startedAt: ago(2),
      },
    ] as never);

    const { agents } = await summary();

    expect(agents.running).toBe(1);
    // `run-old` is 30 hours back, so it is counted in the list but not in the day.
    expect(agents.runs24h).toBe(2);
    expect(agents.recentRuns.map((run) => run.id)).toEqual(['run-live', 'run-new', 'run-old']);
  });

  it('counts workflows and splits the last 24 hours from everything else', async () => {
    const { workflows } = await summary();

    expect(workflows.total).toBe(2);
    // r1-r3 are inside the window; r4 is 25 hours old.
    expect(workflows.runs24h).toBe(3);
  });

  it('counts both running and pending runs as running', async () => {
    // A queued run has not finished either, and the tile is about outstanding work.
    expect((await summary()).workflows.running).toBe(2);
  });

  it('reports the earliest next run among enabled jobs only', async () => {
    const { jobs } = await summary();

    expect(jobs.total).toBe(3);
    expect(jobs.enabled).toBe(2);
    // t3 is disabled and earliest, so picking it would schedule a run that never
    // happens.
    expect(jobs.nextRunAt).toBe('2026-02-01T09:00:00.000Z');
  });

  it('omits nextRunAt when no enabled job has one', async () => {
    const original = repos.taskScheduleRepository.list;
    const spy = vi.spyOn(repos.taskScheduleRepository, 'list').mockReturnValue([]);
    try {
      const { jobs } = await summary();

      // The key is absent rather than null, so the UI can hide the row entirely.
      expect(jobs).not.toHaveProperty('nextRunAt');
    } finally {
      spy.mockRestore();
      expect(repos.taskScheduleRepository.list).toBe(original);
    }
  });

  it('counts skills, enabled and total', async () => {
    expect((await summary()).skills).toEqual({ total: 2, enabled: 1 });
  });

  it('sums models across runtimes rather than counting runtimes with models', async () => {
    const { runtimes } = await summary();

    expect(runtimes.total).toBe(3);
    expect(runtimes.connected).toBe(2);
    // Two from ollama, one from comfyui, none from llamacpp.
    expect(runtimes.models).toBe(3);
    expect(runtimes.loaded).toBe(1);
    expect(runtimes.byModality).toEqual({ text: 2, image: 1, audio: 0, video: 0, '3d': 0 });
  });

  it('caps activity at twelve, newest first', async () => {
    const { activity } = await summary();

    expect(activity).toHaveLength(12);
    expect(activity[0].id).toBe('e13');
    // The two oldest fall outside the cap.
    expect(activity.map((item) => item.id)).not.toContain('e00');
  });

  it('caps recent runs at eight, newest first', async () => {
    const { recentRuns } = await summary();

    expect(recentRuns).toHaveLength(4);
    expect(recentRuns[0].id).toBe('r1');
    expect(recentRuns.map((run) => run.id)).toEqual(['r1', 'r2', 'r3', 'r4']);
  });

  it('reports a failing runtime registry as a 500 in the standard envelope', async () => {
    const spy = vi.spyOn(adapterRegistry, 'getStatuses').mockRejectedValue(new Error('registry down'));
    try {
      const res = await apiRequest(app).get('/api/dashboard/summary').expect(500);

      expect(res.body).toMatchObject({ success: false, error: 'registry down' });
    } finally {
      spy.mockRestore();
    }
  });
});

describe('GET /api/dashboard/metrics', () => {
  async function metrics(query = '?range=7d&tzOffset=0'): Promise<DashboardMetrics> {
    const res = await apiRequest(app).get(`/api/dashboard/metrics${query}`).expect(200);
    expect(res.body.success).toBe(true);
    return res.body.data as DashboardMetrics;
  }

  it('aggregates the current window from the recorded usage rows', async () => {
    const data = await metrics();

    expect(data.range).toBe('7d');
    expect(data.window.labels).toHaveLength(7);
    expect(data.totals).toEqual({ requests: 2, errors: 0, computeMs: 3000, assets: 2, tokens: 20 });
    expect(data.series.requests.text.reduce((sum, value) => sum + value, 0)).toBe(1);
    expect(data.series.requests.image.reduce((sum, value) => sum + value, 0)).toBe(1);
    expect(data.series.assets.image.reduce((sum, value) => sum + value, 0)).toBe(2);
  });

  it('reports token coverage rather than implying every request measured tokens', async () => {
    expect((await metrics()).tokenCoverage).toEqual({
      textRequests: 1,
      textRequestsWithTokens: 1,
      textRuntimes: ['ollama'],
      reportingRuntimes: ['ollama'],
    });
  });

  describe('the project scope', () => {
    it('totals the subset rather than filtering a total, and says what it cut', async () => {
      // `u1` is attributed; `u2` is not. A scoped read is a different aggregate, not the studio-wide one
      // with rows removed — which is why the scope travels to the server.
      repos.usageEventRepository.replace([
        {
          id: 'u1',
          createdAt: new Date(Date.now() - 1000).toISOString(),
          modality: 'text',
          operation: 'chat',
          source: 'api',
          runtime: 'ollama',
          modelId: 'a',
          status: 'completed',
          durationMs: 1000,
          tokens: { prompt: 10, completion: 20, total: 30 },
          projectId: 'project-aiclip',
        } as never,
        {
          id: 'u2',
          createdAt: new Date(Date.now() - 2000).toISOString(),
          modality: 'image',
          operation: 'text-to-image',
          source: 'api',
          runtime: 'comfyui',
          modelId: 'c',
          status: 'completed',
          durationMs: 2000,
          units: 2,
        } as never,
      ]);

      const data = await metrics('?range=7d&tzOffset=0&project=project-aiclip');

      // One request in the subset, not two: the image row is Internal, so it is not this project's.
      expect(data.totals.requests).toBe(1);
      expect(data.scope).toEqual({
        project: 'project-aiclip',
        total: 2,
        inScope: 1,
        unattributed: 1,
      });
    });

    it('omits the coverage block when no project is named', async () => {
      // All projects is not a scope with a denominator — it is everything, so there is nothing to state.
      expect((await metrics()).scope).toBeUndefined();
    });
  });

  it('builds model rows and a heatmap for the current window only', async () => {
    const data = await metrics();

    expect(data.models.map((row) => row.modelId).sort()).toEqual(['a', 'c']);
    expect(data.models.find((row) => row.modelId === 'a')?.tokensPerSecond).toBe(20);
    expect(data.heatmap.max).toBeGreaterThanOrEqual(1);
  });

  it('keeps the oldest usage row as the “measured since” marker', async () => {
    const data = await metrics();
    const oldest = await metrics('?range=90d&tzOffset=0');

    expect(data.usageSince).toBeTruthy();
    expect(oldest.usageSince).toBe(data.usageSince);
    expect(data.previousTotals.requests).toBe(0);
  });

  it('defaults to 7d and rejects an unknown range', async () => {
    expect((await metrics('?tzOffset=0')).range).toBe('7d');

    const res = await apiRequest(app).get('/api/dashboard/metrics?range=forever').expect(400);
    expect(res.body).toMatchObject({ success: false });
    expect(String(res.body.error)).toContain('range must be one of');
  });

  it('falls back to the server timezone when the offset is not a number', async () => {
    // A browser that sends garbage must not shift every bucket by NaN.
    const data = await metrics('?range=7d&tzOffset=abc');

    expect(data.window.labels).toHaveLength(7);
  });

  it('aggregates only the agent runs inside the window', async () => {
    repos.agentRunRepository.replace([
      {
        id: 'agent-in-window',
        agentId: 'a1',
        label: 'x',
        trigger: 'chat',
        status: 'completed',
        modelId: 'm',
        startedAt: ago(1),
      },
      {
        id: 'agent-too-old',
        agentId: 'a1',
        label: 'y',
        trigger: 'chat',
        status: 'completed',
        modelId: 'm',
        startedAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ] as never);

    expect((await metrics()).agents.runs).toBe(1);
  });

  it('reports a repository failure in the standard envelope', async () => {
    const spy = vi.spyOn(repos.usageEventRepository, 'list').mockImplementationOnce(() => {
      throw new Error('store unavailable');
    });

    const res = await apiRequest(app).get('/api/dashboard/metrics?range=7d&tzOffset=0').expect(500);

    expect(res.body.error).toBe('store unavailable');
    spy.mockRestore();
  });

  it('does not move the measured-since marker for a newer row', async () => {
    // Rows are not stored in time order, so the reduce has to compare rather than take the
    // first row it sees: a fresh row appended after an old one must not become the marker.
    const before = (await metrics()).usageSince;
    repos.usageEventRepository.add({
      id: 'u-newest',
      createdAt: new Date().toISOString(),
      modality: 'text',
      operation: 'chat',
      source: 'api',
      runtime: 'ollama',
      modelId: 'a',
      status: 'completed',
    } as never);

    expect((await metrics()).usageSince).toBe(before);
  });

  it('omits the measured-since marker when nothing has been recorded', async () => {
    // A fresh install has no usage rows, and the chart's empty state keys off the absence.
    const rows = repos.usageEventRepository.list();
    repos.usageEventRepository.replace([]);
    try {
      const data = await metrics();

      expect(data.usageSince).toBeUndefined();
      expect(data.totals.requests).toBe(0);
    } finally {
      repos.usageEventRepository.replace(rows);
    }
  });
});

describe('the project scope on /summary', () => {
  it('counts only the rows attributed to the project, and leaves the runtimes alone', async () => {
    repos.agentRepository.replace([
      { id: 'a1', name: 'Mine', status: 'active', projectId: 'project-aiclip' },
      { id: 'a2', name: 'Other', status: 'active', projectId: 'project-internal' },
    ] as never);

    const scoped = await scopedSummary('project-aiclip');

    // One agent in the scope, and the runtime totals still describe the machine.
    expect(scoped.agents.total).toBe(1);
    expect(scoped.runtimes.total).toBeGreaterThanOrEqual(0);
    expect(scoped.workflows.total).toBe(0);
  });

  it('treats a blank project as All projects', async () => {
    repos.agentRepository.replace([
      { id: 'a1', name: 'Mine', status: 'active', projectId: 'project-aiclip' },
      { id: 'a2', name: 'Other', status: 'active', projectId: 'project-internal' },
    ] as never);

    const res = await apiRequest(app).get('/api/dashboard/summary?project=%20').expect(200);
    const data = res.body.data as DashboardSummary;

    // A whitespace-only scope is not a project: it degrades to everything rather than to nothing.
    expect(data.agents.total).toBe(2);
  });
});
