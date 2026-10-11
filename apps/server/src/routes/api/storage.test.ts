import express from 'express';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * `getMimeCategory` drives the Storage panel's filter chips and preview
 * branch. The `model3d` case is what enables 3D previews, so it is pinned
 * here alongside the categories that were already in use.
 */
describe('getMimeCategory', () => {
  it('routes mesh formats to the model3d category', () => {
    for (const ext of ['.glb', '.gltf', '.obj', '.ply', '.stl', '.fbx', '.usdz', '.splat']) {
      expect(getMimeCategory(ext)).toBe('model3d');
    }
  });

  it('classifies 3D assets case-insensitively', () => {
    expect(getMimeCategory('.GLB')).toBe('model3d');
  });

  it('keeps the pre-existing categories intact', () => {
    expect(getMimeCategory('.png')).toBe('image');
    expect(getMimeCategory('.mp4')).toBe('video');
    expect(getMimeCategory('.wav')).toBe('audio');
    expect(getMimeCategory('.json')).toBe('json');
    expect(getMimeCategory('.md')).toBe('text');
  });

  it('falls back to other for unrecognised extensions', () => {
    expect(getMimeCategory('.bin')).toBe('other');
    expect(getMimeCategory('')).toBe('other');
  });
});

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
/**
 * Also loaded dynamically: a static import would evaluate `storage.ts` before the
 * `beforeAll` below sets `LOFIAISTUDIO_CONFIG_DIR`, and `SOURCE_DIRS` is computed at
 * module load -- so the suite would browse the dev machine's real outputs directory.
 */
let getMimeCategory: typeof import('./storage.js').getMimeCategory;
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

  ({ createStorageRouter, getMimeCategory } = await import('./storage.js'));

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

describe('GET /api/storage/read', () => {
  it('400s a request with no path', async () => {
    const res = await apiRequest(app).get('/api/storage/read').expect(400);

    expect(res.body.error).toBe('path query parameter required');
  });

  it('404s a file that is not there', async () => {
    const res = await apiRequest(app)
      .get(`/api/storage/read?path=${encodeURIComponent(join(outputsRoot, 'absent.txt'))}`)
      .expect(404);

    expect(res.body.error).toBe('File not found');
  });

  it('parses a JSON file into an object', async () => {
    // The panel shows a structured view for JSON, so the route parses rather than
    // handing back a string.
    const file = seed('read/data.json', JSON.stringify({ a: 1 }));

    const res = await apiRequest(app)
      .get(`/api/storage/read?path=${encodeURIComponent(file)}`)
      .expect(200);

    expect(res.body.data.content).toEqual({ a: 1 });
  });

  it('returns a non-JSON file as a string', async () => {
    const file = seed('read/notes.txt', 'plain text');

    const res = await apiRequest(app)
      .get(`/api/storage/read?path=${encodeURIComponent(file)}`)
      .expect(200);

    expect(res.body.data.content).toBe('plain text');
  });

  it('returns malformed JSON as the raw string rather than failing', async () => {
    // A half-written .json file is still readable; the catch is what keeps it that way.
    const file = seed('read/broken.json', '{ not json');

    const res = await apiRequest(app)
      .get(`/api/storage/read?path=${encodeURIComponent(file)}`)
      .expect(200);

    expect(res.body.data.content).toBe('{ not json');
  });
});

describe('DELETE /api/storage/delete', () => {
  it('400s a request with no path', async () => {
    const res = await apiRequest(app).delete('/api/storage/delete').expect(400);

    expect(res.body.error).toBe('path query parameter required');
  });

  it('404s a file that is not there', async () => {
    const res = await apiRequest(app)
      .delete(`/api/storage/delete?path=${encodeURIComponent(join(outputsRoot, 'absent.txt'))}`)
      .expect(404);

    expect(res.body.error).toBe('File not found');
  });

  it('deletes the file', async () => {
    const file = seed('delete/doomed.txt');

    const res = await apiRequest(app)
      .delete(`/api/storage/delete?path=${encodeURIComponent(file)}`)
      .expect(200);

    expect(res.body.data).toBe(true);
    const list = await apiRequest(app).get('/api/storage/list/lofiaistudio?path=delete').expect(200);
    expect(list.body.data.files).toEqual([]);
  });
});

describe('POST /api/storage/upload/:sourceId', () => {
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

    expect(res.body.data).toMatchObject({ name: 'up.txt' });
    expect(readFileSync(res.body.data.path, 'utf-8')).toBe('uploaded');
  });

  it('creates the subdirectory it is asked to upload into', async () => {
    const res = await apiRequest(app)
      .post('/api/storage/upload/lofiaistudio?path=nested%2Fdeeper')
      .attach('file', Buffer.from('x'), 'deep.txt')
      .expect(200);

    expect(res.body.data.path).toBe(join(outputsRoot, 'nested', 'deeper', 'deep.txt'));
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

  it('treats a repeated path as "not found" on read and delete', async () => {
    // These two call `existsSync` first, and it swallows the type error and answers
    // false -- so a malformed path degrades to a 404 instead of a 500. Worth pinning
    // precisely because it is a difference between handlers that nobody chose.
    const read = await apiRequest(app).get('/api/storage/read?path=a&path=b');
    const deleted = await apiRequest(app).delete('/api/storage/delete?path=a&path=b');

    expect(read.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect(read.body.error).toBe('File not found');
  });

  it('reports reading a directory as a 500', async () => {
    // `readFileSync` on a directory is EISDIR -- the other way into read's catch.
    seed('readme-dir/keep');

    const res = await apiRequest(app)
      .get(`/api/storage/read?path=${encodeURIComponent(join(outputsRoot, 'readme-dir'))}`)
      .expect(500);

    expect(res.body.success).toBe(false);
  });

  it('reports deleting a directory as a 500', async () => {
    // `unlinkSync` refuses a directory on every platform, just with a different errno.
    seed('delete-dir/keep');

    const res = await apiRequest(app)
      .delete(`/api/storage/delete?path=${encodeURIComponent(join(outputsRoot, 'delete-dir'))}`)
      .expect(500);

    expect(res.body.success).toBe(false);
  });
});
