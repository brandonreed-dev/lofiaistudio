import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { SkillVersion } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the version listing route.
 *
 * The panel reads **every** version once and derives both the badge in its list and the
 * Versions tab from those rows, so the route's job is to answer the whole collection in a
 * stable order — grouped by skill, newest first within each.
 */

let createSkillVersionsRouter: typeof import('./skillVersions.js').createSkillVersionsRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-skillversions-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createSkillVersionsRouter } = await import('./skillVersions.js'));
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/skillVersions', createSkillVersionsRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

function version(id: string, skillId: string, versionNumber: number): SkillVersion {
  return {
    id,
    skillId,
    versionNumber,
    name: `skill-${skillId}`,
    category: 'Web',
    description: '',
    enabled: true,
    createdAt: '2026-10-20T10:00:00.000Z',
  };
}

beforeEach(() => {
  repos.skillVersionRepository.replace([version('a1', 's1', 1), version('a2', 's1', 2), version('b1', 's2', 1)]);
});

describe('GET /api/skillVersions', () => {
  it('groups by skill, newest first within each', async () => {
    const res = await apiRequest(app).get('/api/skillVersions').expect(200);

    expect((res.body.data as SkillVersion[]).map((entry) => entry.id)).toEqual(['a2', 'a1', 'b1']);
  });

  it('filters by skill', async () => {
    const res = await apiRequest(app).get('/api/skillVersions?skillId=s2').expect(200);

    expect((res.body.data as SkillVersion[]).map((entry) => entry.id)).toEqual(['b1']);
  });

  it('answers an empty list rather than failing when nothing has been published', async () => {
    repos.skillVersionRepository.replace([]);

    const res = await apiRequest(app).get('/api/skillVersions').expect(200);

    expect(res.body.data).toEqual([]);
  });
});
