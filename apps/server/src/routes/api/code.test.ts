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
/** A second root, so the multi-workspace form can be exercised (`storage:*` + `repo:*`). */
let otherRoot: string;
let multiApp: Express;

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

  // Two roots, the second of which is a repository: it serves no media by design.
  otherRoot = mkdtempSync(join(tmpdir(), 'lofi-code-repo-'));
  mkdirSync(join(otherRoot, 'src'), { recursive: true });
  writeFileSync(join(otherRoot, 'src', 'index.ts'), 'export const repo = true;\n');

  multiApp = express();
  multiApp.use(express.json());
  multiApp.use(
    '/api/code',
    createCodeRouter({
      root: workspace,
      mediaRoot: workspace,
      mediaPrefix: '/api/files/test',
      workspaces: [
        {
          id: 'storage:lofiaistudio',
          label: 'LoFi AI Studio Outputs',
          kind: 'storage',
          projectId: 'project-internal',
          root: workspace,
          servesMedia: true,
        },
        {
          id: 'repo:project-lofiaistudio',
          label: 'LoFi AI Studio (repository)',
          kind: 'repo',
          projectId: 'project-lofiaistudio',
          root: otherRoot,
          servesMedia: false,
          note: 'Repository files are not served by the media mount.',
        },
      ],
    }),
  );
});

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(otherRoot, { recursive: true, force: true });
});

/** The tree as `GET /tree` returns it. */
async function tree(target: Express = app): Promise<CodeTreeResponse> {
  const res = await apiRequest(target).get('/api/code/tree').expect(200);
  return res.body.data as CodeTreeResponse;
}

/** An entry from a listing, by name — throws rather than returning undefined. */
function pick(entries: CodeTreeEntry[], name: string): CodeTreeEntry {
  const entry = entries.find((candidate) => candidate.name === name);
  if (!entry) throw new Error(`no entry named ${name} in ${entries.map((e) => e.name).join(', ')}`);
  return entry;
}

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

    // A file four levels down still gets one — the walk reaches it, so the URL is real.
    const nested = pick((await tree()).entries, 'nested');
    const deep = pick(nested.children ?? [], 'deep');
    const inner = pick(deep.children ?? [], 'inner');
    expect(pick(inner.children ?? [], 'file.txt').mediaUrl).toBe('/api/files/test/nested/deep/inner/file.txt');
    // A directory is not a file to serve, so it carries no URL even though it is under the root.
    expect(inner.mediaUrl).toBeUndefined();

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
    // Which two survive is filesystem order, so the assertion is about the caps rather than
    // about names: the entry cap cut the listing, and `maxDepth: 1` stopped every directory
    // that made it in from descending. The response says it was cut rather than looking like
    // a folder that is genuinely that small.
    for (const entry of body.entries) {
      expect(entry.children ?? []).toEqual([]);
    }
  });

  it('404s when the workspace directory is gone', async () => {
    const missing = express();
    missing.use(express.json());
    missing.use('/api/code', createCodeRouter({ root: join(tmpdir(), 'lofi-code-missing-workspace') }));

    await apiRequest(missing).get('/api/code/tree').expect(404);
  });
});

/**
 * The listing defaults, the ordering rule and the failure arms.
 *
 * Added after the `GET /api/code/tree` block above was found to be **nested inside an unused
 * helper**, so none of it had ever run. These are the arms around the happy paths: a request
 * with no query or no body at all, the render order when names would otherwise interleave, a
 * listing whose `readdir` fails, and the catch each write route needs when the filesystem
 * refuses (a path whose parent is a file).
 *
 * Four catches stay uncovered, all unreachable by construction: `/tree` and `/files` both call
 * helpers that swallow their own failures (a `readdir` or `stat` that throws becomes "nothing
 * here") and `/tree` checks the root first, while `/file`'s read and the delete's `unlink` are
 * each guarded by `existsSync` + `statSync` — and a read-only file is still deletable, measured
 * rather than assumed.
 */
