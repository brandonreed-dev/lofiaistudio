import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { SystemResources } from '@lofiaistudio/shared';
import { apiRequest } from '../../test-utils/transportAuth.js';
import { createSystemRouter } from './system.js';

/**
 * `GET /api/system/resources` — the contract the Resources card reads.
 *
 * The OS readings live in `services/systemResources.ts` and are tested there;
 * here the route is wired to a fixed sample so the envelope and the failure path
 * are what is under test.
 */

const SAMPLE: SystemResources = {
  memory: { totalBytes: 16_000, freeBytes: 4_000, usedBytes: 12_000 },
  cpu: { cores: 8, model: 'Test CPU', usagePercent: 42.5 },
  disk: { path: '/outputs', totalBytes: 1_000_000, freeBytes: 250_000, usedBytes: 750_000 },
  sampledAt: '2026-06-01T00:00:00.000Z',
};

function appWith(readResources: () => Promise<SystemResources>): Express {
  const app = express();
  app.use(express.json());
  app.use('/api/system', createSystemRouter({ readResources }));
  return app;
}

describe('GET /api/system/resources', () => {
  it('returns the host sample in the standard envelope', async () => {
    const res = await apiRequest(appWith(async () => SAMPLE))
      .get('/api/system/resources')
      .expect(200);

    expect(res.body).toEqual({ success: true, data: SAMPLE });
  });

  it('reports a read failure instead of an empty sample', async () => {
    const readResources = vi.fn().mockRejectedValue(new Error('os exploded'));

    const res = await apiRequest(appWith(readResources)).get('/api/system/resources').expect(500);

    expect(res.body).toMatchObject({ success: false });
    expect(res.body.error).toContain('os exploded');
  });
});
