// Must be first: pins the store to a tmp dir before the route tree (and thus
// `db/index.ts`) resolves any path. See test-utils/isolatedStore.ts.
import '../test-utils/isolatedStore.js';
import express from 'express';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createCodeRouter } from '../routes/api/code.js';
import { apiRequest } from '../test-utils/transportAuth.js';

describe('Code editor API integration (createCodeRouter)', () => {
  let app: express.Express;
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'localai-code-test-'));
    mkdirSync(join(root, 'nested'), { recursive: true });
    writeFileSync(join(root, 'hello.txt'), 'Hello');

    app = express();
    app.use(express.json());
    app.use('/api/code', createCodeRouter(root));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('reports the workspace root', async () => {
    const res = await apiRequest(app).get('/api/code/root').expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.root).toBe(root);
  });

  it('lists workspace entries at the root', async () => {
    const res = await apiRequest(app).get('/api/code/files').expect(200);
    expect(res.body.data).toContainEqual(expect.objectContaining({ name: 'hello.txt', type: 'file' }));
    expect(res.body.data).toContainEqual(expect.objectContaining({ name: 'nested', type: 'dir' }));
  });

  it('reads a file and blocks path traversal', async () => {
    const ok = await apiRequest(app).get('/api/code/file?path=hello.txt').expect(200);
    expect(ok.body.data.content).toBe('Hello');

    await apiRequest(app).get('/api/code/file?path=..%2Foutside.txt').expect(400);
    await apiRequest(app).get('/api/code/file?path=hello.txt%2F..%2F..%2Fetc%2Fpasswd').expect(400);
  });

  it('creates, updates, and deletes a file', async () => {
    await apiRequest(app).post('/api/code/file').send({ path: 'a/b/code.txt', content: 'abc' }).expect(200);

    const list = await apiRequest(app).get('/api/code/files?path=a/b').expect(200);
    expect(list.body.data.some((e: { name: string }) => e.name === 'code.txt')).toBe(true);

    await apiRequest(app).post('/api/code/file').send({ path: 'a/b/code.txt', content: 'xyz' }).expect(200);
    const read = await apiRequest(app).get('/api/code/file?path=a/b/code.txt').expect(200);
    expect(read.body.data.content).toBe('xyz');

    await apiRequest(app).delete('/api/code/file?path=a/b/code.txt').expect(200);
    await apiRequest(app).get('/api/code/file?path=a/b/code.txt').expect(404);
  });

  it('rejects binary content and missing files', async () => {
    writeFileSync(join(root, 'binary.bin'), Buffer.from([0, 1, 2, 3]));
    await apiRequest(app).get('/api/code/file?path=binary.bin').expect(415);

    await apiRequest(app).get('/api/code/file?path=missing.txt').expect(404);
  });

  it('renames a file and reflects the change on disk', async () => {
    await apiRequest(app).post('/api/code/file').send({ path: 'rename_src.txt', content: 'A' }).expect(200);
    await apiRequest(app)
      .post('/api/code/rename')
      .send({ oldPath: 'rename_src.txt', newPath: 'rename_dst.txt' })
      .expect(200);

    const read = await apiRequest(app).get('/api/code/file?path=rename_dst.txt').expect(200);
    expect(read.body.data.content).toBe('A');
    await apiRequest(app).get('/api/code/file?path=rename_src.txt').expect(404);
  });

  it('rejects rename onto an existing destination (409)', async () => {
    await apiRequest(app).post('/api/code/file').send({ path: 'dst_target.txt', content: '1' }).expect(200);
    await apiRequest(app).post('/api/code/file').send({ path: 'src_409.txt', content: '2' }).expect(200);
    await apiRequest(app)
      .post('/api/code/rename')
      .send({ oldPath: 'src_409.txt', newPath: 'dst_target.txt' })
      .expect(409);
  });

  it('blocks rename path traversal', async () => {
    await apiRequest(app)
      .post('/api/code/rename')
      .send({ oldPath: '../secret.txt', newPath: 'ok.txt' })
      .expect(400);
  });
});