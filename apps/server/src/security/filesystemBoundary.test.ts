import express from 'express';
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';
import { apiRequest } from '../test-utils/transportAuth.js';

/**
 * The filesystem boundary, swept across **every** route that takes a path.
 *
 * The per-route suites each prove their own guard works. What they cannot prove is the
 * property that matters as the codebase grows: *no route that reads a path can be talked
 * outside its root*. A new endpoint that forgets the guard passes every existing test — that
 * is precisely how S-1 and S-2 in `docs/refactor/16-security-audit.md` shipped, with a green
 * suite.
 *
 * So this suite is an **inventory**: one case per path-taking endpoint, each asserting a
 * client-error refusal and that nothing was served. The status codes differ by router on
 * purpose (storage answers 403 "Path traversal denied"; code answers 400 "Invalid path"), and
 * that is fine — the shared property is "refused, as a client mistake", not one number.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-fs-boundary-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

const { createStorageRouter } = await import('../routes/api/storage.js');
const { createCodeRouter } = await import('../routes/api/code.js');
const { createVectorsRouter } = await import('../routes/api/vectors.js');
const { makeFakeAdapterRegistry, makeFakeTextAdapter } = await import('../test-utils/sharedTestLoaders.js');

/** The Studio outputs root the `lofiaistudio` source resolves to under this config dir. */
let outputsRoot: string;
/** A second root the Code routes treat as a workspace. */
let codeRoot: string;
let app: Express;

beforeAll(() => {
  outputsRoot = join(configDir, 'outputs');
  codeRoot = join(configDir, 'workspace');
  mkdirSync(outputsRoot, { recursive: true });
  mkdirSync(codeRoot, { recursive: true });
  // A canary *outside* both roots, so a refusal that happened to serve something would show it.
  writeFileSync(join(configDir, 'encryption.key'), 'do-not-serve');

  app = express();
  app.use(express.json());
  app.use('/api/storage', createStorageRouter());
  app.use(
    '/api/code',
    createCodeRouter({
      root: codeRoot,
      workspaces: [
        {
          id: 'repo:test',
          label: 'Test checkout',
          kind: 'repo',
          projectId: 'project-internal',
          root: codeRoot,
          servesMedia: false,
        },
      ],
    }),
  );
  app.use('/api/vectors', createVectorsRouter({ adapterRegistry: makeFakeAdapterRegistry(makeFakeTextAdapter()) }));
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

/** Every escape spelling a caller might try. */
const ESCAPES = [
  '../../encryption.key',
  // A backslash is a path separator on Windows and an ordinary filename character
  // on POSIX, so the Windows spelling is only a traversal where it is one. The
  // POSIX spellings cover the same property on Linux and macOS.
  ...(process.platform === 'win32' ? ['..\\..\\encryption.key'] : []),
  '../encryption.key',
];

/** Assert a refusal, and that the canary never came back. */
async function expectRefused(request: Promise<{ status: number; body: { success?: boolean; data?: unknown } }>) {
  const res = await request;
  expect(res.status).toBeGreaterThanOrEqual(400);
  expect(res.status).toBeLessThan(500);
  expect(res.body.success).toBe(false);
  expect(JSON.stringify(res.body)).not.toContain('do-not-serve');
}

describe('every path-taking route refuses an escape', () => {
  for (const escape of ESCAPES) {
    const q = encodeURIComponent(escape);

    it(`storage list refuses ${escape}`, async () => {
      await expectRefused(apiRequest(app).get(`/api/storage/list/lofiaistudio?path=${q}`));
    });

    it(`storage read refuses ${escape}`, async () => {
      await expectRefused(apiRequest(app).get(`/api/storage/read?sourceId=lofiaistudio&path=${q}`));
    });

    it(`storage delete refuses ${escape}`, async () => {
      await expectRefused(apiRequest(app).delete(`/api/storage/delete?sourceId=lofiaistudio&path=${q}`));
    });

    it(`storage upload refuses ${escape}`, async () => {
      await expectRefused(
        apiRequest(app)
          .post(`/api/storage/upload/lofiaistudio?path=${q}`)
          .attach('file', Buffer.from('payload'), 'dropped.txt'),
      );
    });

    it(`storage mkdir refuses a name that escapes with ${escape}`, async () => {
      await expectRefused(apiRequest(app).post('/api/storage/mkdir/lofiaistudio').send({ name: escape }));
    });

    it(`code files refuses ${escape}`, async () => {
      await expectRefused(apiRequest(app).get(`/api/code/files?path=${q}`));
    });

    it(`code file refuses ${escape}`, async () => {
      await expectRefused(apiRequest(app).get(`/api/code/file?path=${q}`));
    });

    it(`code write refuses ${escape}`, async () => {
      await expectRefused(apiRequest(app).post('/api/code/file').send({ path: escape, content: 'owned' }));
    });

    it(`code delete refuses ${escape}`, async () => {
      await expectRefused(apiRequest(app).delete(`/api/code/file?path=${q}`));
    });

    it(`code rename refuses ${escape} as the source`, async () => {
      await expectRefused(apiRequest(app).post('/api/code/rename').send({ from: escape, to: 'x.txt' }));
    });

    it(`code rename refuses ${escape} as the destination`, async () => {
      writeFileSync(join(codeRoot, 'move-me.txt'), 'x');
      await expectRefused(apiRequest(app).post('/api/code/rename').send({ from: 'move-me.txt', to: escape }));
    });

    it(`vectors refuses ${escape} as a source path`, async () => {
      // The vector routes resolve through the same shared guard; a collection or a preview
      // that names an escaping path is a 400 before anything is walked.
      await expectRefused(
        apiRequest(app)
          .post('/api/vectors/collections')
          .send({ name: 'escape', sourceId: 'lofiaistudio', path: escape, modelId: 'm', runtime: 'ollama' }),
      );
    });
  }
});
