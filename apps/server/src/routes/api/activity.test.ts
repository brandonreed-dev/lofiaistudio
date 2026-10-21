import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { ActivityEvent } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for `GET /api/activity`.
 *
 * It was at 9.3% — the route is a single handler, but a dense one: nine optional
 * filters, a limit clamp and a sort, all applied to the whole collection in memory.
 * The filters are the part worth pinning, because a wrong one does not fail loudly;
 * it silently returns the wrong rows to the Activity panel.
 */
let createActivityRouter: typeof import('./activity.js').createActivityRouter;
let activityRepository: typeof import('../../services/repositories/index.js').activityRepository;
let app: Express;
let root: string;

/** One event, with every filterable field set so each filter has something to match. */
function event(overrides: Partial<ActivityEvent> & Pick<ActivityEvent, 'id'>): ActivityEvent {
  return {
    type: 'chat.created',
    title: 'Chat started',
    message: 'A new chat was opened.',
    tone: 'blue',
    entityType: 'chat',
    createdAt: '2026-01-01T10:00:00.000Z',
    ...overrides,
  };
}

const SEED: ActivityEvent[] = [
  event({ id: 'e1', createdAt: '2026-01-01T10:00:00.000Z' }),
  event({
    id: 'e2',
    type: 'workflow.completed',
    title: 'Workflow finished',
    message: 'Nightly render done.',
    entityType: 'workflows',
    projectId: 'p1',
    workspaceId: 'w1',
    repoId: 'r1',
    userId: 'u1',
    environment: 'dev',
    status: 'success',
    modelId: 'gemma4:e4b',
    durationMs: 1200,
    createdAt: '2026-01-02T10:00:00.000Z',
  }),
  event({
    id: 'e3',
    type: 'skill.deleted',
    title: 'Skill removed',
    message: 'The summarizer skill was deleted.',
    entityType: 'skills',
    projectId: 'p2',
    userId: 'u2',
    environment: 'prod',
    status: 'error',
    modelId: 'flux1-schnell',
    durationMs: 8000,
    createdAt: '2026-01-03T10:00:00.000Z',
  }),
  event({ id: 'e4', type: 'agent.created', title: 'Agent added', createdAt: '2026-01-04T10:00:00.000Z' }),
  event({ id: 'e5', type: 'chat.updated', title: 'Chat renamed', createdAt: '2026-01-05T10:00:00.000Z' }),
];

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-activity-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createActivityRouter } = await import('./activity.js'));
  ({ activityRepository } = await import('../../services/repositories/index.js'));

  for (const item of SEED) activityRepository.add(item);

  app = express();
  app.use('/api/activity', createActivityRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** Runs the route and returns the `data` array, asserting the envelope. */
async function list(query = ''): Promise<ActivityEvent[]> {
  const res = await apiRequest(app).get(`/api/activity${query}`).expect(200);
  expect(res.body.success).toBe(true);
  return res.body.data as ActivityEvent[];
}

/** The ids the route returned, for readable assertions. */
async function ids(query = ''): Promise<string[]> {
  return (await list(query)).map((item) => item.id);
}

describe('GET /api/activity', () => {
  it('returns every event, newest first', async () => {
    // The panel renders this list as-is, so the order is part of the contract.
    expect(await ids()).toEqual(['e5', 'e4', 'e3', 'e2', 'e1']);
  });

  it('searches across title, message, type and entityType', async () => {
    // One query box covers all four fields, so a term can match any of them.
    expect(await ids('?q=removed')).toEqual(['e3']); // title
    expect(await ids('?q=summarizer')).toEqual(['e3']); // message
    expect(await ids('?q=workflow.completed')).toEqual(['e2']); // type
    expect(await ids('?q=skills')).toEqual(['e3']); // entityType
  });

  it('searches case-insensitively', async () => {
    expect(await ids('?q=WORKFLOW')).toEqual(['e2']);
    expect(await ids('?q=Chat')).toEqual(['e5', 'e4', 'e1']);
  });

  it('returns nothing for a query that matches no field', async () => {
    expect(await ids('?q=zzz')).toEqual([]);
  });

  it('accepts a comma-separated type list and trims each entry', async () => {
    expect(await ids('?type=skill.deleted,agent.created')).toEqual(['e4', 'e3']);
    expect(await ids('?type=%20skill.deleted%20,%20agent.created%20')).toEqual(['e4', 'e3']);
  });

  it('filters by each scope field independently', async () => {
    expect(await ids('?projectId=p1')).toEqual(['e2']);
    expect(await ids('?workspaceId=w1')).toEqual(['e2']);
    expect(await ids('?repoId=r1')).toEqual(['e2']);
    expect(await ids('?userId=u2')).toEqual(['e3']);
    expect(await ids('?environment=prod')).toEqual(['e3']);
  });
  it('filters by outcome and model, and leaves legacy rows out of a status filter', async () => {
    // e1/e4/e5 predate instrumentation and carry no status; a status filter must
    // not read them as "error" or "success".
    expect(await ids('?status=success')).toEqual(['e2']);
    expect(await ids('?status=error')).toEqual(['e3']);
    expect(await ids('?status=success,error')).toEqual(['e3', 'e2']);
    expect(await ids('?modelId=gemma')).toEqual(['e2']);
    expect(await ids('?modelId=FLUX')).toEqual(['e3']);
    expect(await ids('?modelId=nothing')).toEqual([]);
  });

  it('filters by a minimum duration and ignores a non-numeric one', async () => {
    expect(await ids('?minDurationMs=5000')).toEqual(['e3']);
    expect(await ids('?minDurationMs=100')).toEqual(['e3', 'e2']);
    expect(await ids('?minDurationMs=abc')).toHaveLength(5);
  });

  it('bounds the range inclusively at both ends', async () => {
    const boundary = '2026-01-02T10:00:00.000Z';

    // The boundary event appears in both windows -- the comparisons are >= and <=.
    expect(await ids(`?from=${boundary}`)).toEqual(['e5', 'e4', 'e3', 'e2']);
    expect(await ids(`?to=${boundary}`)).toEqual(['e2', 'e1']);
    expect(await ids(`?from=${boundary}&to=${boundary}`)).toEqual(['e2']);
  });

  it('combines filters as AND', async () => {
    expect(await ids('?userId=u1&environment=dev')).toEqual(['e2']);
    // Same user, wrong environment -- the filters must not OR together.
    expect(await ids('?userId=u1&environment=prod')).toEqual([]);
  });

  it('slices to the requested limit', async () => {
    expect(await ids('?limit=2')).toEqual(['e5', 'e4']);
    expect(await ids('?limit=1')).toEqual(['e5']);
  });

  it('clamps a negative limit up to one', async () => {
    // Without the clamp a negative slice bound would drop the tail instead.
    expect(await ids('?limit=-5')).toEqual(['e5']);
  });

  it('falls back to the default limit for a missing, zero or non-numeric value', async () => {
    // `Number(limit) || 200` treats both `0` and `NaN` as "not given", which is why
    // `limit=0` returns the default rather than an empty list.
    expect(await ids()).toHaveLength(5);
    expect(await ids('?limit=0')).toHaveLength(5);
    expect(await ids('?limit=abc')).toHaveLength(5);
  });

  it('ignores an empty filter value rather than matching nothing', async () => {
    // A cleared search box submits `q=`, which must read as "no filter".
    expect(await ids('?q=&type=&projectId=&status=&modelId=&minDurationMs=')).toHaveLength(5);
  });

  it('reports a repository failure as a 500 in the standard envelope', async () => {
    // The handler wraps the whole body in one try/catch, so a failing store has to
    // surface as a normal failure response rather than an unhandled rejection.
    const spy = vi.spyOn(activityRepository, 'list').mockImplementation(() => {
      throw new Error('store unavailable');
    });
    try {
      const res = await apiRequest(app).get('/api/activity').expect(500);
      expect(res.body).toMatchObject({ success: false, error: 'store unavailable' });
    } finally {
      spy.mockRestore();
    }
  });
});
