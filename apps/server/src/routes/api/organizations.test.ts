import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { Organization, OrganizationMember } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the organization routes.
 *
 * It was at 16.2% — 101 uncovered lines. Two groups: organization CRUD, and member
 * management under an organization. The member routes are the more interesting half,
 * because they key off a *composite* (orgId + userId) rather than a row id, and the
 * delete/update both have to tell "not a member" apart from "nothing changed".
 */
let createOrganizationsRouter: typeof import('./organizations.js').createOrganizationsRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-organizations-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createOrganizationsRouter } = await import('./organizations.js'));
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/organizations', createOrganizationsRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** Creates an organization through the API. */
async function createOrg(body: Record<string, unknown>): Promise<Organization> {
  const res = await apiRequest(app).post('/api/organizations').send(body).expect(201);
  return res.body.data as Organization;
}

/** Adds a member to an organization through the API. */
async function addMember(orgId: string, body: Record<string, unknown>): Promise<OrganizationMember> {
  const res = await apiRequest(app).post(`/api/organizations/${orgId}/members`).send(body).expect(201);
  return res.body.data as OrganizationMember;
}

describe('organization CRUD', () => {
  it('creates with a generated id and both timestamps', async () => {
    const org = await createOrg({ name: 'Acme', slug: 'acme', createdBy: 'u1' });

    expect(org.id).toBeTruthy();
    expect(org).toMatchObject({ name: 'Acme', slug: 'acme', createdBy: 'u1' });
    // The route stamps these rather than trusting the body.
    expect(org.createdAt).toBeTruthy();
    expect(org.updatedAt).toBeTruthy();
  });

  it('lists what is stored', async () => {
    const org = await createOrg({ name: 'Listed' });

    const res = await apiRequest(app).get('/api/organizations').expect(200);
    const ids = (res.body.data as Organization[]).map((entry) => entry.id);

    expect(ids).toContain(org.id);
  });

  it('reads one back', async () => {
    const org = await createOrg({ name: 'Readable' });

    const res = await apiRequest(app).get(`/api/organizations/${org.id}`).expect(200);

    expect(res.body.data).toMatchObject({ id: org.id, name: 'Readable' });
  });

  it('404s a read for an id that is not there', async () => {
    const res = await apiRequest(app).get('/api/organizations/absent').expect(404);

    expect(res.body.error).toBe('Organization not found');
  });

  it('updates a record and bumps updatedAt', async () => {
    const org = await createOrg({ name: 'Before' });

    const res = await apiRequest(app).put(`/api/organizations/${org.id}`).send({ name: 'After' }).expect(200);

    expect(res.body.data).toMatchObject({ id: org.id, name: 'After' });
    expect(Date.parse(res.body.data.updatedAt)).toBeGreaterThanOrEqual(Date.parse(org.updatedAt));
  });

  it('404s an update for an id that is not there', async () => {
    const res = await apiRequest(app).put('/api/organizations/absent').send({ name: 'X' }).expect(404);

    expect(res.body.error).toBe('Organization not found');
  });

  it('deletes a record', async () => {
    const org = await createOrg({ name: 'Doomed' });

    const res = await apiRequest(app).delete(`/api/organizations/${org.id}`).expect(200);

    expect(res.body.data).toEqual({ success: true });
    const list = await apiRequest(app).get('/api/organizations').expect(200);
    expect((list.body.data as Organization[]).map((entry) => entry.id)).not.toContain(org.id);
  });

  it('404s a delete for an id that is not there', async () => {
    const res = await apiRequest(app).delete('/api/organizations/absent').expect(404);

    expect(res.body.error).toBe('Organization not found');
  });
});

