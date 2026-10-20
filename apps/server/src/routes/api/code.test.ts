import express from 'express';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { CodeFileEntry, CodeTreeEntry, CodeTreeResponse } from '@lofiaistudio/shared';
import { apiRequest } from '../../test-utils/transportAuth.js';
import { createCodeRouter } from './code.js';

/**
 * Tests for the code-workspace routes.
 *
 * The CRUD is dull; the three things worth pinning are not. The **traversal guard**,
 * because a path that escapes the root must never be read or written. The **tree
 * caps**, because a listing that silently stops is indistinguishable from a folder
 * that is genuinely empty. And **`mediaUrl`**, because the Code panel decides whether
 * to render a preview from it: a URL handed out for a file the static mount does not
 * serve would be a broken image the panel cannot detect.
 *
 * The workspace is a temp directory this suite owns, and the media mount is pointed at
 * that same directory explicitly — which is also how the "not servable" case is
 * exercised, by pointing one router's media root somewhere else.
 */
let workspace: string;
let app: Express;
let unservedApp: Express;
let cappedApp: Express;

/** Files this suite writes, by workspace-relative path. */
const TEXT = '# notes\n';
const JSON_TEXT = '{\n  "a": 1\n}\n';

function seed(relativePath: string, content: string | Buffer = 'x'): string {
  const full = join(workspace, relativePath);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
  return full;
}

beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), 'lofi-code-test-'));

  seed('notes.md', TEXT);
  seed('main.ts', 'export const a = 1;\n');
  seed('data.json', JSON_TEXT);
  seed('images/shot.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  seed('nested/deep/inner/file.txt', 'deep\n');
  // Hidden and vendor directories are excluded from every listing.
  seed('node_modules/ignored.js', 'ignored\n');
  seed('.hidden/secret.txt', 'secret\n');
  seed('binary.bin', Buffer.from([0x00, 0x01, 0x02]));
  seed('big.txt', 'a'.repeat(512 * 1024 + 1));

  app = express();
  app.use(express.json());
  app.use('/api/code', createCodeRouter({ root: workspace, mediaRoot: workspace, mediaPrefix: '/api/files/test' }));

  unservedApp = express();
  unservedApp.use(express.json());
  unservedApp.use('/api/code', createCodeRouter({ root: workspace, mediaRoot: join(tmpdir(), 'lofi-code-elsewhere') }));

  cappedApp = express();
  cappedApp.use(express.json());
  cappedApp.use('/api/code', createCodeRouter({ root: workspace, maxDepth: 1, maxEntries: 2 }));
});

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

/** The tree as `GET /tree` returns it. */
async function tree(target: Express = app): Promise<CodeTreeResponse> {
  const res = await apiRequest(target).get('/api/code/tree').expect(200);
  return res.body.data as CodeTreeResponse;
}

/** An entry from a listing, by name — throws rather than returning undefined. */
function pick(entries: CodeTreeEntry[], name: string): CodeTreeEntry {
  describe('GET /api/code/tree', () => {
    it('returns the whole workspace, directories first, with hidden and vendor folders dropped', async () => {
      const body = await tree();

      expect(body.root).toBe(workspace);
      expect(body.truncated).toBe(false);
      expect(body.entries.map((entry) => entry.name)).toEqual([
        'images',
        'nested',
        'big.txt',
        'binary.bin',
        'data.json',
        'main.ts',
        'notes.md',
      ]);
    });

    it('nests children under their directory, with workspace-relative paths', async () => {
      const nested = pick((await tree()).entries, 'nested');

      expect(nested.type).toBe('dir');
      expect(nested.children?.map((entry) => entry.path)).toEqual(['nested/deep']);
      const deep = pick(nested.children ?? [], 'deep');
      expect(pick(deep.children ?? [], 'inner').children?.[0]?.path).toBe('nested/deep/inner/file.txt');
    });

    it('classifies each file, and reports a size for files only', async () => {
      const entries = (await tree()).entries;

      expect(pick(entries, 'notes.md')).toMatchObject({ category: 'text', type: 'file' });
      expect(pick(entries, 'data.json')).toMatchObject({ category: 'json' });
      expect(pick(entries, 'main.ts')).toMatchObject({ category: 'text' });
      expect(pick(entries, 'images').children?.[0]).toMatchObject({ category: 'image', type: 'file' });
      expect(pick(entries, 'binary.bin')).toMatchObject({ category: 'other' });

      expect(pick(entries, 'notes.md').size).toBe(Buffer.byteLength(TEXT));
      expect(typeof pick(entries, 'notes.md').modifiedAt).toBe('string');
      // A directory has no size to report — and must not claim one.
      expect(pick(entries, 'images').size).toBeUndefined();
    });

    it('hands out a mediaUrl only for files the static mount really serves', async () => {
      const served = pick((await tree()).entries, 'notes.md');
      expect(served.mediaUrl).toBe('/api/files/test/notes.md');

      const nested = pick((await tree()).entries, 'nested');
      expect(pick(nested.children ?? [], 'deep').children?.[0]?.mediaUrl).toBe(
        '/api/files/test/nested/deep/inner/file.txt',
      );

      // Same workspace, different media root: nothing is servable, so nothing is offered.
      const unserved = pick((await tree(unservedApp)).entries, 'notes.md');
      expect(unserved.mediaUrl).toBeUndefined();
    });

    it('does not follow symlinks out of the workspace', async () => {
      // A junction to an in-tree directory, so a followed link could not loop — the
      // assertion is that it is not listed at all. Directory junctions need no special
      // privilege on Windows, but a locked-down machine can still refuse one.
      let linked = true;
      try {
        symlinkSync(join(workspace, 'nested'), join(workspace, 'linked'), 'junction');
      } catch {
        linked = false;
      }
      if (!linked) return;

      const names = (await tree()).entries.map((entry) => entry.name);
      expect(names).not.toContain('linked');
      rmSync(join(workspace, 'linked'), { force: true });
    });

    it('says so when a cap stops the walk, instead of looking empty', async () => {
      const body = await tree(cappedApp);

      expect(body.truncated).toBe(true);
      // maxEntries: 2 — two top-level entries, and nothing under them.
      expect(body.entries).toHaveLength(2);
      const images = pick(body.entries, 'images');
      expect(images.children).toEqual([]);
    });

    it('404s when the workspace directory is gone', async () => {
      const missing = express();
      missing.use(express.json());
      missing.use('/api/code', createCodeRouter({ root: join(tmpdir(), 'lofi-code-missing-workspace') }));

      await apiRequest(missing).get('/api/code/tree').expect(404);
    });
  });

  describe('GET /api/code/files', () => {
    it('lists one directory, with paths prefixed by the folder asked for', async () => {
      const res = await apiRequest(app).get('/api/code/files?path=images').expect(200);
      const entries = res.body.data as CodeFileEntry[];

      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        name: 'shot.png',
        path: 'images/shot.png',
        category: 'image',
        mediaUrl: '/api/files/test/images/shot.png',
      });
    });

    it('refuses a path that escapes the workspace', async () => {
      await apiRequest(app).get('/api/code/files?path=../').expect(400);
    });
  });

  const entry = entries.find((candidate) => candidate.name === name);
  if (!entry) throw new Error(`no entry named ${name} in ${entries.map((e) => e.name).join(', ')}`);
  return entry;
}

