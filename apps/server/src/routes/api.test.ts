import express from 'express';
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';
import { apiRequest } from '../test-utils/transportAuth.js';
import { captureLogs } from '../test-utils/logCapture.js';

/**
 * The API router's own assembly: what it mounts, and under what conditions.
 *
 * It sat at 76.6/80/**50** — the conditional half was never reached. Two of those branches are
 * about the *environment* rather than a request: the ComfyUI and Unsloth media mounts only
 * register when their root exists, and the log line for "not found" is the only signal a user
 * gets that the Storage panel's previews will 404. The other is the auth gate: when accounts
 * are enforced, six admin surfaces are wrapped in `requireAuth` + `requireRole`, and when they
 * are not, the same paths are open — a difference nothing else asserts end to end.
 *
 * The two path resolvers are mocked *through a mutable holder*, so one suite can cover both
 * sides of each `existsSync`: an existing root mounts the media, a missing one logs and does
 * not mount. That is the seam the router itself reads.
 */

const paths = vi.hoisted(() => ({ comfyui: '', unsloth: '' }));

vi.mock('../services/comfyuiPaths.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/comfyuiPaths.js')>()),
  resolveComfyUIOutputDir: () => paths.comfyui,
}));

vi.mock('../services/unslothPaths.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/unslothPaths.js')>()),
  resolveUnslothStudioRoot: () => paths.unsloth,
}));

let createApiRouter: typeof import('./api.js').createApiRouter;
let setAuthEnabled: typeof import('../services/auth/state.js').setAuthEnabled;
let root: string;

/** A registry double: the router only passes it on to the sub-routers. */
function registry() {
  return {
    getAll: () => [],
    get: () => undefined,
    findModel: async () => undefined,
    ensureConnected: async () => false,
  } as never;
}

function app(): Express {
  const instance = express();
  instance.use(express.json());
  instance.use('/api', createApiRouter(registry()));
  return instance;
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-api-router-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createApiRouter } = await import('./api.js'));
  ({ setAuthEnabled } = await import('../services/auth/state.js'));
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

afterEach(() => {
  setAuthEnabled(false);
  vi.unstubAllEnvs();
});

/** The six admin surfaces the router gates when accounts are enforced. */
const ADMIN_PATHS = [
  '/api/users',
  '/api/organizations',
  '/api/organizationMembers',
  '/api/userSessions',
  '/api/roles',
  '/api/security',
];

describe('the auth gate on the admin surfaces', () => {
  it('leaves them open while accounts are not enforced', async () => {
    setAuthEnabled(false);
    const instance = app();

    // No session, and it still answers — that is what "local-first until the first account
    // exists" means for these six.
    for (const path of ADMIN_PATHS) {
      const res = await apiRequest(instance).get(path);
      expect(res.status, `${path} should be open while auth is off`).not.toBe(401);
      expect(res.status).not.toBe(403);
    }
  });

  it('requires a session, and the right role, once accounts are enforced', async () => {
    setAuthEnabled(true);
    const instance = app();

    for (const path of ADMIN_PATHS) {
      const res = await apiRequest(instance).get(path);
      // The middleware chain refuses before the route's own handler runs.
      expect(res.status, `${path} should be gated while auth is on`).toBe(401);
      expect(res.body.success).toBe(false);
    }
  });
});

describe('the media mounts', () => {
  /** A directory with one file in it, plus a sibling path that does not exist. */
  function mediaRoot(name: string) {
    const dir = join(root, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'clip.mp4'), 'bytes');
    return dir;
  }

  it('mounts the ComfyUI and Unsloth media when their roots exist', async () => {
    paths.comfyui = mediaRoot('comfyui-output');
    paths.unsloth = mediaRoot('unsloth-root');

    const instance = app();

    await apiRequest(instance).get('/api/files/comfyui/clip.mp4').expect(200);
    await apiRequest(instance).get('/api/files/unsloth/clip.mp4').expect(200);
  });

  it('logs the missing directories instead of mounting them', async () => {
    // Both roots gone: the router still builds, and the only signal is the log line — which is
    // why it exists, and why the Storage panel's previews 404 rather than the server failing.
    paths.comfyui = join(root, 'no-comfyui-here');
    paths.unsloth = join(root, 'no-unsloth-here');
    const logs = captureLogs('info');

    try {
      const instance = app();

      expect(logs.messages()).toContain('ComfyUI output directory not found at any known location');
      expect(logs.messages()).toContain('Unsloth studio directory not found at any known location');
      // Not mounted, so the paths are simply unknown to the router.
      await apiRequest(instance).get('/api/files/comfyui/clip.mp4').expect(404);
      await apiRequest(instance).get('/api/files/unsloth/clip.mp4').expect(404);
    } finally {
      logs.restore();
    }
  });

  it('serves the Studio outputs at exactly one mount', async () => {
    // B-6: a second mount spelling the source id `lofoaistudio` (a typo) used to sit beside
    // this one. One directory, one URL — the alias is gone, and this pins its absence so
    // nothing can quietly reintroduce a second path to the same files.
    paths.comfyui = join(root, 'no-comfyui-here');
    paths.unsloth = join(root, 'no-unsloth-here');
    const outputs = join(root, 'outputs');
    mkdirSync(outputs, { recursive: true });
    writeFileSync(join(outputs, 'render.glb'), 'model');
    const instance = app();

    await apiRequest(instance).get('/api/files/lofiaistudio/render.glb').expect(200);
    await apiRequest(instance).get('/api/files/lofoaistudio/render.glb').expect(404);
  });
});