describe('organization members', () => {
  /** Two orgs, so every member assertion can prove it did not leak across. */
  async function twoOrgs() {
    return {
      a: await createOrg({ name: 'Org A' }),
      b: await createOrg({ name: 'Org B' }),
    };
  }

  it('adds a member with the org from the path and a join timestamp', async () => {
    const { a } = await twoOrgs();

    const member = await addMember(a.id, { userId: 'u1', role: 'admin' });

    expect(member).toMatchObject({ orgId: a.id, userId: 'u1', role: 'admin' });
    expect(member.id).toBeTruthy();
    expect(member.joinedAt).toBeTruthy();
  });

  it('lists only the members of the requested organization', async () => {
    const { a, b } = await twoOrgs();
    await addMember(a.id, { userId: 'a-user' });
    await addMember(b.id, { userId: 'b-user' });

    const res = await apiRequest(app).get(`/api/organizations/${a.id}/members`).expect(200);
    const members = res.body.data as OrganizationMember[];

    expect(members.map((member) => member.userId)).toEqual(['a-user']);
    expect(members.every((member) => member.orgId === a.id)).toBe(true);
  });

  it('returns an empty list for an organization with no members', async () => {
    const { a } = await twoOrgs();

    const res = await apiRequest(app).get(`/api/organizations/${a.id}/members`).expect(200);

    expect(res.body.data).toEqual([]);
  });

  it('removes a member', async () => {
    const { a } = await twoOrgs();
    await addMember(a.id, { userId: 'u1' });

    const res = await apiRequest(app).delete(`/api/organizations/${a.id}/members/u1`).expect(200);

    expect(res.body.data).toEqual({ success: true });
    const list = await apiRequest(app).get(`/api/organizations/${a.id}/members`).expect(200);
    expect(list.body.data).toEqual([]);
  });

  it('404s removing somebody who is not a member', async () => {
    const { a } = await twoOrgs();

    const res = await apiRequest(app).delete(`/api/organizations/${a.id}/members/stranger`).expect(404);

    expect(res.body.error).toBe('Member not found');
  });

  it('removes only the membership in the org named by the path', async () => {
    // The same user can belong to two orgs; the composite key has to keep them apart.
    const { a, b } = await twoOrgs();
    await addMember(a.id, { userId: 'shared' });
    await addMember(b.id, { userId: 'shared' });

    await apiRequest(app).delete(`/api/organizations/${a.id}/members/shared`).expect(200);

    const remaining = await apiRequest(app).get(`/api/organizations/${b.id}/members`).expect(200);
    expect((remaining.body.data as OrganizationMember[]).map((member) => member.userId)).toEqual(['shared']);
  });

  it('updates a member and returns the updated row', async () => {
    const { a } = await twoOrgs();
    await addMember(a.id, { userId: 'u1', role: 'viewer' });

    const res = await apiRequest(app).put(`/api/organizations/${a.id}/members/u1`).send({ role: 'admin' }).expect(200);

    expect(res.body.data).toMatchObject({ orgId: a.id, userId: 'u1', role: 'admin' });
    expect(res.body.data.updatedAt).toBeTruthy();
  });

  it('404s updating somebody who is not a member', async () => {
    const { a } = await twoOrgs();

    const res = await apiRequest(app)
      .put(`/api/organizations/${a.id}/members/stranger`)
      .send({ role: 'admin' })
      .expect(404);

    expect(res.body.error).toBe('Member not found');
  });

  it('does not update the same user id in another organization', async () => {
    const { a, b } = await twoOrgs();
    await addMember(a.id, { userId: 'shared', role: 'viewer' });
    await addMember(b.id, { userId: 'shared', role: 'viewer' });

    await apiRequest(app).put(`/api/organizations/${a.id}/members/shared`).send({ role: 'admin' }).expect(200);

    const other = await apiRequest(app).get(`/api/organizations/${b.id}/members`).expect(200);
    expect((other.body.data as OrganizationMember[])[0].role).toBe('viewer');
  });

  it('takes the member id from the body when one is supplied', async () => {
    const { a } = await twoOrgs();

    expect((await addMember(a.id, { id: 'chosen-id', userId: 'u1' })).id).toBe('chosen-id');
  });

  it('lets a body orgId override the one in the path', async () => {
    // `...req.body` is spread *after* `orgId: req.params.orgId`, so a caller sending an
    // orgId in the body gets that org rather than the one it addressed. Recorded rather
    // than changed: nothing in the app sends one, and the route is already gated behind
    // owner/admin auth -- but the path reading as authoritative while the body silently
    // wins is the kind of thing that should be a decision rather than an accident.
    const { a, b } = await twoOrgs();

    const member = await addMember(a.id, { userId: 'u1', orgId: b.id });

    expect(member.orgId).toBe(b.id);
  });
});

