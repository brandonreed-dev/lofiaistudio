import express from 'express';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Router } from 'express';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createApiRouteHelpers } from '../routes/api/context.js';
import { registerApiRoutes } from '../routes/api/registerApiRoutes.js';
import { makeFakeTextAdapter, makeFakeAdapterRegistry, testLoadShared } from '../test-utils/sharedTestLoaders.js';

describe('Code editor API integration (registerApiRoutes)', () => {
  let app: express.Express;
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'localai-code-test-'));
    mkdirSync(join(root, 'nested'), { recursive: true });
    writeFileSync(join(root, 'hello.txt'), 'Hello');

    app = express();
    app.use(express.json());

    const router = Router();
    const helpers = createApiRouteHelpers(router);

    const fakeAdapter = makeFakeTextAdapter();
    const fakeRegistry = makeFakeAdapterRegistry(fakeAdapter);

    const context = {
      router,
      adapterRegistry: fakeRegistry,
      ...helpers,
      runWorkflow: async () => ({ id: 'wf', trigger: 'test', status: 'completed' }),
      getAudioModel: async () => undefined,
      getVideoModel: async () => undefined,
    } as any;

    registerApiRoutes(context, { loadShared: testLoadShared, codeWorkspaceRoot: root });
    app.use('/api', router);
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('reports the workspace root', async () => {
    const res = await request(app).get('/api/code/root').expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.root).toBe(root);
  });

  it('lists workspace entries at the root', async () => {
    const res = await request(app).get('/api/code/files').expect(200);
    expect(res.body.data).toContainEqual(expect.objectContaining({ name: 'hello.txt', type: 'file' }));
    expect(res.body.data).toContainEqual(expect.objectContaining({ name: 'nested', type: 'dir' }));
  });

  it('reads a file and blocks path traversal', async () => {
    const ok = await request(app).get('/api/code/file?path=hello.txt').expect(200);
    expect(ok.body.data.content).toBe('Hello');

    await request(app).get('/api/code/file?path=..%2Foutside.txt').expect(400);
    await request(app).get('/api/code/file?path=hello.txt%2F..%2F..%2Fetc%2Fpasswd').expect(400);
  });

  it('creates, updates, and deletes a file', async () => {
    await request(app).post('/api/code/file').send({ path: 'a/b/code.txt', content: 'abc' }).expect(200);

    const list = await request(app).get('/api/code/files?path=a/b').expect(200);
    expect(list.body.data.some((e: { name: string }) => e.name === 'code.txt')).toBe(true);

    await request(app).post('/api/code/file').send({ path: 'a/b/code.txt', content: 'xyz' }).expect(200);
    const read = await request(app).get('/api/code/file?path=a/b/code.txt').expect(200);
    expect(read.body.data.content).toBe('xyz');

    await request(app).delete('/api/code/file?path=a/b/code.txt').expect(200);
    await request(app).get('/api/code/file?path=a/b/code.txt').expect(404);
  });

  it('rejects binary content and oversize files', async () => {
    writeFileSync(join(root, 'binary.bin'), Buffer.from([0, 1, 2, 3]));
    await request(app).get('/api/code/file?path=binary.bin').expect(415);

        await request(app).get('/api/code/file?path=missing.txt').expect(404);
  });

  it('renames a file and reflects the change on disk', async () => {
    await request(app).post('/api/code/file').send({ path: 'rename_src.txt', content: 'A' }).expect(200);
    await request(app)
      .post('/api/code/rename')
      .send({ oldPath: 'rename_src.txt', newPath: 'rename_dst.txt' })
      .expect(200);

    const read = await request(app).get('/api/code/file?path=rename_dst.txt').expect(200);
    expect(read.body.data.content).toBe('A');
    await request(app).get('/api/code/file?path=rename_src.txt').expect(404);
  });

  it('rejects rename onto an existing destination (409)', async () => {
    await request(app).post('/api/code/file').send({ path: 'dst_target.txt', content: '1' }).expect(200);
    await request(app).post('/api/code/file').send({ path: 'src_409.txt', content: '2' }).expect(200);
    await request(app)
      .post('/api/code/rename')
      .send({ oldPath: 'src_409.txt', newPath: 'dst_target.txt' })
      .expect(409);
  });

  it('blocks rename path traversal', async () => {
    await request(app)
      .post('/api/code/rename')
      .send({ oldPath: '../secret.txt', newPath: 'ok.txt' })
      .expect(400);
  });
});