describe('GET /api/code/file', () => {
  it('serves a text file with its content and category', async () => {
    const res = await apiRequest(app).get('/api/code/file?path=notes.md').expect(200);

    expect(res.body.data).toMatchObject({
      path: 'notes.md',
      name: 'notes.md',
      content: TEXT,
      category: 'text',
      mediaUrl: '/api/files/test/notes.md',
    });
  });

  it('refuses a binary file rather than serving mojibake', async () => {
    await apiRequest(app).get('/api/code/file?path=binary.bin').expect(415);
  });

  it('refuses a file over the size cap', async () => {
    await apiRequest(app).get('/api/code/file?path=big.txt').expect(413);
  });

  it('404s a missing file and 400s a directory', async () => {
    await apiRequest(app).get('/api/code/file?path=nope.txt').expect(404);
    await apiRequest(app).get('/api/code/file?path=images').expect(400);
  });

  it('refuses a path that escapes the workspace', async () => {
    await apiRequest(app).get('/api/code/file?path=../outside.txt').expect(400);
    await apiRequest(app).get('/api/code/file?path=').expect(400);
  });
});

describe('POST /api/code/file', () => {
  it('creates a file, making its parent directories', async () => {
    await apiRequest(app)
      .post('/api/code/file')
      .send({ path: 'fresh/dir/new.json', content: '{"ok":true}\n' })
      .expect(200);

    const res = await apiRequest(app).get('/api/code/file?path=fresh/dir/new.json').expect(200);
    expect(res.body.data.content).toBe('{"ok":true}\n');
  });

  it('names the missing field', async () => {
    await apiRequest(app).post('/api/code/file').send({ path: 'x.txt' }).expect(400);
    await apiRequest(app).post('/api/code/file').send({ content: 'x' }).expect(400);
  });

  it('refuses a path that escapes the workspace', async () => {
    await apiRequest(app).post('/api/code/file').send({ path: '../evil.txt', content: 'x' }).expect(400);
  });
});

describe('DELETE /api/code/file', () => {
  it('deletes a file', async () => {
    seed('doomed.txt', 'bye\n');

    await apiRequest(app).delete('/api/code/file?path=doomed.txt').expect(200);
    await apiRequest(app).get('/api/code/file?path=doomed.txt').expect(404);
  });

  it('refuses to delete a directory', async () => {
    await apiRequest(app).delete('/api/code/file?path=images').expect(400);
  });

  it('404s a file that is not there', async () => {
    await apiRequest(app).delete('/api/code/file?path=never-existed.txt').expect(404);
  });
});

describe('POST /api/code/rename', () => {
  it('moves a file, creating the destination directory', async () => {
    seed('before.txt', 'x\n');

    await apiRequest(app)
      .post('/api/code/rename')
      .send({ oldPath: 'before.txt', newPath: 'after/renamed.txt' })
      .expect(200);

    await apiRequest(app).get('/api/code/file?path=after/renamed.txt').expect(200);
    await apiRequest(app).get('/api/code/file?path=before.txt').expect(404);
  });

  it('refuses to overwrite an existing file', async () => {
    seed('keep-a.txt', 'a\n');
    seed('keep-b.txt', 'b\n');

    await apiRequest(app).post('/api/code/rename').send({ oldPath: 'keep-a.txt', newPath: 'keep-b.txt' }).expect(409);
  });

  it('refuses a path that escapes the workspace, and a missing source', async () => {
    await apiRequest(app).post('/api/code/rename').send({ oldPath: 'keep-a.txt', newPath: '../out.txt' }).expect(400);
    await apiRequest(app).post('/api/code/rename').send({ oldPath: 'gone.txt', newPath: 'here.txt' }).expect(404);
  });
});
