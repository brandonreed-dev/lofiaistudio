import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { SkillRun } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the skill-run log route.
 *
 * It is a filter over the recorded rows, so what matters is that each filter is the one the
 * endpoint documents — and that the order is newest-first, which is what lets the panel take
 * the first page and stop.
 */

let createSkillRunsRouter: typeof import('./skillRuns.js').createSkillRunsRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module resolves its
  // path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-skillruns-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createSkillRunsRouter } = await import('./skillRuns.js'));
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/skillRuns', createSkillRunsRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** A run with sensible defaults; extra keys are for the paths under test. */
function run(id: string, overrides: Partial<SkillRun> = {}): SkillRun {
  return {
    id,
    skillId: 's1',
    skillName: 'domain.check',
    trigger: 'panel',
    status: 'completed',
    startedAt: '2026-10-20T10:00:00.000Z',
    ...overrides,
  };
}

const list = async (query = '') =>
  (await apiRequest(app).get(`/api/skillRuns${query}`).expect(200)).body.data as SkillRun[];

beforeEach(() => {
  repos.skillRunRepository.replace([
    run('a', { startedAt: '2026-10-20T10:00:00.000Z' }),
    run('b', { skillId: 's2', trigger: 'workflow', status: 'failed', startedAt: '2026-10-21T10:00:00.000Z' }),
    run('c', { skillId: 's2', trigger: 'agent', status: 'skipped', startedAt: '2026-10-22T10:00:00.000Z' }),
  ]);
});

describe('GET /api/skillRuns', () => {
  it('answers newest first', async () => {
    expect((await list()).map((entry) => entry.id)).toEqual(['c', 'b', 'a']);
  });

  it('filters by skill', async () => {
    expect((await list('?skillId=s2')).map((entry) => entry.id)).toEqual(['c', 'b']);
  });

  it('filters by status and trigger, comma-separated', async () => {
    expect((await list('?status=failed')).map((entry) => entry.id)).toEqual(['b']);
    expect((await list('?status=skipped,failed')).map((entry) => entry.id)).toEqual(['c', 'b']);
    expect((await list('?trigger=workflow,agent')).map((entry) => entry.id)).toEqual(['c', 'b']);
  });

  it('filters by the start instant', async () => {
    expect((await list('?from=2026-10-21T00:00:00.000Z')).map((entry) => entry.id)).toEqual(['c', 'b']);
    expect((await list('?to=2026-10-21T23:59:59.000Z')).map((entry) => entry.id)).toEqual(['b', 'a']);
  });

  it('clamps the limit', async () => {
    expect(await list('?limit=1')).toHaveLength(1);
    // A nonsense limit falls back to the default rather than returning nothing.
    expect(await list('?limit=nope')).toHaveLength(3);
    // And an absurd one is capped at the documented maximum rather than honouring it.
    expect(await list('?limit=99999')).toHaveLength(3);
  });

  it('answers an empty list rather than failing when nothing matches', async () => {
    expect(await list('?skillId=absent')).toEqual([]);
  });
});
