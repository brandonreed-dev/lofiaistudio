import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the whole-collection membership read.
 *
 * It was at 57%. The Users panel renders each account's organization chips from this one
 * read instead of a request per organization, and the route is read-only by design —
 * memberships are written through the organization's own routes, where the org id is part
 * of the address.
 */
let createOrganizationMembersRouter: typeof import('./organizationMembers.js').createOrganizationMembersRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-org-members-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createOrganizationMembersRouter } = await import('./organizationMembers.js'));
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/organizationMembers', createOrganizationMembersRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

describe('GET /api/organizationMembers', () => {
  it('lists every membership across every organization', async () => {
    repos.organizationMemberRepository.replace([
      { id: 'm1', orgId: 'org-1', userId: 'u1', role: 'owner' },
      { id: 'm2', orgId: 'org-2', userId: 'u1', role: 'member' },
    ] as never);

    const res = await apiRequest(app).get('/api/organizationMembers').expect(200);

    // The same user in two organizations is two rows: the panel keys on the pair, which is
    // why a per-organization read would need one request per org.
    expect(res.body.data).toHaveLength(2);
    expect((res.body.data as Array<{ orgId: string }>).map((row) => row.orgId)).toEqual(['org-1', 'org-2']);
  });

  it('answers with an empty list when nothing is stored', async () => {
    repos.organizationMemberRepository.replace([]);

    const res = await apiRequest(app).get('/api/organizationMembers').expect(200);

    expect(res.body.data).toEqual([]);
  });

  it('has no write surface', async () => {
    // Read-only by design: a membership is added and removed through the organization's
    // own routes, so a POST here would be a second write path with no org id in it.
    await apiRequest(app).post('/api/organizationMembers').send({ orgId: 'org-1', userId: 'u1' }).expect(404);
  });

  it('reports a repository failure in the standard envelope', async () => {
    const spy = vi.spyOn(repos.organizationMemberRepository, 'list').mockImplementationOnce(() => {
      throw new Error('store unavailable');
    });

    const res = await apiRequest(app).get('/api/organizationMembers').expect(500);

    expect(res.body.error).toBe('store unavailable');
    spy.mockRestore();
  });
});
