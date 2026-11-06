import { mkdirSync, mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

/**
 * Tests for the storage source table.
 *
 * It had no direct test and sat at 95/75. The two consumers — the Storage panel's listing and
 * the vector indexer's walk — must agree *exactly*, and the agreement is load-bearing: the
 * static `/api/files/:sourceId` mount is registered under the same `exists` check these roots
 * are resolved with, so a file the indexer can read is a file the mount can serve.
 *
 * What is pinned here is therefore the table's contract rather than its contents: the roots are
 * resolved per call (which is what lets a suite point the config dir at a temp folder), the
 * traversal guard refuses anything that climbs out, and the media URL encodes every segment.
 *
 * One arm needs a mutation to reach: `SOURCE_LABELS[id] ?? id` cannot fire while every shipped
 * source has a label, so a label is removed for that assertion and put back afterwards.
 */

let sources: typeof import('./storageSources.js');
let configRoot: string;
let outputsRoot: string;

beforeAll(async () => {
  configRoot = mkdtempSync(join(tmpdir(), 'lofi-storage-sources-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = configRoot;
  outputsRoot = join(configRoot, 'outputs');
  mkdirSync(outputsRoot, { recursive: true });
  sources = await import('./storageSources.js');
});

afterAll(async () => {
  await rmSync(configRoot, { recursive: true, force: true });
});

afterEach(() => {
  // Restore any label a test removed, so the order they run in cannot matter.
  sources.SOURCE_LABELS.lofiaistudio ??= 'LoFi AI Studio Outputs';
  sources.SOURCE_LABELS.comfyui ??= 'ComfyUI Outputs';
  sources.SOURCE_LABELS.unsloth ??= 'Unsloth Outputs';
});

describe('the source table', () => {
  it('resolves each root per call, so an env change lands without a re-import', () => {
    // This is why `sourceRoots` is a function: a suite (or a Settings edit) that moves the
    // config dir after import must still resolve to the new place.
    expect(sources.sourceRoots().lofiaistudio).toBe(outputsRoot);

    const elsewhere = mkdtempSync(join(tmpdir(), 'lofi-storage-sources-elsewhere-'));
    const previous = process.env.LOFIAISTUDIO_CONFIG_DIR;
    process.env.LOFIAISTUDIO_CONFIG_DIR = elsewhere;
    try {
      expect(sources.sourceRoots().lofiaistudio).toBe(join(elsewhere, 'outputs'));
    } finally {
      process.env.LOFIAISTUDIO_CONFIG_DIR = previous;
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it('lists every source in panel order, with its real existence', () => {
    const listed = sources.storageSources();

    expect(listed.map((source) => source.id)).toEqual(['lofiaistudio', 'comfyui', 'unsloth']);
    // The temp outputs dir exists; the other two are whatever this machine has.
    expect(listed[0]).toMatchObject({
      id: 'lofiaistudio',
      label: 'LoFi AI Studio Outputs',
      path: outputsRoot,
      exists: true,
    });
    expect(listed.every((source) => typeof source.exists === 'boolean')).toBe(true);
  });

  it('answers one source, or nothing for an id that is not one', () => {
    expect(sources.storageSource('lofiaistudio')).toMatchObject({ id: 'lofiaistudio', exists: true });
    expect(sources.storageSource('dropbox')).toBeUndefined();
    expect(sources.storageSource('')).toBeUndefined();
  });

  it('falls back to the id when a source has no label', () => {
    // The shipped table labels all three, so the fallback only shows when one is removed —
    // which is exactly the state a newly added source would be in.
    delete sources.SOURCE_LABELS.lofiaistudio;

    expect(sources.storageSources()[0]).toMatchObject({ id: 'lofiaistudio', label: 'lofiaistudio' });
    expect(sources.storageSource('lofiaistudio')).toMatchObject({ label: 'lofiaistudio' });
  });
});

describe('mediaUrlFor', () => {
  it('builds the URL the static mount serves', () => {
    expect(sources.mediaUrlFor('lofiaistudio', 'docs/notes.txt')).toBe('/api/files/lofiaistudio/docs/notes.txt');
  });

  it('encodes each segment so a name with a `#` or a space resolves to the same file', () => {
    expect(sources.mediaUrlFor('lofiaistudio', 'my folder/a#b.png')).toBe(
      '/api/files/lofiaistudio/my%20folder/a%23b.png',
    );
    // The separators are not encoded, or the mount would see one segment.
    expect(sources.mediaUrlFor('lofiaistudio', 'a/b/c.txt')).toBe('/api/files/lofiaistudio/a/b/c.txt');
  });

  it('answers nothing for an empty path', () => {
    expect(sources.mediaUrlFor('lofiaistudio', '')).toBeUndefined();
    expect(sources.mediaUrlFor('lofiaistudio', '///')).toBeUndefined();
  });
});

describe('resolveInsideSource', () => {
  it('resolves a sub-path inside the source', () => {
    expect(sources.resolveInsideSource('lofiaistudio', 'docs/notes.txt')).toEqual({
      root: outputsRoot,
      target: join(outputsRoot, 'docs', 'notes.txt'),
    });
    // The source root itself.
    expect(sources.resolveInsideSource('lofiaistudio', '')).toEqual({ root: outputsRoot, target: outputsRoot });
  });

  it('refuses an unknown source', () => {
    expect(sources.resolveInsideSource('dropbox', 'anything')).toBeUndefined();
  });

  it('refuses a path that climbs out of the source', () => {
    // The guard every path-taking route and the indexer's walk share.
    expect(sources.resolveInsideSource('lofiaistudio', '../../etc/passwd')).toBeUndefined();
    expect(sources.resolveInsideSource('lofiaistudio', 'docs/../../..')).toBeUndefined();
  });

  it('refuses a sibling whose name merely starts with the root’s — S-3, closed', () => {
    // `resolveInsideSource` used to compare string prefixes with no separator, so a sibling
    // of the root was "inside" it: `<config>/outputs-evil` passed for `<config>/outputs`.
    // That is the classic missing-separator check, and it reached every path-taking route
    // plus the vector indexer's walk.
    //
    // The guard is `path.relative` + a `..` check now — the rule the Code panel's workspace
    // guard always used — so a sibling is refused. `docs/refactor/16-security-audit.md`
    // records the finding; this assertion is what stops it coming back.
    expect(sources.resolveInsideSource('lofiaistudio', '../outputs-evil')).toBeUndefined();
    expect(sources.resolveInsideSource('lofiaistudio', '../outputs-evil/secret.txt')).toBeUndefined();
  });

  it('still accepts the root itself, and a `..`-prefixed *name* inside it', () => {
    // The two cases a naive `startsWith('..')` would have broken: the root has no relative
    // path at all, and `..notes.txt` is an ordinary filename, not a traversal.
    expect(sources.resolveInsideSource('lofiaistudio', '')?.target).toBe(outputsRoot);
    expect(sources.resolveInsideSource('lofiaistudio', '..notes.txt')?.target).toBe(
      resolve(outputsRoot, '..notes.txt'),
    );
  });

  it('allows a path that stays inside, even with redundant segments', () => {
    expect(sources.resolveInsideSource('lofiaistudio', 'docs/../notes.txt')?.target).toBe(
      resolve(outputsRoot, 'notes.txt'),
    );
  });
});
