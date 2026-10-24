import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { ActivityEvent, SecurityPolicy } from '@lofiaistudio/shared';
import { DEFAULT_SECURITY_POLICY } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the security-policy route.
 *
 * The policy is the one settings surface that can *weaken* sign-in, so the two
 * things worth pinning are the validator (a floor below what the build already
 * enforces is refused) and the audit row (a change says what moved, so a reader
 * of the log does not have to diff two policies).
 */
let createSecurityRouter: typeof import('./security.js').createSecurityRouter;
let app: Express;
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-security-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createSecurityRouter } = await import('./security.js'));

  app = express();
  app.use(express.json());
  app.use('/api/security', createSecurityRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

async function getPolicy(): Promise<SecurityPolicy> {
  const res = await apiRequest(app).get('/api/security').expect(200);
  return res.body.data as SecurityPolicy;
}

/**
 * PUT a policy built from the defaults.
 *
 * Deliberately **not** `async`: it returns supertest's own chainable request, so a
 * test can assert the status with `.expect(400)`. Each mutating test restores the
 * defaults, so the base is always the fresh-install policy.
 */
function putPolicy(patch: Partial<SecurityPolicy>) {
  return apiRequest(app)
    .put('/api/security')
    .send({ ...DEFAULT_SECURITY_POLICY, ...patch });
}

/** Restore the defaults, so the next test starts from a known policy. */
async function resetPolicy(): Promise<void> {
  await putPolicy({}).expect(200);
}

describe('security policy', () => {
  it('reports the defaults on a fresh install', async () => {
    expect(await getPolicy()).toEqual(DEFAULT_SECURITY_POLICY);
  });

  it('refuses a policy that would weaken the build', async () => {
    // 6 is the design mock's slider minimum; this build already enforces 8, and a
    // policy must not be able to make the app weaker than it shipped.
    const res = await putPolicy({ passwordMinLength: 6 }).expect(400);
    expect(res.body.error).toMatch(/passwordMinLength/);
    expect(await getPolicy()).toEqual(DEFAULT_SECURITY_POLICY);
  });

  it('refuses an unlisted session length and a non-boolean mix', async () => {
    await putPolicy({ sessionTtlDays: 3 }).expect(400);
    await apiRequest(app)
      .put('/api/security')
      .send({ ...DEFAULT_SECURITY_POLICY, passwordRequireMix: 'false' })
      .expect(400);
  });

  it('stores a valid policy and reads it back', async () => {
    const res = await putPolicy({ passwordMinLength: 12, sessionTtlDays: 7 }).expect(200);
    expect(res.body.data).toMatchObject({ passwordMinLength: 12, sessionTtlDays: 7 });

    expect(await getPolicy()).toMatchObject({ passwordMinLength: 12, sessionTtlDays: 7 });

    await resetPolicy();
  });

  it('normalises the domain list', async () => {
    const res = await putPolicy({ allowedEmailDomains: [' Example.com ', '@studio.dev'] }).expect(200);
    expect(res.body.data.allowedEmailDomains).toEqual(['example.com', 'studio.dev']);
    await resetPolicy();
  });

  it('records what changed, so the audit log says more than "something changed"', async () => {
    const { activityRepository } = await import('../../services/repositories/index.js');
    const before = activityRepository.list().length;

    await putPolicy({ passwordMinLength: 12, sessionTtlDays: 7 }).expect(200);

    const rows = activityRepository.list().slice(before) as ActivityEvent[];
    const row = rows.find((event) => event.type === 'security.updated');
    expect(row).toBeTruthy();
    expect(row!.message).toContain('Password minimum 8 → 12');
    expect(row!.message).toContain('Session length 30 → 7 days');
    expect(row!.entityType).toBe('security');

    await resetPolicy();
  });

  it('coerces a hand-edited store rather than trusting it', async () => {
    const { settingsRepository } = await import('../../services/repositories/index.js');
    settingsRepository.set('security', { passwordMinLength: 'twelve', sessionTtlDays: 0 });

    const policy = await getPolicy();
    expect(policy.passwordMinLength).toBe(DEFAULT_SECURITY_POLICY.passwordMinLength);
    expect(policy.sessionTtlDays).toBe(DEFAULT_SECURITY_POLICY.sessionTtlDays);

    settingsRepository.set('security', DEFAULT_SECURITY_POLICY);
  });
});
