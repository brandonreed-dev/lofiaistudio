import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';
import { apiRequest } from '../test-utils/transportAuth.js';

/**
 * The admin gate, exercised through the **real** API router.
 *
 * `auth.integration.test.ts` mounts `requireAuth` + `requireRole` itself, which proves the
 * two guards work but not that `createApiRouter` puts them in front of the routers. That gap
 * is exactly the finding here (S-4 in `docs/refactor/16-security-audit.md`): the wiring read
 * `settings.auth.enabled` **once, at boot**, so an install that registered its owner after
 * the process started kept `/users`, `/roles` and `/security` open for the rest of the run.
 *
 * This suite builds the real router on an isolated store, so the assertion is about the
 * wiring rather than about a re-declaration of it.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-admin-gate-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
// No seed bundle in this suite: the gate has nothing to do with it, and loading one would
// write rows this test never reads.
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

const { createApiRouter } = await import('../routes/api.js');
const { makeFakeAdapterRegistry, makeFakeTextAdapter } = await import('../test-utils/sharedTestLoaders.js');
const { isAuthEnabled } = await import('../services/auth/state.js');

describe('the admin gate follows the auth flag at runtime (S-4)', () => {
  let app: express.Express;

  beforeAll(() => {
    app = express();
    app.use(express.json());
    app.use('/api', createApiRouter(makeFakeAdapterRegistry(makeFakeTextAdapter())));
  });

  afterAll(async () => {
    await cleanupIsolatedStore(configDir);
  });

  it('is open on a fresh install, closes the moment the owner registers, and needs no restart', async () => {
    // 1. A single-user install runs open — that is the documented product decision
    //    (`docs/context/auth.md`), not a hole.
    expect(isAuthEnabled()).toBe(false);
    await apiRequest(app).get('/api/users').expect(200);

    // 2. Registering the first account is what turns auth on.
    const registered = await apiRequest(app)
      .post('/api/auth/register')
      .send({ name: 'Ada Founder', email: 'ada@example.com', password: 'password123' })
      .expect(201);

    expect(isAuthEnabled()).toBe(true);
    const token = registered.body.data.token as string;

    // 3. The regression: these used to answer 200 until the process restarted, because the
    //    guard had been decided at boot. The launch token is still presented by `apiRequest`
    //    — it is deliberately not enough on its own.
    await apiRequest(app).get('/api/users').expect(401);
    await apiRequest(app).get('/api/roles').expect(401);
    await apiRequest(app).get('/api/security').expect(401);
    await apiRequest(app).get('/api/userSessions').expect(401);

    // 4. …and the owner's own session still works, so the gate is a gate and not a wall.
    await apiRequest(app).get('/api/users').set('Authorization', `Bearer ${token}`).expect(200);
  });
});
