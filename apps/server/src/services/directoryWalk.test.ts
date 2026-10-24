import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { measureDirectory, isSkippedEntry, SKIPPED_DIR_NAMES } from './directoryWalk.js';

/**
 * The bounded counting walk.
 *
 * Two things matter here and neither is obvious from the caller: the walk must not
 * follow a symlink (it recurses, so a link could leave the root or loop for ever), and
 * hitting a cap must be *reported* rather than silently truncating a total that the
 * Storage panel renders as a figure.
 */

let root: string;

/** Writes a file, creating parent directories as needed. */
function seed(relativePath: string, content = 'x'): void {
  const full = join(root, relativePath);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'lofi-walk-test-'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('measureDirectory', () => {
  it('counts files, directories and bytes, and descends into sub-directories', () => {
    seed('walk/a.txt', 'aaa');
    seed('walk/nested/b.txt', 'bb');
    seed('walk/nested/deeper/c.txt', 'c');

    const totals = measureDirectory(join(root, 'walk'));
    expect(totals).toEqual({ files: 3, directories: 2, bytes: 6, truncated: false });
  });

  it('skips dotfiles and build/vendor directories', () => {
    seed('skips/keep.txt', 'k');
    seed('skips/.hidden/secret.txt', 's');
    seed('skips/node_modules/pkg/index.js', 'nnn');
    seed('skips/dist/bundle.js', 'dd');

    expect(measureDirectory(join(root, 'skips'))).toEqual({
      files: 1,
      directories: 0,
      bytes: 1,
      truncated: false,
    });
  });

  it('does not follow a symlink out of the root', () => {
    seed('outside/secret.txt', 'outside');
    seed('links/real.txt', 'r');
    try {
      symlinkSync(join(root, 'outside'), join(root, 'links', 'escape'), 'dir');
    } catch {
      // Windows without developer mode cannot create symlinks; the case is skipped.
      return;
    }

    const totals = measureDirectory(join(root, 'links'));
    expect(totals.files).toBe(1);
    expect(totals.bytes).toBe(1);
  });

  it('reports truncation rather than a silently short total', () => {
    for (let index = 0; index < 8; index += 1) seed(`capped/f${index}.txt`, 'x');

    const totals = measureDirectory(join(root, 'capped'), { maxEntries: 3 });
    expect(totals.truncated).toBe(true);
    expect(totals.files).toBeLessThanOrEqual(3);
  });

  it('reports truncation when the depth cap is reached', () => {
    seed('deep/a/b/c/d.txt', 'x');

    const totals = measureDirectory(join(root, 'deep'), { maxDepth: 1 });
    expect(totals.truncated).toBe(true);
  });

  it('answers zeros for a directory that does not exist', () => {
    expect(measureDirectory(join(root, 'nope'))).toEqual({
      files: 0,
      directories: 0,
      bytes: 0,
      truncated: false,
    });
  });
});

describe('the skip rule', () => {
  it('names the build and vendor directories', () => {
    expect([...SKIPPED_DIR_NAMES]).toContain('node_modules');
    expect([...SKIPPED_DIR_NAMES]).toContain('dist');
  });

  it('rejects a dotfile by name', () => {
    expect(isSkippedEntry({ name: '.env', isSymbolicLink: () => false } as never)).toBe(true);
    expect(isSkippedEntry({ name: 'keep.txt', isSymbolicLink: () => false } as never)).toBe(false);
  });

  it('rejects a symlink whatever it is called', () => {
    expect(isSkippedEntry({ name: 'latest', isSymbolicLink: () => true } as never)).toBe(true);
  });
});
