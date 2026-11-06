import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * The vector index's storage — the only module that knows the shape of
 * `vector_collections` / `vector_chunks` (migration `0002_vector_index`).
 *
 * Everything above it works in the shared `VectorCollection` type, so what matters here is the
 * behaviour that type cannot express:
 *
 * - a collection's **totals** are derived from its chunks, not stored twice;
 * - a file's chunks are **replaced in one transaction**, so a shorter re-index cannot leave the
 *   surplus rows behind to poison every search;
 * - `touchFileChunks` refreshes the comparison values **without** re-embedding, which is what
 *   makes a `git checkout` cost nothing;
 * - deleting a collection deletes its chunks (the cascade is code, not a schema constraint).
 *
 * This suite runs against the real store, because the SQL is the thing under test.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-vector-repo-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

let repo: typeof import('./vectorRepository.js');

const NOW = '2026-11-06T12:00:00.000Z';

/** A collection row with the fields the tests vary. */
function insertCollection(id: string, overrides: Record<string, unknown> = {}) {
  return repo.insertCollection({
    id,
    name: 'Docs',
    sourceId: 'lofiaistudio',
    path: 'docs',
    modelId: 'all-MiniLM-L6-v2',
    runtime: 'transformers',
    metric: 'cosine',
    chunkChars: 1_000,
    chunkOverlap: 100,
    now: NOW,
    ...overrides,
  });
}

/** `n` chunks of a fixed dimension, as the indexer would produce them. */
function chunks(n: number, dim = 3): { text: string; embedding: Float32Array }[] {
  return Array.from({ length: n }, (_, index) => ({
    text: `chunk ${index}`,
    // A `Float32Array`, not a plain array: the store binds its buffer directly, so anything else
    // would be written as an empty blob (which is exactly what this suite caught).
    embedding: Float32Array.from(Array.from({ length: dim }, () => index / 10)),
  }));
}

beforeAll(async () => {
  repo = await import('./vectorRepository.js');
  // The tables come from the migration the store applies on open; one row proves it exists.
  expect(repo.listCollections()).toEqual([]);
});