describe('failure paths', () => {
  /**
   * Runs `run` with `target[method]` throwing, then restores it.
   *
   * Every handler in this router wraps its body in the same try/catch, so the only way
   * to reach the catch is to make the repository fail. Each route's catch is its own
   * line, which is why each one gets a case rather than one representative test.
   */
  async function withThrowing<T extends object>(target: T, method: keyof T, run: () => Promise<void>) {
    const spy = vi.spyOn(target, method).mockImplementation(() => {
      throw new Error('store unavailable');
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
  }

  /** Asserts a request answers 500 with the store's message in the envelope. */
  async function expectStoreFailure(request: Promise<{ status: number; body: unknown }>) {
    const res = await request;
    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ success: false, error: 'store unavailable' });
  }

  it('reports a failing list on GET /organizations', async () => {
    await withThrowing(repos.organizationRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).get('/api/organizations')),
    );
  });

  it('reports a failing list on GET /organizations/:id', async () => {
    await withThrowing(repos.organizationRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).get('/api/organizations/anything')),
    );
  });

  it('reports a failing add on POST /organizations', async () => {
    await withThrowing(repos.organizationRepository, 'add', () =>
      expectStoreFailure(apiRequest(app).post('/api/organizations').send({ name: 'X' })),
    );
  });

  it('reports a failing update on PUT /organizations/:id', async () => {
    await withThrowing(repos.organizationRepository, 'update', () =>
      expectStoreFailure(apiRequest(app).put('/api/organizations/anything').send({ name: 'X' })),
    );
  });

  it('reports a failing remove on DELETE /organizations/:id', async () => {
    await withThrowing(repos.organizationRepository, 'remove', () =>
      expectStoreFailure(apiRequest(app).delete('/api/organizations/anything')),
    );
  });

  it('reports a failing list on GET /organizations/:orgId/members', async () => {
    await withThrowing(repos.organizationMemberRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).get('/api/organizations/anything/members')),
    );
  });

  it('reports a failing add on POST /organizations/:orgId/members', async () => {
    await withThrowing(repos.organizationMemberRepository, 'add', () =>
      expectStoreFailure(apiRequest(app).post('/api/organizations/anything/members').send({ userId: 'u1' })),
    );
  });

  it('reports a failing list on DELETE /organizations/:orgId/members/:userId', async () => {
    await withThrowing(repos.organizationMemberRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).delete('/api/organizations/anything/members/u1')),
    );
  });

  it('reports a failing list on PUT /organizations/:orgId/members/:userId', async () => {
    await withThrowing(repos.organizationMemberRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).put('/api/organizations/anything/members/u1').send({ role: 'admin' })),
    );
  });

  it('falls back to String(error) when the store throws something that is not an Error', async () => {
    // Every catch reads `error instanceof Error ? error.message : String(error)`, and
    // a thrown string is the branch that would otherwise never run.
    const spy = vi.spyOn(repos.organizationRepository, 'list').mockImplementation(() => {
      throw 'plain string failure';
    });
    try {
      const res = await apiRequest(app).get('/api/organizations').expect(500);

      expect(res.body.error).toBe('plain string failure');
    } finally {
      spy.mockRestore();
    }
  });
});
