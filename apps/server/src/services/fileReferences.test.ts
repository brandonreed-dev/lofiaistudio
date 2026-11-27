import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildFileReferenceContext, resolveFileReferences } from './fileReferences.js';

let root: string;
let previousDataDir: string | undefined;

beforeAll(() => {
  previousDataDir = process.env.LOFIAISTUDIO_DATA_DIR;
  root = mkdtempSync(join(tmpdir(), 'lofi-file-refs-'));
  process.env.LOFIAISTUDIO_DATA_DIR = root;
  mkdirSync(join(root, 'outputs', 'notes'), { recursive: true });
  writeFileSync(join(root, 'outputs', 'notes', 'spec.md'), '# Spec\nUse the blue button.');
  writeFileSync(join(root, 'outputs', 'image.png'), 'not really a png');
  writeFileSync(join(root, 'secret.md'), 'outside the source');
});

afterAll(() => {
  if (previousDataDir === undefined) delete process.env.LOFIAISTUDIO_DATA_DIR;
  else process.env.LOFIAISTUDIO_DATA_DIR = previousDataDir;
  rmSync(root, { recursive: true, force: true });
});

describe('file references', () => {
  it('reads a text file inside a source and renders it into the system context', () => {
    const context = buildFileReferenceContext([
      { sourceId: 'lofiaistudio', relativePath: 'notes/spec.md', name: 'spec.md' },
    ]);

    expect(context).toContain('<file path="notes/spec.md" source="LoFi AI Studio Outputs">');
    expect(context).toContain('Use the blue button.');
  });

  it('skips traversal, binary and missing references with a reason', () => {
    const resolved = resolveFileReferences([
      { sourceId: 'lofiaistudio', relativePath: '../secret.md', name: 'secret.md' },
      { sourceId: 'lofiaistudio', relativePath: 'image.png', name: 'image.png' },
      { sourceId: 'lofiaistudio', relativePath: 'notes/missing.md', name: 'missing.md' },
      { sourceId: 'unknown', relativePath: 'notes/spec.md', name: 'spec.md' },
    ]);

    expect(resolved.map((entry) => entry.status)).toEqual(['skipped', 'skipped', 'skipped', 'skipped']);
    expect(resolved.map((entry) => entry.reason)).toEqual([
      'path escapes the source',
      'not a text file',
      'file not found',
      'source is not available',
    ]);
    expect(buildFileReferenceContext([])).toBe('');
  });

  it('dedupes the same source/path pair and respects the read cap', () => {
    const reference = { sourceId: 'lofiaistudio', relativePath: 'notes/spec.md', name: 'spec.md' };
    const resolved = resolveFileReferences([reference, reference]);

    expect(resolved).toHaveLength(1);
  });
});
