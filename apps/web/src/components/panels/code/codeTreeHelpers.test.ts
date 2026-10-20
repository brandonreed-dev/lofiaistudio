import { describe, expect, it } from 'vitest';
import type { CodeTreeEntry } from '@lofiaistudio/shared';
import {
  filterTree,
  findEntry,
  flattenFiles,
  isEditable,
  isInside,
  parentDir,
  replaceDirChildren,
  treeStats,
} from './codeTreeHelpers';

/**
 * The explorer's rules, tested as data.
 *
 * `filterTree` and `replaceDirChildren` are the two that matter: the first decides
 * what a search shows (and whether a match inside a collapsed folder is visible at
 * all), the second is how a single-folder refresh is folded back into the tree without
 * discarding the rest of it.
 */

function file(path: string, size = 10): CodeTreeEntry {
  const name = path.split('/').pop() ?? path;
  const dot = name.lastIndexOf('.');
  const ext = dot < 0 ? '' : name.slice(dot);
  return {
    name,
    path,
    type: 'file',
    category: ext === '.json' ? 'json' : ext === '.png' ? 'image' : 'text',
    size,
  };
}

function dir(path: string, children: CodeTreeEntry[]): CodeTreeEntry {
  return { name: path.split('/').pop() ?? path, path, type: 'dir', category: 'other', children };
}

const TREE: CodeTreeEntry[] = [
  dir('images', [file('images/shot.png'), file('images/other.png')]),
  dir('nested', [dir('nested/deep', [file('nested/deep/file.txt')])]),
  file('notes.md'),
  file('data.json'),
];

describe('findEntry', () => {
  it('finds a file at any depth by its workspace path', () => {
    expect(findEntry(TREE, 'nested/deep/file.txt')?.name).toBe('file.txt');
    expect(findEntry(TREE, 'notes.md')?.type).toBe('file');
  });

  it('returns null for a path the tree does not hold', () => {
    expect(findEntry(TREE, 'gone.txt')).toBeNull();
  });
});

describe('parentDir / isInside', () => {
  it('splits a workspace path into its directory', () => {
    expect(parentDir('a/b/c.txt')).toBe('a/b');
    expect(parentDir('c.txt')).toBe('');
  });

  it('treats the root as containing everything', () => {
    expect(isInside('', 'anything/at/all.txt')).toBe(true);
    expect(isInside('a', 'a/b.txt')).toBe(true);
    expect(isInside('a', 'ab/b.txt')).toBe(false);
  });
});

describe('filterTree', () => {
  it('returns the tree unchanged for an empty query', () => {
    expect(filterTree(TREE, '   ')).toBe(TREE);
  });

  it('keeps a matching file and the folders that lead to it', () => {
    const filtered = filterTree(TREE, 'file.txt');

    expect(filtered.map((entry) => entry.name)).toEqual(['nested']);
    expect(filtered[0]?.children?.[0]?.children?.[0]?.name).toBe('file.txt');
  });

  it('keeps a matching folder whole, rather than showing it empty', () => {
    const filtered = filterTree(TREE, 'images');

    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.children?.map((entry) => entry.name)).toEqual(['shot.png', 'other.png']);
  });

  it('matches on the path as well as the name, case-insensitively', () => {
    expect(filterTree(TREE, 'NESTED/DEEP').map((entry) => entry.name)).toEqual(['nested']);
    expect(filterTree(TREE, 'notes')).toHaveLength(1);
  });

  it('drops everything when nothing matches', () => {
    expect(filterTree(TREE, 'nothing-like-this')).toEqual([]);
  });
});

describe('replaceDirChildren', () => {
  it('replaces the children of the named directory only', () => {
    const next = replaceDirChildren(TREE, 'images', [file('images/fresh.png')]);

    expect(next[0]?.children?.map((entry) => entry.name)).toEqual(['fresh.png']);
    // The rest of the tree is untouched.
    expect(next[1]).toBe(TREE[1]);
    expect(next[2]).toBe(TREE[2]);
  });

  it('replaces the root listing when asked for the root', () => {
    expect(replaceDirChildren(TREE, '', [file('only.md')])).toHaveLength(1);
  });

  it('leaves the tree alone when the directory is not in it', () => {
    const next = replaceDirChildren(TREE, 'ghost', [file('ghost/x.txt')]);

    expect(next).toEqual(TREE);
  });
});

describe('treeStats', () => {
  it('counts files, folders and the bytes the server reported', () => {
    expect(treeStats(TREE)).toEqual({ files: 5, dirs: 3, bytes: 50 });
  });

  it('counts nothing for an empty tree', () => {
    expect(treeStats([])).toEqual({ files: 0, dirs: 0, bytes: 0 });
  });
});

describe('flattenFiles / isEditable', () => {
  it('lists every file at any depth', () => {
    expect(flattenFiles(TREE).map((entry) => entry.path)).toEqual([
      'images/shot.png',
      'images/other.png',
      'nested/deep/file.txt',
      'notes.md',
      'data.json',
    ]);
  });

  it('opens text and json in the editor, and nothing else', () => {
    expect(isEditable(file('a.ts'))).toBe(true);
    expect(isEditable(file('a.json'))).toBe(true);
    expect(isEditable(file('a.png'))).toBe(false);
    expect(isEditable(dir('a', []))).toBe(false);
  });
});