describe('the code routes’ defaults and failures', () => {
  it('answers the workspace root', async () => {
    const res = await apiRequest(app).get('/api/code/root').expect(200);

    // The workspace id travels beside the root, so the panel can label what it is showing.
    expect(res.body).toEqual({
      success: true,
      data: { root: workspace, workspace: 'storage:lofiaistudio' },
    });
  });

  it('lists the workspace root when no path is asked for', async () => {
    // `String(undefined ?? '')` — no query param means the root, and the paths are bare names.
    const res = await apiRequest(app).get('/api/code/files').expect(200);

    const names = (res.body.data as CodeFileEntry[]).map((entry) => entry.name);
    expect(names).toContain('notes.md');
    expect(names).toContain('images');
    // Relative to the folder asked for, which is the root here.
    expect((res.body.data as CodeFileEntry[]).every((entry) => !entry.path.includes('/'))).toBe(true);
  });

  it('404s a folder that is not there', async () => {
    await apiRequest(app).get('/api/code/files?path=no-such-folder').expect(404);
  });

  it('answers an empty listing for a path that is a file, because the readdir failure is swallowed', async () => {
    // A finding, pinned rather than "fixed": `visibleEntries` catches a `readdirSync` failure
    // and answers nothing, so a *file* path lists as empty rather than being refused. The
    // panel never asks for one (it lists directories), and the catch is what keeps a folder
    // that vanished mid-render from failing the request.
    const res = await apiRequest(app).get('/api/code/files?path=notes.md').expect(200);

    expect(res.body.data).toEqual([]);
  });

  it('400s a read with no path at all', async () => {
    const res = await apiRequest(app).get('/api/code/file').expect(400);

    expect(String(res.body.error)).toBe('Invalid path');
  });

  it('400s a write with no body', async () => {
    const res = await apiRequest(app).post('/api/code/file').expect(400);

    expect(String(res.body.error)).toBe('Missing path');
  });

  it('reports a write the filesystem refused, with its reason', async () => {
    // `notes.md` is a file, so it cannot be the parent directory of the new path: `mkdirSync`
    // throws and the route answers 500 with the OS message rather than losing it.
    const res = await apiRequest(app)
      .post('/api/code/file')
      .send({ path: 'notes.md/child.txt', content: 'x' })
      .expect(500);

    expect(String(res.body.error).length).toBeGreaterThan(0);
  });

  it('400s a delete with no path, and refuses one it cannot reach', async () => {
    await apiRequest(app).delete('/api/code/file').expect(400);

    // Same trick as the write above: the parent is a file, so the path cannot resolve. The
    // guard answers 400 or 404 rather than reaching `unlinkSync`.
    const refused = await apiRequest(app).delete('/api/code/file?path=notes.md/child.txt');
    expect([400, 404]).toContain(refused.status);
  });

  it('400s a rename with a missing side, and reports one the filesystem refused', async () => {
    const missing = await apiRequest(app).post('/api/code/rename').send({ oldPath: 'notes.md' }).expect(400);
    expect(String(missing.body.error)).toBe('Missing oldPath or newPath');

    const refused = await apiRequest(app)
      .post('/api/code/rename')
      .send({ oldPath: 'main.ts', newPath: 'notes.md/child.txt' })
      .expect(500);
    expect(String(refused.body.error).length).toBeGreaterThan(0);
  });

  it('renders directories before files even when the names would interleave', async () => {
    // The render order is the route's, not the filesystem's: a directory whose name sorts
    // *after* a file's still comes first. (This is the case the sort's `1` arm handles — with
    // the names in the main workspace every directory happens to sort last.)
    const root = mkdtempSync(join(tmpdir(), 'lofi-code-order-'));
    try {
      mkdirSync(join(root, 'zz-dir'), { recursive: true });
      writeFileSync(join(root, 'aa-file.txt'), 'x');
      writeFileSync(join(root, 'zz-dir', 'inner.txt'), 'x');
      const ordered = express();
      ordered.use(express.json());
      ordered.use('/api/code', createCodeRouter({ root }));

      const res = await apiRequest(ordered).get('/api/code/tree').expect(200);

      expect((res.body.data.entries as CodeTreeEntry[]).map((entry) => entry.name)).toEqual(['zz-dir', 'aa-file.txt']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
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

describe('multiple workspaces', () => {
  it('lists every root with the project it belongs to', async () => {
    const res = await apiRequest(multiApp).get('/api/code/workspaces').expect(200);

    const body = res.body.data as {
      workspaces: Array<{ id: string; projectId: string; servesMedia: boolean }>;
      defaultWorkspaceId: string;
    };
    expect(body.workspaces.map((entry) => entry.id)).toEqual(['storage:lofiaistudio', 'repo:project-lofiaistudio']);
    // The attribution is what the panel filters by; `servesMedia` is what it renders a preview from.
    expect(body.workspaces[0]).toMatchObject({ projectId: 'project-internal', servesMedia: true });
    expect(body.workspaces[1]).toMatchObject({ projectId: 'project-lofiaistudio', servesMedia: false });
    expect(body.defaultWorkspaceId).toBe('storage:lofiaistudio');
  });

  it('walks the root the request names, not the default one', async () => {
    const res = await apiRequest(multiApp).get('/api/code/tree?workspace=repo:project-lofiaistudio').expect(200);

    const body = res.body.data as CodeTreeResponse;
    expect(body.root).toBe(otherRoot);
    expect(body.entries.map((entry) => entry.name)).toContain('src');
  });

  it('hands out no mediaUrl from a root that is not served as media', async () => {
    // A repository file is real and editable, but the media mount does not serve it: a URL here
    // would be a broken preview the panel could not detect.
    const res = await apiRequest(multiApp)
      .get('/api/code/file?workspace=repo:project-lofiaistudio&path=src/index.ts')
      .expect(200);

    expect(res.body.data).toMatchObject({ path: 'src/index.ts' });
    expect(res.body.data).not.toHaveProperty('mediaUrl');
  });

  it('refuses a workspace that does not exist instead of falling back to the default', async () => {
    // Falling back would edit a file in a root the user did not pick.
    const res = await apiRequest(multiApp).get('/api/code/tree?workspace=repo:nope').expect(400);

    expect(res.body.error).toBe('Unknown workspace');
  });
});
