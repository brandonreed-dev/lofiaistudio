import express from 'express';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * The file-browsing routes themselves.
 *
 * They were at 26.7% — 130 uncovered lines. `SOURCE_DIRS` is computed at module load
 * from `LOFIAISTUDIO_CONFIG_DIR`, so pointing that at a temp dir makes the
 * `lofiaistudio` source a real directory this suite owns; the ComfyUI and Unsloth
 * sources are left to resolve wherever they do and are only asserted for shape.
 *
 * The path-traversal guard is the part worth reading: `list`, `upload` and `mkdir` all
 * resolve the target and refuse anything outside the source root. Each has its own test,
 * because a guard that works in one handler and not another is the failure mode.
 */
let createStorageRouter: typeof import('./storage.js').createStorageRouter;
let uploadRefusal: typeof import('./storage.js').uploadRefusal;
let app: Express;
let root: string;

/** Absolute path of the `lofiaistudio` source root this suite browses. */
let outputsRoot: string;

/** Seeds a file, creating parent directories as needed. */
function seed(relativePath: string, content = 'x'): string {
  const full = join(outputsRoot, relativePath);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
  return full;
}

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the module reads it at
  // load time to compute SOURCE_DIRS and must not touch the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-storage-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  outputsRoot = join(root, 'outputs');
  mkdirSync(outputsRoot, { recursive: true });

  ({ createStorageRouter, uploadRefusal } = await import('./storage.js'));

  app = express();
  app.use(express.json());
  app.use('/api/storage', createStorageRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** The `lofiaistudio` entry from `GET /sources`. */
async function lofiaiSource() {
  const res = await apiRequest(app).get('/api/storage/sources').expect(200);
  return (res.body.data as Array<{ id: string; label: string; path: string; exists: boolean }>).find(
    (source) => source.id === 'lofiaistudio',
  );
}

describe('GET /api/storage/stats', () => {
  it('counts files, directories and bytes per source', async () => {
    seed('stats/one.txt', 'aaaa');
    seed('stats/two.txt', 'bb');
    seed('stats/nested/three.txt', 'c');

    const res = await apiRequest(app).get('/api/storage/stats').expect(200);

    const entry = (res.body.data as Array<{ id: string }>).find((source) => source.id === 'lofiaistudio') as {
      files: number;
      directories: number;
      bytes: number;
      truncated: boolean;
      label: string;
      exists: boolean;
    };
    expect(entry.exists).toBe(true);
    expect(entry.label).toBe('LoFi AI Studio Outputs');
    // `stats` itself plus `nested` are the two directories this suite created.
    expect(entry.directories).toBeGreaterThanOrEqual(2);
    expect(entry.files).toBeGreaterThanOrEqual(3);
    expect(entry.bytes).toBeGreaterThanOrEqual(7);
    expect(entry.truncated).toBe(false);
  });

  it('reports a missing source as zero rather than omitting it', async () => {
    const res = await apiRequest(app).get('/api/storage/stats').expect(200);

    const entries = res.body.data as Array<{ id: string; exists: boolean; files: number; directories: number }>;
    expect(entries.map((entry) => entry.id)).toEqual(['lofiaistudio', 'comfyui', 'unsloth']);
    for (const entry of entries.filter((source) => !source.exists)) {
      expect(entry).toMatchObject({ files: 0, directories: 0 });
    }
  });
});

describe('GET /api/storage/sources', () => {
  it('lists the three known sources with labels and existence', async () => {
    const res = await apiRequest(app).get('/api/storage/sources').expect(200);

    const sources = res.body.data as Array<{ id: string; label: string; exists: boolean }>;
    expect(sources.map((source) => source.id)).toEqual(['lofiaistudio', 'comfyui', 'unsloth']);
    // The panel's picker shows the label, so it must not fall through to the id.
    expect(sources.find((source) => source.id === 'lofiaistudio')?.label).toBe('LoFi AI Studio Outputs');
    expect(typeof sources[0].exists).toBe('boolean');
  });

  it('reports the source this suite owns as existing', async () => {
    expect(await lofiaiSource()).toMatchObject({ exists: true, path: outputsRoot });
  });
});

describe('GET /api/storage/list/:sourceId', () => {
  it('400s a source that is not known', async () => {
    const res = await apiRequest(app).get('/api/storage/list/dropbox').expect(400);

    expect(res.body.error).toBe('Unknown source: dropbox');
  });

  it('lists directories first, then files by name', async () => {
    // The panel renders this order directly, so it is part of the contract.
    seed('sort/zzz-dir/keep');
    seed('sort/aaa-dir/keep');
    seed('sort/b.txt');
    seed('sort/a.txt');

    const res = await apiRequest(app).get('/api/storage/list/lofiaistudio?path=sort').expect(200);

    const names = (res.body.data.files as Array<{ name: string }>).map((file) => file.name);
    expect(names).toEqual(['aaa-dir', 'zzz-dir', 'a.txt', 'b.txt']);
  });

  it('gives each file the URL the static mount serves it at, and folders none', async () => {
    seed('urls/picture.png');
    seed('urls/space in name.txt');
    seed('urls/a-dir/keep');

    const res = await apiRequest(app).get('/api/storage/list/lofiaistudio?path=urls').expect(200);

    const files = res.body.data.files as Array<{ name: string; mediaUrl?: string }>;
    expect(files.find((file) => file.name === 'picture.png')?.mediaUrl).toBe(
      '/api/files/lofiaistudio/urls/picture.png',
    );
    // A space is encoded per segment, so the URL resolves to the same file.
    expect(files.find((file) => file.name === 'space in name.txt')?.mediaUrl).toBe(
      '/api/files/lofiaistudio/urls/space%20in%20name.txt',
    );
    expect(files.find((file) => file.name === 'a-dir')?.mediaUrl).toBeUndefined();
  });

  it('classifies each entry and marks directories as other', async () => {
    seed('cat/photo.png');
    seed('cat/clip.mp4');
    seed('cat/notes.md');
    seed('cat/mesh.glb');

    const res = await apiRequest(app).get('/api/storage/list/lofiaistudio?path=cat').expect(200);

    const byName = Object.fromEntries(
      (res.body.data.files as Array<{ name: string; mimeCategory: string; type: string }>).map((file) => [
        file.name,
        file,
      ]),
    );
    expect(byName['photo.png']).toMatchObject({ mimeCategory: 'image', type: 'file' });
    expect(byName['clip.mp4']).toMatchObject({ mimeCategory: 'video' });
    expect(byName['notes.md']).toMatchObject({ mimeCategory: 'text' });
    expect(byName['mesh.glb']).toMatchObject({ mimeCategory: 'model3d' });
  });

  it('reports relative paths with forward slashes', async () => {
    // The panel builds URLs from these, so a Windows separator would break it.
    seed('rel/inner.txt');

    const res = await apiRequest(app).get('/api/storage/list/lofiaistudio?path=rel').expect(200);

    expect((res.body.data.files as Array<{ relativePath: string }>)[0].relativePath).toBe('rel/inner.txt');
  });

  it('answers 200 with an error field when the source root is missing', async () => {
    // Not a 404: the *source* is known, its directory just is not there yet, and the
    // panel shows the message rather than an error state. The root is removed and
    // restored rather than relying on a machine not having ComfyUI installed.
    rmSync(outputsRoot, { recursive: true, force: true });
    try {
      const res = await apiRequest(app).get('/api/storage/list/lofiaistudio').expect(200);

      expect(res.body.data).toEqual({ source: 'lofiaistudio', path: '', files: [], error: 'Directory not found' });
    } finally {
      mkdirSync(outputsRoot, { recursive: true });
    }
  });

  it('returns an empty list when the path is a file rather than a directory', async () => {
    // `existsSync` is true and `readdirSync` is what throws (ENOTDIR), which is the
    // scan helper's outer catch -- so a file path degrades to an empty listing.
    seed('not-a-dir.txt');

    const res = await apiRequest(app).get('/api/storage/list/lofiaistudio?path=not-a-dir.txt').expect(200);

    expect(res.body.data.files).toEqual([]);
  });

  it('returns an empty list for a sub-directory that does not exist', async () => {
    // The source *root* exists, so `/list` proceeds past its own check; it is the
    // sub-path that is missing, and `scanDirectory` is what answers [].
    const res = await apiRequest(app).get('/api/storage/list/lofiaistudio?path=no-such-dir').expect(200);

    expect(res.body.data.files).toEqual([]);
  });

  it('403s a path that escapes the source root', async () => {
    const res = await apiRequest(app)
      .get(`/api/storage/list/lofiaistudio?path=${encodeURIComponent('../../../etc')}`)
      .expect(403);

    expect(res.body.error).toBe('Path traversal denied');
  });
});

/**
 * `read` and `delete` take `sourceId` **plus a path inside it**.
 *
 * They used to take an absolute path and act on it verbatim — `join` of a query parameter
 * straight into `readFileSync`/`unlinkSync` — which reached any file the server user could
 * (`encryption.key`, `.env`, the store). S-1 and S-2 in `docs/refactor/16-security-audit.md`
 * are that finding, and the absolute / escaping / sibling cases below are its regression
 * tests. Each asserts the **refusal**, and the delete ones also assert the target is still
 * on disk: a refusal that deleted it anyway would pass a status-only assertion.
 */
describe('GET /api/storage/read', () => {
  it('400s a request with no sourceId', async () => {
    const res = await apiRequest(app).get('/api/storage/read?path=data.json').expect(400);

    expect(res.body.error).toBe('sourceId query parameter required');
  });

  it('400s a request with no path', async () => {
    const res = await apiRequest(app).get('/api/storage/read?sourceId=lofiaistudio').expect(400);

    expect(res.body.error).toBe('path query parameter required');
  });

  it('400s a source that is not known', async () => {
    const res = await apiRequest(app).get('/api/storage/read?sourceId=dropbox&path=data.json').expect(400);

    expect(res.body.error).toBe('Unknown source: dropbox');
  });

  it('403s an absolute path, even one that points inside the source', async () => {
    // The S-1 regression: this is exactly the request the old route honoured.
    const file = seed('read/absolute.json', JSON.stringify({ secret: true }));

    const res = await apiRequest(app)
      .get(`/api/storage/read?sourceId=lofiaistudio&path=${encodeURIComponent(file)}`)
      .expect(403);

    expect(res.body.error).toBe('Path must be relative to the source, not absolute');
  });

  it('403s a path that climbs out of the source root', async () => {
    const res = await apiRequest(app)
      .get(`/api/storage/read?sourceId=lofiaistudio&path=${encodeURIComponent('../../../etc/passwd')}`)
      .expect(403);

    expect(res.body.error).toBe('Path traversal denied');
  });

  it('403s a sibling directory that merely shares the root’s prefix', async () => {
    // S-3: `outputs-evil` shares its first characters with `outputs`, so a string-prefix
    // guard called it "inside". It is a different directory, and it is refused now.
    mkdirSync(join(root, 'outputs-evil'), { recursive: true });
    writeFileSync(join(root, 'outputs-evil', 'secret.txt'), 'not yours');

    const res = await apiRequest(app)
      .get(`/api/storage/read?sourceId=lofiaistudio&path=${encodeURIComponent('../outputs-evil/secret.txt')}`)
      .expect(403);

    expect(res.body.error).toBe('Path traversal denied');
  });

  it('409s a directory', async () => {
    mkdirSync(join(outputsRoot, 'read', 'a-folder'), { recursive: true });

    const res = await apiRequest(app)
      .get(`/api/storage/read?sourceId=lofiaistudio&path=${encodeURIComponent('read/a-folder')}`)
      .expect(409);

    expect(res.body.error).toBe('That path is a directory, not a file');
  });

  it('404s a file that is not there', async () => {
    const res = await apiRequest(app)
      .get(`/api/storage/read?sourceId=lofiaistudio&path=${encodeURIComponent('read/absent.txt')}`)
      .expect(404);

    expect(res.body.error).toBe('File not found');
  });

  it('parses a JSON file into an object', async () => {
    // The panel shows a structured view for JSON, so the route parses rather than
    // handing back a string.
    seed('read/data.json', JSON.stringify({ a: 1 }));

    const res = await apiRequest(app)
      .get(`/api/storage/read?sourceId=lofiaistudio&path=${encodeURIComponent('read/data.json')}`)
      .expect(200);

    expect(res.body.data.content).toEqual({ a: 1 });
  });

  it('returns a non-JSON file as a string', async () => {
    seed('read/notes.txt', 'plain text');

    const res = await apiRequest(app)
      .get(`/api/storage/read?sourceId=lofiaistudio&path=${encodeURIComponent('read/notes.txt')}`)
      .expect(200);

    expect(res.body.data.content).toBe('plain text');
  });

  it('returns malformed JSON as the raw string rather than failing', async () => {
    // A half-written .json file is still readable; the catch is what keeps it that way.
    seed('read/broken.json', '{ not json');

    const res = await apiRequest(app)
      .get(`/api/storage/read?sourceId=lofiaistudio&path=${encodeURIComponent('read/broken.json')}`)
      .expect(200);

    expect(res.body.data.content).toBe('{ not json');
  });
});

describe('DELETE /api/storage/delete', () => {
  it('400s a request with no sourceId', async () => {
    const res = await apiRequest(app).delete('/api/storage/delete?path=doomed.txt').expect(400);

    expect(res.body.error).toBe('sourceId query parameter required');
  });

  it('403s an absolute path, and leaves the file alone', async () => {
    // The S-2 regression. The file is inside the source, which is the interesting case:
    // the route does not accept an absolute path *at all*, so "inside" is not a loophole.
    const file = seed('delete/absolute.txt', 'keep me');

    const res = await apiRequest(app)
      .delete(`/api/storage/delete?sourceId=lofiaistudio&path=${encodeURIComponent(file)}`)
      .expect(403);

    expect(res.body.error).toBe('Path must be relative to the source, not absolute');
    expect(existsSync(file)).toBe(true);
  });

  it('403s a path outside the source, and leaves that file alone', async () => {
    // A file the server user owns but the source root does not contain: the shape of the
    // original finding (`~/.lofiaistudio/encryption.key` sits one level above `outputs`).
    const secret = join(root, 'encryption.key');
    writeFileSync(secret, 'do-not-delete');

    const res = await apiRequest(app)
      .delete(`/api/storage/delete?sourceId=lofiaistudio&path=${encodeURIComponent('../encryption.key')}`)
      .expect(403);

    expect(res.body.error).toBe('Path traversal denied');
    expect(existsSync(secret)).toBe(true);
  });

  it('409s a directory', async () => {
    mkdirSync(join(outputsRoot, 'delete', 'a-folder'), { recursive: true });

    const res = await apiRequest(app)
      .delete(`/api/storage/delete?sourceId=lofiaistudio&path=${encodeURIComponent('delete/a-folder')}`)
      .expect(409);

    expect(res.body.error).toBe('Directories cannot be deleted from this panel');
  });

  it('404s a file that is not there', async () => {
    const res = await apiRequest(app)
      .delete(`/api/storage/delete?sourceId=lofiaistudio&path=${encodeURIComponent('delete/absent.txt')}`)
      .expect(404);

    expect(res.body.error).toBe('File not found');
  });

  it('deletes the file', async () => {
    const file = seed('delete/doomed.txt');

    const res = await apiRequest(app)
      .delete(`/api/storage/delete?sourceId=lofiaistudio&path=${encodeURIComponent('delete/doomed.txt')}`)
      .expect(200);

    expect(res.body.data).toBe(true);
    expect(existsSync(file)).toBe(false);
    // Order-independent: other cases in this describe leave files in `delete/`, so the
    // assertion is that *this* one is gone rather than that the folder is empty.
    const list = await apiRequest(app).get('/api/storage/list/lofiaistudio?path=delete').expect(200);
    expect((list.body.data.files as Array<{ name: string }>).map((entry) => entry.name)).not.toContain('doomed.txt');
  });
});

describe('POST /api/storage/upload/:sourceId', () => {
  /**
   * The two refusals multer can produce, exercised through the pure mapper.
   *
   * A 413 needs a body larger than `MAX_UPLOAD_BYTES` (512 MB), which no suite can carry, so
   * the branch is covered here rather than through the route — the alternative would be an
   * unnamed uncovered arm, which this repo does not accept.
   */
  it('maps a size-limit failure to a 413 that names the cap', () => {
    const refusal = uploadRefusal({ code: 'LIMIT_FILE_SIZE' });

    expect(refusal.status).toBe(413);
    expect(refusal.message).toContain('512 MB');
  });

  it('maps any other multer failure to a 400 with its own message', () => {
    expect(uploadRefusal(new Error('Unexpected field'))).toEqual({
      status: 400,
      message: 'Unexpected field',
    });
    // A non-Error throw still gets a sentence rather than "[object Object]".
    expect(uploadRefusal('boom')).toEqual({ status: 400, message: 'Upload failed' });
  });

  it('answers a file sent under the wrong field name as a 400, not a crash', async () => {
    // The reachable way to make multer fail: the route takes `file`, and a client that names
    // the part something else gets multer's own "Unexpected field". That is the arm the
    // mapper above covers; this proves it is wired to the route.
    const res = await apiRequest(app)
      .post('/api/storage/upload/lofiaistudio')
      .attach('wrong', Buffer.from('x'), 'x.txt')
      .expect(400);

    expect(res.body.error).toBe('Unexpected field');
    expect(res.body.success).toBe(false);
  });

  it('400s a source that is not known', async () => {
    const res = await apiRequest(app)
      .post('/api/storage/upload/dropbox')
      .attach('file', Buffer.from('hi'), 'up.txt')
      .expect(400);

    expect(res.body.error).toBe('Unknown source: dropbox');
  });

  it('400s a request with no file part', async () => {
    // A multipart body with no `file` field is a client mistake, not a server one.
    const res = await apiRequest(app).post('/api/storage/upload/lofiaistudio').field('other', 'x').expect(400);

    expect(res.body.error).toBe('No file provided');
  });

  it('writes the upload into the source root and reports where it landed', async () => {
    const res = await apiRequest(app)
      .post('/api/storage/upload/lofiaistudio')
      .attach('file', Buffer.from('uploaded'), 'up.txt')
      .expect(200);

    expect(res.body.data).toMatchObject({
      name: 'up.txt',
      relativePath: 'up.txt',
      mediaUrl: '/api/files/lofiaistudio/up.txt',
    });
    expect(readFileSync(res.body.data.path, 'utf-8')).toBe('uploaded');
  });

  it('creates the subdirectory it is asked to upload into', async () => {
    const res = await apiRequest(app)
      .post('/api/storage/upload/lofiaistudio?path=nested%2Fdeeper')
      .attach('file', Buffer.from('x'), 'deep.txt')
      .expect(200);

    expect(res.body.data.path).toBe(join(outputsRoot, 'nested', 'deeper', 'deep.txt'));
    expect(res.body.data.mediaUrl).toBe('/api/files/lofiaistudio/nested/deeper/deep.txt');
  });

  it('403s a sub-path that escapes the source root', async () => {
    const res = await apiRequest(app)
      .post(`/api/storage/upload/lofiaistudio?path=${encodeURIComponent('../../../evil')}`)
      .attach('file', Buffer.from('x'), 'evil.txt')
      .expect(403);

    expect(res.body.error).toBe('Path traversal denied');
  });
});

describe('POST /api/storage/mkdir/:sourceId', () => {
  it('400s a source that is not known', async () => {
    const res = await apiRequest(app).post('/api/storage/mkdir/dropbox').send({ name: 'new' }).expect(400);

    expect(res.body.error).toBe('Unknown source: dropbox');
  });

  it('400s a request with no folder name', async () => {
    const res = await apiRequest(app).post('/api/storage/mkdir/lofiaistudio').send({}).expect(400);

    expect(res.body.error).toBe('Folder name required');
  });

  it('creates the folder and reports its path', async () => {
    const res = await apiRequest(app).post('/api/storage/mkdir/lofiaistudio').send({ name: 'made-here' }).expect(200);

    expect(res.body.data).toEqual({ path: join(outputsRoot, 'made-here'), name: 'made-here' });
    const list = await apiRequest(app).get('/api/storage/list/lofiaistudio').expect(200);
    expect((list.body.data.files as Array<{ name: string }>).map((file) => file.name)).toContain('made-here');
  });

  it('creates nested folders under a sub-path', async () => {
    const res = await apiRequest(app)
      .post('/api/storage/mkdir/lofiaistudio?path=parent')
      .send({ name: 'child' })
      .expect(200);

    expect(res.body.data.path).toBe(join(outputsRoot, 'parent', 'child'));
  });

  it('403s a name that escapes the source root', async () => {
    const res = await apiRequest(app)
      .post('/api/storage/mkdir/lofiaistudio')
      .send({ name: '../../../evil' })
      .expect(403);

    expect(res.body.error).toBe('Path traversal denied');
  });
});

describe('handler failure paths', () => {
  it('answers 500 rather than crashing when a query parameter is repeated', async () => {
    // `?path=a&path=b` makes `req.query.path` an *array*, which the handlers cast to
    // `string`. `join`/`resolve` throw on a non-string argument, so this is the reachable
    // way into the list, upload and mkdir catches -- and it is a real client mistake that
    // should surface as a failure envelope rather than an unhandled rejection.
    const requests = [
      apiRequest(app).get('/api/storage/list/lofiaistudio?path=a&path=b'),
      apiRequest(app).post('/api/storage/upload/lofiaistudio?path=a&path=b').attach('file', Buffer.from('x'), 'f.txt'),
      apiRequest(app).post('/api/storage/mkdir/lofiaistudio?path=a&path=b').send({ name: 'f' }),
    ];

    for (const request of requests) {
      const res = await request;
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(typeof res.body.error).toBe('string');
    }
  });

  it('treats a repeated path as a missing parameter on read and delete', async () => {
    // `?path=a&path=b` makes `req.query.path` an *array*. `read`/`delete` accept only a
    // single string — `join(root, ['a','b'])` would silently become `a,b` — so the pair
    // reads as an absent parameter: a 400 naming the field, not a 404 blaming the file.
    const read = await apiRequest(app).get('/api/storage/read?sourceId=lofiaistudio&path=a&path=b');
    const deleted = await apiRequest(app).delete('/api/storage/delete?sourceId=lofiaistudio&path=a&path=b');

    expect(read.status).toBe(400);
    expect(deleted.status).toBe(400);
    expect(read.body.error).toBe('path query parameter required');
  });

  it('refuses reading a directory with a 409, so EISDIR is unreachable', async () => {
    // `statSync` runs before the read now: a folder is a wrong question, not a server
    // fault, and the old 500 was the EISDIR arm surfacing a client mistake as a crash.
    seed('readme-dir/keep');

    const res = await apiRequest(app)
      .get(`/api/storage/read?sourceId=lofiaistudio&path=${encodeURIComponent('readme-dir')}`)
      .expect(409);

    expect(res.body.error).toBe('That path is a directory, not a file');
  });

  it('refuses deleting a directory with a 409, and leaves the tree alone', async () => {
    seed('delete-dir/keep');

    const res = await apiRequest(app)
      .delete(`/api/storage/delete?sourceId=lofiaistudio&path=${encodeURIComponent('delete-dir')}`)
      .expect(409);

    expect(res.body.error).toBe('Directories cannot be deleted from this panel');
    expect(existsSync(join(outputsRoot, 'delete-dir', 'keep'))).toBe(true);
  });
});