beforeEach(() => {
  for (const collection of repo.listCollections()) repo.deleteCollection(collection.id);
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

describe('collections', () => {
  it('inserts a collection idle, with zero dimensions until a run discovers them', () => {
    const created = insertCollection('col-1');

    expect(created).toMatchObject({ id: 'col-1', status: 'idle', dimensions: 0, metric: 'cosine' });
    expect(repo.getCollection('col-1')).toMatchObject({ name: 'Docs', chunkChars: 1_000 });
    expect(repo.getCollection('absent')).toBeUndefined();
  });

  it('patches only the named columns', () => {
    insertCollection('col-2');

    repo.updateCollection('col-2', { status: 'indexing', updatedAt: NOW });

    // The name and the chunking survive a status write — the reason the patch is explicit.
    expect(repo.getCollection('col-2')).toMatchObject({ status: 'indexing', name: 'Docs', chunkChars: 1_000 });
  });

  it('clears a stored error with an explicit null', () => {
    insertCollection('col-3');
    repo.updateCollection('col-3', { status: 'error', lastError: 'boom', updatedAt: NOW });

    repo.updateCollection('col-3', { status: 'idle', lastError: null, updatedAt: NOW });

    expect(repo.getCollection('col-3')).toMatchObject({ status: 'idle' });
    expect(repo.getCollection('col-3')?.lastError).toBeUndefined();
  });

  it('reports totals derived from the chunks, not from stored counters', () => {
    insertCollection('col-4');
    repo.replaceFileChunks({
      collectionId: 'col-4',
      sourceId: 'lofiaistudio',
      relativePath: 'a.md',
      size: 120,
      modifiedAt: NOW,
      contentHash: 'hash-a',
      chunks: chunks(3),
    });

    expect(repo.chunkCount('col-4')).toBe(3);
    expect(repo.collectionStats('col-4')).toMatchObject({ chunks: 3, filesIndexed: 1 });
  });
});

describe('chunks', () => {
  /** Writes one file's chunks into `col-1`. */
  function indexFile(relativePath: string, chunkCount: number, overrides: Record<string, unknown> = {}) {
    repo.replaceFileChunks({
      collectionId: 'col-1',
      sourceId: 'lofiaistudio',
      relativePath,
      size: 120,
      modifiedAt: NOW,
      contentHash: `hash-${relativePath}`,
      chunks: chunks(chunkCount),
      ...overrides,
    });
  }

  it('replaces a file rather than accumulating, so a shorter re-index leaves nothing stale', () => {
    insertCollection('col-1');
    indexFile('a.md', 4);
    expect(repo.chunkCount('col-1')).toBe(4);

    indexFile('a.md', 2);

    // The two surplus rows are gone: their text must not stay searchable.
    expect(repo.chunkCount('col-1')).toBe(2);
    expect(repo.listChunkRows('col-1', 10).map((row) => row.text)).toEqual(['chunk 0', 'chunk 1']);
  });

  it('keeps each file’s chunks separate inside one collection', () => {
    insertCollection('col-1');
    indexFile('a.md', 2);
    indexFile('b.md', 3);

    expect(repo.chunkCount('col-1')).toBe(5);
    expect(repo.collectionStats('col-1')).toMatchObject({ chunks: 5, filesIndexed: 2 });
  });

  it('round-trips an embedding through its Float32 blob', () => {
    insertCollection('col-1');
    indexFile('a.md', 1, { chunks: [{ text: 'only', embedding: Float32Array.from([0.25, -0.5, 1]) }] });

    const [row] = repo.listChunkRows('col-1', 1);

    // The vector comes back as the Float32Array the search scan consumes, not as the array the
    // caller wrote — the round trip through the blob is the thing being pinned.
    expect(Array.from(row!.embedding)).toEqual([0.25, -0.5, 1]);
    expect(row?.relativePath).toBe('a.md');
  });

  it('refreshes a touched file’s size and time without re-embedding it', () => {
    insertCollection('col-1');
    indexFile('a.md', 2);

    repo.touchFileChunks('col-1', 'lofiaistudio', 'a.md', 999, '2027-01-01T00:00:00.000Z');

    const recorded = repo.indexedFiles('col-1').get('a.md');
    expect(recorded).toMatchObject({ size: 999, modifiedAt: '2027-01-01T00:00:00.000Z' });
    // The hash is untouched, which is what tells the next run the bytes did not change.
    expect(recorded?.contentHash).toBe('hash-a.md');
    expect(repo.chunkCount('col-1')).toBe(2);
  });

  it('forgets one file’s chunks on request', () => {
    insertCollection('col-1');
    indexFile('a.md', 2);
    indexFile('b.md', 1);

    repo.deleteFileChunks('col-1', 'lofiaistudio', 'a.md');

    expect(repo.chunkCount('col-1')).toBe(1);
    expect(repo.indexedFiles('col-1').has('a.md')).toBe(false);
  });

  it('reports each file’s state for a folder, in one read', () => {
    insertCollection('col-1');
    indexFile('a.md', 2);
    indexFile('b.md', 1);

    const states = repo.fileStatesForPaths('lofiaistudio', ['a.md', 'b.md', 'never-indexed.md']);

    expect(states.get('a.md')?.[0]).toMatchObject({ collectionId: 'col-1', chunks: 2 });
    expect(states.get('b.md')?.[0]).toMatchObject({ chunks: 1 });
    // A file the collection does not hold is simply absent — the caller draws no badge for it.
    expect(states.has('never-indexed.md')).toBe(false);
    // …and an empty folder costs no query.
    expect(repo.fileStatesForPaths('lofiaistudio', []).size).toBe(0);
  });

  it('deletes a collection’s chunks with it', () => {
    insertCollection('col-del');
    repo.replaceFileChunks({
      collectionId: 'col-del',
      sourceId: 'lofiaistudio',
      relativePath: 'a.md',
      size: 1,
      modifiedAt: NOW,
      contentHash: 'h',
      chunks: chunks(3),
    });

    repo.deleteCollection('col-del');

    expect(repo.getCollection('col-del')).toBeUndefined();
    expect(repo.chunkCount('col-del')).toBe(0);
  });

  it('builds a search hit from a stored row without inventing a score', () => {
    insertCollection('col-1');
    indexFile('a.md', 1);

    const [row] = repo.listChunkRows('col-1', 1);
    const hit = repo.toSearchHit(row!, 'lofiaistudio', 0.42);

    expect(hit).toMatchObject({ text: 'chunk 0', score: 0.42, relativePath: 'a.md', chunkIndex: 0 });
  });
});
