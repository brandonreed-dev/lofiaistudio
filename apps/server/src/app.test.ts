import { mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';

const configDir = mkdtempSync(join(tmpdir(), 'lofi-studio-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

import { vi } from 'vitest';
import { cleanupIsolatedStore } from './test-utils/cleanupStore.js';
import { apiRequest } from './test-utils/transportAuth.js';
import { API_CORS_MAX_AGE_SECONDS } from './services/apiCors.js';

// Mock the shared package for tests to avoid requiring the built package during test discovery
vi.mock('@lofiaistudio/shared', async (importOriginal) => ({
  // Keep the real package (constants, provider policy, types) and stub only the
  // response converters this suite drives through the routes. Spreading the
  // original means a new export in `@lofiaistudio/shared` can never break this
  // file with "No <name> export is defined on the mock".
  ...(await importOriginal<typeof import('@lofiaistudio/shared')>()),
  audioSpeechToRequest: () => ({}),
  audioTranscriptionToRequest: () => ({}),
  chatToResponseRequest: () => ({}),
  completionToResponseRequest: () => ({}),
  imageToResponseRequest: () => ({}),
  responseImages: () => [],
  responseOutputText: () => '',
  responseVideo: () => '',
  videoToResponseRequest: () => ({}),
}));

const { createApp } = await import('./app');

describe('createApp', () => {
  afterAll(async () => {
    await cleanupIsolatedStore(configDir);
  });

  it('serves health and settings without touching the user config dir', async () => {
    const { app } = createApp();

    await apiRequest(app)
      .get('/health')
      .expect(200)
      .expect((res) => {
        expect(res.body.status).toBe('ok');
      });

    await apiRequest(app)
      .get('/api/settings')
      .expect(200)
      .expect((res) => {
        expect(res.body.success).toBe(true);
      });
  });

  it('accepts a device credential on /api, from the app-level mount as well as the router', async () => {
    // The bug an end-to-end smoke found and no unit test could: `/api` is gated twice — once in
    // `app.ts` (before any body is parsed, S-6) and once by the API router. The app-level mount
    // kept the launcher-token-only default, so a paired phone's session was refused before the
    // router's device-credential hook could accept it. Both mounts now share one factory.
    const auth = await import('./services/auth/index.js');
    const repos = await import('./services/repositories/index.js');
    repos.userRepository.add({
      id: 'device-owner',
      name: 'Device Owner',
      email: 'device@example.test',
      role: 'owner',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    } as never);
    const { token } = auth.createSession('device-owner');
    const { app } = createApp();

    // No `X-LoFi-Studio-Token` anywhere: the session is the credential.
    await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect((res) => expect(res.body.data.email).toBe('device@example.test'));

    // …and a caller with neither credential is still refused.
    await request(app).get('/api/auth/me').expect(401);
  });

  it('refuses a read-only API token on a collection route, which needs no authentication', async () => {
    // A scope is a promise. `requireAuth` enforced it only where it is mounted, and the collection
    // routes never mount it — so a `read` token could create tasks. `enforceApiTokenScope` runs on
    // the whole API mount, which is what makes the promise true everywhere.
    const auth = await import('./services/auth/index.js');
    const repos = await import('./services/repositories/index.js');
    repos.userRepository.add({
      id: 'reader-owner',
      name: 'Reader',
      email: 'reader@example.test',
      role: 'owner',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    } as never);
    const read = auth.createApiToken({ userId: 'reader-owner', name: 'reader', scopes: ['read'] });
    const { app } = createApp();
    const withToken = (method: 'get' | 'post') =>
      request(app)[method]('/api/tasks').set('Authorization', `Bearer ${read.token}`);

    // Reading is what the token is for.
    await withToken('get').expect(200);

    // Writing is refused by the scope, before any body validation could turn it into a 400.
    const refused = await withToken('post').send({ title: 'should not exist' });
    expect(refused.status).toBe(403);
    expect(refused.body.error).toContain('read-only');
  });

  describe('the native app shell can reach the API cross-origin', () => {
    const SHELL_ORIGIN = 'capacitor://localhost';

    it('answers a preflight from the shell origin and reflects it exactly', async () => {
      const { app } = createApp();

      const res = await request(app)
        .options('/api/models/text')
        .set('Origin', SHELL_ORIGIN)
        .set('Access-Control-Request-Method', 'GET')
        .set('Access-Control-Request-Headers', 'authorization');

      expect(res.status).toBe(204);
      // A custom-scheme origin must be echoed literally: `new URL(origin).origin` is `'null'`.
      expect(res.headers['access-control-allow-origin']).toBe(SHELL_ORIGIN);
      expect(String(res.headers['access-control-allow-headers']).toLowerCase()).toContain('authorization');
      expect(res.headers['access-control-max-age']).toBe(String(API_CORS_MAX_AGE_SECONDS));
    });

    it('carries the CORS header on a refusal, so the client can read the reason', async () => {
      const { app } = createApp();

      // CORS is mounted before the transport gate. Without that ordering a preflight would
      // be the only thing that works, and a refused request would look like a network error.
      const res = await request(app).get('/api/models/text').set('Origin', SHELL_ORIGIN);

      expect(res.status).toBe(401);
      expect(res.headers['access-control-allow-origin']).toBe(SHELL_ORIGIN);
    });

    it('does not grant the header to an origin that is not allowed', async () => {
      const { app } = createApp();

      const preflight = await request(app)
        .options('/api/models/text')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'GET');
      expect(preflight.headers['access-control-allow-origin']).toBeUndefined();

      const real = await request(app).get('/api/models/text').set('Origin', 'https://evil.example');
      expect(real.status).toBe(403);
      expect(real.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  it('serves host resource readings through the API router', async () => {
    // The route test mounts the router on its own; this one proves the real
    // composition root mounts `/api/system` and that the OS reads work here.
    const { app } = createApp();

    const res = await apiRequest(app).get('/api/system/resources').expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data.memory.totalBytes).toBeGreaterThan(0);
    expect(res.body.data.memory.usedBytes).toBeLessThanOrEqual(res.body.data.memory.totalBytes);
    expect(res.body.data.cpu.cores).toBeGreaterThan(0);
    expect(typeof res.body.data.sampledAt).toBe('string');
  });

  describe('the composition root: token gate before parsing, and one exempt path', () => {
    it('rejects an unauthenticated request before reading its body', async () => {
      // S-6: `express.json({ limit: '50mb' })` used to run before the `/api` token gate, so an
      // anonymous caller could make the server buffer 50 MB per request. A **malformed** body
      // is the cheap proof of the ordering: if the parser ran first this would be a 400 from
      // `express.json`, and the gate is what turns it into a 401.
      const { app } = createApp();

      const res = await request(app).post('/api/tasks').set('Content-Type', 'application/json').send('{ not json');

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Missing or invalid launch token or device credential');
    });

    it('lets the webhook trigger through without the launch token, and bounds its body', async () => {
      // S-11, end to end in the real app: the trigger is the one externally-callable path, so
      // an unknown token reaches the route (404) instead of being stopped by the transport
      // guard (401). The launch token is *not* sent here.
      const { app } = createApp();

      const reached = await request(app).post('/api/webhooks/trigger/unknown-token').send({});
      expect(reached.status).toBe(404);
      expect(reached.body.error).toBe('Webhook not found or disabled');

      // …and its body cap is 1 MB, not the API's 50 MB (the body is stored as a run input).
      const oversized = await request(app)
        .post('/api/webhooks/trigger/unknown-token')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ padding: 'x'.repeat(1_200_000) }));

      expect(oversized.status).toBe(413);
    });

    it('serves the outputs directory at exactly one path', async () => {
      // B-6: there used to be a second mount under a typo'd source id. One directory, one
      // URL — the typo path is a 404 now, so nothing can come to depend on it.
      const outputs = join(configDir, 'outputs');
      mkdirSync(outputs, { recursive: true });
      writeFileSync(join(outputs, 'probe.txt'), 'served');

      const { app } = createApp();

      await apiRequest(app).get('/api/files/lofiaistudio/probe.txt').expect(200);
      await apiRequest(app).get('/api/files/lofoaistudio/probe.txt').expect(404);
    });
  });
});
