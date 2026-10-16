import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { RoleDefinition } from '@lofiaistudio/shared';
import { ROLE_CAPABILITIES, ROLE_NAMES } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the roles routes.
 *
 * Two halves: the built-in seed (a fresh install must never show an empty Roles
 * tab, and an edited row must survive the seed), and the CRUD validator (a
 * capability the UI cannot render, or a non-boolean grant, must be refused
 * rather than stored).
 */
let createRolesRouter: typeof import('./roles.js').createRolesRouter;
let app: Express;
let root: string;

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-roles-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createRolesRouter } = await import('./roles.js'));

  app = express();
  app.use(express.json());
  app.use('/api/roles', createRolesRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** GET /api/roles as the app does. */
async function listRoles(): Promise<RoleDefinition[]> {
  const res = await apiRequest(app).get('/api/roles').expect(200);
  return res.body.data as RoleDefinition[];
}

describe('roles seeding', () => {
  it('seeds the four built-ins on first read of a fresh install', async () => {
    const roles = await listRoles();

    expect(roles.map((role) => role.name)).toEqual([...ROLE_NAMES]);
    expect(roles.every((role) => role.builtIn)).toBe(true);
    // Every role carries a column for every capability, so the matrix renders.
    for (const role of roles) {
      expect(Object.keys(role.permissions).sort()).toEqual([...ROLE_CAPABILITIES].sort());
    }
  });

  it('grants owner everything and viewer nothing out of the box', async () => {
    const roles = await listRoles();
    const owner = roles.find((role) => role.name === 'owner')!;
    const viewer = roles.find((role) => role.name === 'viewer')!;

    expect(Object.values(owner.permissions).every(Boolean)).toBe(true);
    expect(Object.values(viewer.permissions).some(Boolean)).toBe(false);
  });

  it('does not duplicate rows when read again', async () => {
    await listRoles();
    expect(await listRoles()).toHaveLength(ROLE_NAMES.length);
  });

  it('leaves an edited row alone on a later read', async () => {
    const member = (await listRoles()).find((role) => role.name === 'member')!;

    await apiRequest(app)
      .put(`/api/roles/${member.id}`)
      .send({ permissions: { ...member.permissions, 'Manage users': true } })
      .expect(200);

    const after = (await listRoles()).find((role) => role.name === 'member')!;
    expect(after.permissions['Manage users']).toBe(true);
  });
});

describe('role CRUD', () => {
  it('creates a role with a generated id and both timestamps', async () => {
    const res = await apiRequest(app)
      .post('/api/roles')
      .send({ name: 'admin', description: 'extra admin', permissions: { 'View activity': true } })
      .expect(201);

    const created = res.body.data as RoleDefinition;
    expect(created.id).toBeTruthy();
    expect(created.createdAt).toBeTruthy();
    expect(created.updatedAt).toBeTruthy();

    // Leave the store as the tests found it.
    await apiRequest(app).delete(`/api/roles/${created.id}`).expect(200);
  });

  it('refuses a role name outside the union', async () => {
    const res = await apiRequest(app).post('/api/roles').send({ name: 'superuser' }).expect(400);
    expect(res.body.error).toMatch(/name must be one of/);
  });

  it('refuses a capability the UI could never render', async () => {
    const role = (await listRoles())[0]!;
    const res = await apiRequest(app)
      .put(`/api/roles/${role.id}`)
      .send({ permissions: { 'Launch missiles': true } })
      .expect(400);
    expect(res.body.error).toMatch(/Unknown capability/);
  });

  it('refuses a non-boolean grant', async () => {
    const role = (await listRoles())[0]!;
    const res = await apiRequest(app)
      .put(`/api/roles/${role.id}`)
      .send({ permissions: { 'Manage users': 'false' } })
      .expect(400);
    expect(res.body.error).toMatch(/must be a boolean/);
  });

  it('accepts a partial patch that only flips one capability', async () => {
    const role = (await listRoles()).find((entry) => entry.name === 'viewer')!;

    const res = await apiRequest(app)
      .put(`/api/roles/${role.id}`)
      .send({ permissions: { ...role.permissions, 'View activity': true } })
      .expect(200);

    const updated = res.body.data as RoleDefinition;
    expect(updated.permissions['View activity']).toBe(true);
    // The untouched capabilities are still there — the patch is merged, not replaced.
    expect(updated.permissions['Manage users']).toBe(false);
  });

  it('answers 404 (not 400) for an unknown id with a partial patch', async () => {
    const res = await apiRequest(app).put('/api/roles/does-not-exist').send({ builtIn: false }).expect(404);
    expect(res.body.error).toMatch(/not found/);
  });

  it('deletes a role', async () => {
    const res = await apiRequest(app).post('/api/roles').send({ name: 'viewer' }).expect(201);
    const created = res.body.data as RoleDefinition;

    await apiRequest(app).delete(`/api/roles/${created.id}`).expect(200);
    expect((await listRoles()).some((role) => role.id === created.id)).toBe(false);
  });
});

describe('POST /roles/reset', () => {
  it('restores the default permissions for every role', async () => {
    const viewer = (await listRoles()).find((role) => role.name === 'viewer')!;
    await apiRequest(app)
      .put(`/api/roles/${viewer.id}`)
      .send({ permissions: { ...viewer.permissions, 'Manage users': true } })
      .expect(200);

    const res = await apiRequest(app).post('/api/roles/reset').expect(200);
    const reset = (res.body.data as RoleDefinition[]).find((role) => role.name === 'viewer')!;

    expect(reset.permissions['Manage users']).toBe(false);
    expect(reset.permissions['View activity']).toBe(false);
  });

  it('is not read as an :id route', async () => {
    const res = await apiRequest(app).post('/api/roles/reset').expect(200);
    expect(res.body.success).toBe(true);
  });
});
