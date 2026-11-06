import { mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { newId } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * Tests for the vector indexer.
 *
 * It was at 73/62 — the largest remaining gap in the server, and the one with the most
 * *rules* rather than code: the incremental skip, the hash-only refresh, the caps, the
 * dimension agreement, and the error rows a failed run leaves behind. `routes/api/vectors
 * .test.ts` covers the pipeline end to end; what it cannot reach is everything that needs a
 * deliberately broken input (a model that returns ragged vectors, a runtime that cannot
 * embed, a folder that is not there) or a specific file state, so those are driven here
 * against the real repository and a real temp source tree.
 *
 * The embedder is a deterministic stub — the same trick the route suite uses — because the
 * assertions are about *when* a file is embedded and *what* is stored, not about the
 * numbers. The store is the real SQLite one in a config dir this suite owns.
 *
 * Two caps are pinned with the real limits rather than by mocking `VECTOR_LIMITS`:
 * `maxFileBytes` needs one 1 MiB file, and `maxChunksPerCollection` needs a collection with
 * `chunkChars: 1` and a 50 kB file (the cap is checked before embedding, so nothing is
 * embedded). `maxFilesPerRun` is the one that costs 501 files; it is pinned anyway, because
 * a walk that stops silently is exactly the failure mode the counter exists to prevent.
 *
 * Three branches stay uncovered, each unreachable by construction rather than untested:
 *
 * - the `if (truncated) return` guard at the top of the walk — every place that sets
 *   `truncated` returns immediately, and each caller checks it before recursing, so no walk
 *   is ever entered with the flag already set;
 * - `if (!entry.isFile()) continue` — an entry that is neither a file nor a directory and is
 *   not a link. Windows cannot put a socket or a FIFO in a directory listing;
 * - `Float32Array.from(embeddings[index] ?? [])` — `agreedDimensions` has already required one
 *   vector per chunk, so the default cannot be reached.
 */

const DIMENSIONS = 4;

/** A tiny bag-of-words embedding: stable, order-independent and searchable. */
function embed(text: string): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0);
  for (const word of text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)) {
    let hash = 0;
    for (let index = 0; index < word.length; index += 1) {
      hash = (hash * 31 + word.charCodeAt(index)) % 1_000_003;
    }
    vector[hash % DIMENSIONS] += 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => value / norm);
}

/** Every batch the stub was asked to embed, so a test can assert what was skipped. */
let embedded: string[][];

/** A registry whose only adapter can embed. `overrides` shapes a broken one. */
function deps(overrides: Record<string, unknown> = {}) {
  const adapter = {
    type: 'ollama',
    endpoint: 'http://localhost:11434',
    isConnected: () => true,
    getSupportedModalities: () => ['text'],
    getModels: async () => [
      { id: 'stub-embed', name: 'Stub embedder', modality: 'text', status: 'loaded', runtime: 'ollama' },
    ],
    embedTexts: async (_modelId: string, texts: string[]) => {
      embedded.push(texts);
      return texts.map(embed);
    },
    ...overrides,
  };
  return {
    adapterRegistry: {
      get: (id: string) => (id === adapter.type ? adapter : undefined),
      getAll: () => [adapter],
    },
  } as never;
}

let indexer: typeof import('./vectorIndexer.js');
let repository: typeof import('./vectorRepository.js');
let storageSources: typeof import('../storageSources.js');
let outputsRoot: string;
let configRoot: string;

/** Writes a file under the browsable source root, creating parent directories. */
function seed(relativePath: string, content: string): string {
  const full = join(outputsRoot, relativePath);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
  return full;
}

/** A file as a folder listing measures it — the input `fileStatesFor` compares against. */
function onDisk(relativePath: string) {
  const stat = statSync(join(outputsRoot, relativePath));
  return { relativePath, size: stat.size, modifiedAt: stat.mtime.toISOString() };
}

/** Inserts a collection row pointed at a folder of the `lofiaistudio` source. */
function collection(name: string, path: string, overrides: Record<string, unknown> = {}) {
  return repository.insertCollection({
    id: newId(),
    name,
    sourceId: 'lofiaistudio',
    path,
    modelId: 'stub-embed',
    runtime: 'ollama',
    metric: 'cosine',
    chunkChars: 200,
    chunkOverlap: 20,
    now: new Date().toISOString(),
    ...overrides,
  } as never);
}

beforeAll(async () => {
  // Point the DB (and `paths.outputsDir()`) at a throwaway config dir *before* importing:
  // the store resolves its path at import time.
  configRoot = mkdtempSync(join(tmpdir(), 'lofi-vector-indexer-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = configRoot;
  outputsRoot = join(configRoot, 'outputs');
  mkdirSync(outputsRoot, { recursive: true });

  indexer = await import('./vectorIndexer.js');
  repository = await import('./vectorRepository.js');
  storageSources = await import('../storageSources.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(configRoot);
});

beforeEach(() => {
  embedded = [];
});

describe('listIndexableFiles', () => {
  it('refuses a source that does not exist', () => {
    // The traversal guard, shared with the Storage and Code routes.
    expect(indexer.listIndexableFiles('dropbox', '')).toBeUndefined();
    expect(indexer.listIndexableFiles('lofiaistudio', '../../etc')).toBeUndefined();
  });

  it('reports a source whose directory is missing as empty, not as an error', () => {
    // `exists: false` is a fact about the source, so there is nothing to walk.
    const elsewhere = mkdtempSync(join(tmpdir(), 'lofi-vector-indexer-missing-'));
    const previous = process.env.LOFIAISTUDIO_CONFIG_DIR;
    process.env.LOFIAISTUDIO_CONFIG_DIR = elsewhere;
    try {
      // `paths.ts` resolves per call, which is what makes this reachable at all.
      expect(storageSources.storageSource('lofiaistudio')?.exists).toBe(false);
      expect(indexer.listIndexableFiles('lofiaistudio', '')).toEqual({
        files: [],
        truncated: false,
        skippedByType: 0,
      });
    } finally {
      process.env.LOFIAISTUDIO_CONFIG_DIR = previous;
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it('reads a folder that is not there as empty', () => {
    // A stale collection path is not an error: the run reports nothing to read.
    expect(indexer.listIndexableFiles('lofiaistudio', 'no-such-folder')).toEqual({
      files: [],
      truncated: false,
      skippedByType: 0,
    });
  });

  it('walks nested folders, skips what the shared rules skip, and counts what it left out', () => {
    seed('walk/one.txt', 'first');
    seed('walk/nested/two.md', 'second');
    seed('walk/.hidden.txt', 'dotfile');
    seed('walk/node_modules/pkg/three.txt', 'vendored');
    seed('walk/photo.png', 'not text');
    seed('walk/data.json', '{"kept":true}');
    // A link is not followed: the walk must not escape the source or loop. A directory
    // junction is used rather than a file symlink because Windows only allows the latter
    // with elevation; `isSkippedEntry` treats both as links.
    symlinkSync(join(outputsRoot, 'walk', 'nested'), join(outputsRoot, 'walk', 'linked'), 'junction');

    const found = indexer.listIndexableFiles('lofiaistudio', 'walk');

    expect(found?.truncated).toBe(false);
    // Relative, forward-slashed, and only text/json.
    expect(found?.files.map((file) => file.relativePath).sort()).toEqual([
      'walk/data.json',
      'walk/nested/two.md',
      'walk/one.txt',
    ]);
    // The png was counted; the dotfile, the vendored tree and the symlink were not files
    // the walk ever considered.
    expect(found?.skippedByType).toBe(1);
    expect(found?.files[0]).toMatchObject({ size: expect.any(Number), modifiedAt: expect.any(String) });
  });

  it('stops and says so when the nesting bound is reached', () => {
    // `WALK_MAX_DEPTH` is 8; the walk starts at depth 1, so a tenth level trips it.
    const deep = ['deep', ...Array.from({ length: 10 }, (_, index) => `level${index}`)];
    seed(`${[...deep, 'buried.txt'].join('/')}`, 'too deep');

    const found = indexer.listIndexableFiles('lofiaistudio', 'deep');

    expect(found?.truncated).toBe(true);
    expect(found?.files).toEqual([]);
  });

  it('skips a file larger than the byte cap instead of truncating it', () => {
    seed('big/small.txt', 'fine');
    seed('big/huge.txt', 'x'.repeat(1024 * 1024 + 1));

    const found = indexer.listIndexableFiles('lofiaistudio', 'big');

    expect(found?.files.map((file) => file.relativePath)).toEqual(['big/small.txt']);
    // Counted as skipped by type, because from the run's point of view it was left out for
    // a reason about the file itself.
    expect(found?.skippedByType).toBe(1);
    expect(found?.truncated).toBe(false);
  });

  it('stops at the per-run file cap and reports the walk as truncated', () => {
    for (let index = 0; index < 501; index += 1) {
      seed(`many/file-${String(index).padStart(3, '0')}.txt`, `content ${index}`);
    }
    // A sibling folder after the one that tripped the cap: the walk is asked to descend
    // again and returns on its first line instead of starting over.
    seed('many/zz-after/deep.txt', 'never reached');

    const found = indexer.listIndexableFiles('lofiaistudio', 'many');

    expect(found?.truncated).toBe(true);
    expect(found?.files).toHaveLength(500);
  });
});

describe('indexCollection', () => {
  const notes = 'the quick brown fox jumps over the lazy dog and keeps on running through the field';

  it('refuses a collection that does not exist', async () => {
    await expect(indexer.indexCollection(deps(), 'nope')).rejects.toThrow('Unknown vector collection: nope');
  });

  it('records why a run could not start when the runtime is not registered', async () => {
    const record = collection('Unregistered', 'index/none');

    await expect(
      indexer.indexCollection({ adapterRegistry: { get: () => undefined, getAll: () => [] } } as never, record.id),
    ).rejects.toThrow('The ollama runtime is not registered');

    // The panel shows the reason rather than a run that never happened.
    const after = repository.getCollection(record.id);
    expect(after?.status).toBe('error');
    expect(after?.lastError).toContain('ollama runtime is not registered');
  });

  it('records why a run could not start when the runtime cannot embed', async () => {
    const record = collection('No embeddings', 'index/none');

    await expect(indexer.indexCollection(deps({ embedTexts: undefined }), record.id)).rejects.toThrow(
      'cannot produce embeddings',
    );

    expect(repository.getCollection(record.id)?.lastError).toContain('cannot produce embeddings');
  });

  it('refuses a collection whose source is not one of the browsable roots', async () => {
    const record = collection('Unknown source', '', { sourceId: 'dropbox' });

    await expect(indexer.indexCollection(deps(), record.id)).rejects.toThrow(
      'The dropbox source has no such folder: /',
    );

    expect(repository.getCollection(record.id)?.status).toBe('error');
  });

  it('treats a folder that is not there as a run over nothing', async () => {
    // A collection whose folder was moved or deleted is not an error: the run reports that
    // it found nothing, which is a fact the panel can show.
    const record = collection('Gone folder', 'index/vanished');

    const progress = await indexer.indexCollection(deps(), record.id);

    expect(progress).toMatchObject({ status: 'idle', filesTotal: 0, filesDone: 0, skipped: 0 });
    expect(repository.getCollection(record.id)?.status).toBe('idle');
  });

  it('indexes a folder and reports what it did', async () => {
    seed('index/basic/notes.txt', notes);
    seed('index/basic/recipe.txt', 'simmer the tomatoes with garlic until the sauce thickens');
    const record = collection('Basic', 'index/basic');

    const progress = await indexer.indexCollection(deps(), record.id);

    expect(progress).toMatchObject({
      collectionId: record.id,
      status: 'idle',
      filesTotal: 2,
      filesDone: 2,
      skipped: 0,
    });
    expect(progress.chunks).toBeGreaterThan(0);
    expect(progress.error).toBeUndefined();

    const after = repository.getCollection(record.id);
    expect(after).toMatchObject({ status: 'idle', dimensions: DIMENSIONS });
    expect(after?.lastIndexedAt).toEqual(expect.any(String));
    // The chunks are real rows with real vectors.
    expect(repository.chunkCount(record.id)).toBe(progress.chunks);
    expect(repository.listChunkRows(record.id, 10)[0]?.embedding).toBeInstanceOf(Float32Array);
  });

  it('skips a file whose size and time are unchanged, without reading or embedding it', async () => {
    seed('index/incremental/stable.txt', notes);
    const record = collection('Incremental', 'index/incremental');
    await indexer.indexCollection(deps(), record.id);
    embedded = [];

    const second = await indexer.indexCollection(deps(), record.id);

    expect(second).toMatchObject({ filesTotal: 1, filesDone: 1, skipped: 1 });
    // Nothing was embedded: the whole point of the comparison values.
    expect(embedded).toEqual([]);
  });

  it('refreshes a touched file from its content hash instead of re-embedding it', async () => {
    const path = seed('index/touched/notes.txt', notes);
    const record = collection('Touched', 'index/touched');
    await indexer.indexCollection(deps(), record.id);
    embedded = [];

    // Same bytes, new timestamps — what a `touch`, a copy or a checkout does.
    const later = new Date(Date.now() + 60_000);
    utimesSync(path, later, later);
    const second = await indexer.indexCollection(deps(), record.id);

    expect(second).toMatchObject({ skipped: 1, filesDone: 1 });
    expect(embedded).toEqual([]);

    // The stored comparison values moved with the file, so the next run skips on size+time
    // and does not even read it.
    const third = await indexer.indexCollection(deps(), record.id);
    expect(third).toMatchObject({ skipped: 1, filesDone: 1 });
    expect(embedded).toEqual([]);
    expect(repository.indexedFiles(record.id).get('index/touched/notes.txt')?.modifiedAt).toBe(later.toISOString());
  });

  it('replaces a changed file’s chunks in one go', async () => {
    const path = seed('index/changed/notes.txt', notes);
    const record = collection('Changed', 'index/changed');
    await indexer.indexCollection(deps(), record.id);
    const before = repository.chunkCount(record.id);
    embedded = [];

    writeFileSync(path, `${notes} and then a wholly different second paragraph arrives`);
    const second = await indexer.indexCollection(deps(), record.id);

    expect(second).toMatchObject({ filesTotal: 1, filesDone: 1, skipped: 0 });
    expect(embedded.flat().join(' ')).toContain('wholly different second paragraph');
    // The old rows went with it rather than piling up.
    expect(repository.chunkCount(record.id)).toBe(second.chunks);
    expect(before).toBeGreaterThan(0);
  });

  it('drops the chunks of a file that no longer has any text', async () => {
    const path = seed('index/emptied/notes.txt', notes);
    const record = collection('Emptied', 'index/emptied');
    await indexer.indexCollection(deps(), record.id);
    expect(repository.chunkCount(record.id)).toBeGreaterThan(0);
    embedded = [];

    // Whitespace only: there is nothing to chunk, so the file is emptied rather than kept.
    writeFileSync(path, '   \n\n  ');
    const second = await indexer.indexCollection(deps(), record.id);

    expect(second).toMatchObject({ filesTotal: 1, filesDone: 1, skipped: 0, chunks: 0 });
    expect(embedded).toEqual([]);
  });

  it('cannot actually re-index a single file — the walk target and the filter are the same value', async () => {
    // A **finding**, pinned rather than "fixed": `relativePath` is used both as the folder to
    // walk and as the equality test each walked file must pass. A file path cannot be walked
    // (`readdirSync` refuses it) and a folder path can never equal a file's relative path, so
    // the run is always over zero files. Nothing calls it either — both panel call sites send
    // `{ id }` — so the option is inert rather than wrong today. Teaching the walk to accept a
    // file is a behaviour change with its own review; the route's 202 and the panel's poll are
    // unaffected because the run still finishes.
    seed('index/single/one.txt', notes);
    seed('index/single/two.txt', 'a second document about tomatoes and basil');
    const record = collection('Single', 'index/single');
    await indexer.indexCollection(deps(), record.id);
    const stored = repository.indexedFiles(record.id);
    embedded = [];

    const named = await indexer.indexCollection(deps(), record.id, { relativePath: 'index/single/two.txt' });

    expect(named).toMatchObject({ filesTotal: 0, filesDone: 0, skipped: 0 });
    expect(embedded).toEqual([]);
    // Every stored file is exactly as it was, because nothing was in scope.
    expect(repository.indexedFiles(record.id)).toEqual(stored);
    // The run still completes, so the collection does not stay stuck on `indexing`.
    expect(repository.getCollection(record.id)?.status).toBe('idle');

    // The other way round: a *folder* path does walk (so the filter really runs), but the
    // walked paths are `folder/file`, which can never equal `folder` either.
    const byFolder = await indexer.indexCollection(deps(), record.id, { relativePath: 'index/single' });

    expect(byFolder).toMatchObject({ filesTotal: 0, filesDone: 0 });
    expect(embedded).toEqual([]);
  });

  it('refuses a run that would exceed the chunk cap, before embedding anything', async () => {
    // `chunkChars: 1` is the cheap way to a huge chunk count: the cap is checked before the
    // model is called, so the 50,001st chunk is never embedded.
    seed('index/capped/huge.txt', 'x'.repeat(50_001));
    const record = collection('Capped', 'index/capped', { chunkChars: 1, chunkOverlap: 0 });

    await expect(indexer.indexCollection(deps(), record.id)).rejects.toThrow('would exceed 50,000 chunks');

    expect(embedded).toEqual([]);
    expect(repository.getCollection(record.id)).toMatchObject({
      status: 'error',
      lastError: expect.stringContaining('would exceed 50,000 chunks'),
    });
  });

  it('refuses a model whose embeddings do not agree on a length', async () => {
    seed('index/ragged/notes.txt', `${notes} ${notes} ${notes}`);
    const record = collection('Ragged', 'index/ragged');
    let call = 0;
    const ragged = deps({
      embedTexts: async (_modelId: string, texts: string[]) => texts.map(() => (call++ === 0 ? [1, 2, 3, 4] : [1, 2])),
    });

    await expect(indexer.indexCollection(ragged, record.id)).rejects.toThrow('embeddings of differing lengths');

    expect(repository.getCollection(record.id)?.status).toBe('error');
  });

  it('refuses embeddings that do not match the dimensions the collection was built with', async () => {
    const path = seed('index/redim/notes.txt', notes);
    const record = collection('Redim', 'index/redim');
    await indexer.indexCollection(deps(), record.id);
    expect(repository.getCollection(record.id)?.dimensions).toBe(DIMENSIONS);

    // What happens when the user points the collection at a different model: the stored
    // vectors would be incomparable, so the run stops instead of mixing spaces.
    repository.updateCollection(record.id, { dimensions: 5, updatedAt: new Date().toISOString() });
    writeFileSync(path, `${notes} with a changed tail`);
    embedded = [];

    await expect(indexer.indexCollection(deps(), record.id)).rejects.toThrow('but this collection was built with 5');

    expect(repository.getCollection(record.id)?.status).toBe('error');
  });

  it('records a mid-run failure and re-throws it', async () => {
    seed('index/failing/notes.txt', notes);
    const record = collection('Failing', 'index/failing');
    const failing = deps({
      embedTexts: async () => {
        throw new Error('the embedding runtime went away');
      },
    });

    await expect(indexer.indexCollection(failing, record.id)).rejects.toThrow('the embedding runtime went away');

    expect(repository.getCollection(record.id)).toMatchObject({
      status: 'error',
      lastError: 'the embedding runtime went away',
    });
  });

  it('records a non-Error throw as its string form', async () => {
    seed('index/odd-failure/notes.txt', notes);
    const record = collection('Odd failure', 'index/odd-failure');
    const failing = deps({
      embedTexts: async () => {
        throw 'not an Error';
      },
    });

    await expect(indexer.indexCollection(failing, record.id)).rejects.toBe('not an Error');

    expect(repository.getCollection(record.id)?.lastError).toBe('not an Error');
  });
});

describe('queryCollection', () => {
  const notes = 'the quick brown fox jumps over the lazy dog near the river bank';
  const recipe = 'simmer the tomatoes with garlic and basil until the sauce thickens';

  /** A collection over one folder, indexed with the stub embedder. */
  async function indexed(name: string, folder: string, files: Record<string, string>) {
    for (const [file, content] of Object.entries(files)) {
      seed(`${folder}/${file}`, content);
    }
    const record = collection(name, folder);
    await indexer.indexCollection(deps(), record.id);
    return record;
  }

  it('refuses a collection that does not exist', async () => {
    await expect(indexer.queryCollection(deps(), 'nope', 'anything')).rejects.toThrow(
      'Unknown vector collection: nope',
    );
  });

  it('refuses an empty query', async () => {
    const record = await indexed('Empty query', 'query/empty', { 'notes.txt': notes });

    await expect(indexer.queryCollection(deps(), record.id, '   ')).rejects.toThrow('Enter something to search for.');
  });

  it('refuses a query longer than the cap', async () => {
    const record = await indexed('Long query', 'query/long', { 'notes.txt': notes });

    await expect(indexer.queryCollection(deps(), record.id, 'x'.repeat(2001))).rejects.toThrow(
      'A query may be at most 2000 characters.',
    );
  });

  it('refuses a runtime that cannot embed the query', async () => {
    const record = await indexed('No embedder', 'query/no-embedder', { 'notes.txt': notes });

    await expect(indexer.queryCollection(deps({ embedTexts: undefined }), record.id, 'fox')).rejects.toThrow(
      'cannot produce embeddings',
    );
  });

  it('refuses a model that returns no vector for the query', async () => {
    const record = await indexed('No vector', 'query/no-vector', { 'notes.txt': notes });
    const silent = deps({ embedTexts: async () => [] });

    await expect(indexer.queryCollection(silent, record.id, 'fox')).rejects.toThrow(
      'The model returned no embedding for this query.',
    );
  });

  it('refuses a query whose vector does not match the collection', async () => {
    const record = await indexed('Redim query', 'query/redim', { 'notes.txt': notes });
    // The model has changed since the collection was built, so the spaces do not compare.
    const wider = deps({
      embedTexts: async (_modelId: string, texts: string[]) => texts.map(() => [1, 2, 3, 4, 5, 6]),
    });

    await expect(indexer.queryCollection(wider, record.id, 'fox')).rejects.toThrow(
      'The model it was built with has changed.',
    );
  });

  it('ranks the chunks and says what the scan cost', async () => {
    const record = await indexed('Searchable', 'query/search', {
      'notes.txt': notes,
      'recipe.txt': recipe,
    });

    const result = await indexer.queryCollection(deps(), record.id, 'tomatoes garlic', 5);

    expect(result.collectionId).toBe(record.id);
    expect(result.metric).toBe('cosine');
    expect(result.scanned).toBe(repository.chunkCount(record.id));
    expect(result.tookMs).toBeGreaterThanOrEqual(0);
    // The matching document wins, and each hit carries where it came from.
    expect(result.hits[0]).toMatchObject({
      relativePath: 'query/search/recipe.txt',
      sourceId: 'lofiaistudio',
      chunkIndex: 0,
    });
    expect(result.hits[0]?.text).toContain('tomatoes');
    expect(result.hits[0]?.score).toBeGreaterThan(result.hits[result.hits.length - 1]?.score ?? 0);
  });

  it('returns no hits for a collection with nothing in it', async () => {
    const record = collection('Empty index', 'query/nothing');
    await indexer.indexCollection(deps(), record.id);

    const result = await indexer.queryCollection(deps(), record.id, 'fox');

    expect(result).toMatchObject({ scanned: 0, hits: [] });
  });
});

describe('fileStatesFor', () => {
  const notes = 'the quick brown fox jumps over the lazy dog near the river bank';

  it('reports each indexed file with its chunk count, and skips files with none', async () => {
    seed('states/docs/notes.txt', notes);
    seed('states/docs/other.txt', 'a second document about tomatoes and basil');
    const record = collection('States', 'states/docs');
    await indexer.indexCollection(deps(), record.id);

    const states = indexer.fileStatesFor('lofiaistudio', [
      // The listing's own measurement, exactly as the route reads it.
      onDisk('states/docs/notes.txt'),
      { relativePath: 'states/docs/never-indexed.txt', size: 5, modifiedAt: new Date().toISOString() },
    ]);

    expect(states).toHaveLength(1);
    expect(states[0]).toMatchObject({
      relativePath: 'states/docs/notes.txt',
      collectionIds: [record.id],
      chunks: 1,
      stale: false,
    });
  });

  it('marks a file whose bytes changed since it was indexed as stale', async () => {
    const path = seed('states/stale/notes.txt', notes);
    const record = collection('Stale', 'states/stale');
    await indexer.indexCollection(deps(), record.id);

    writeFileSync(path, `${notes} and a tail that changes the size`);

    const states = indexer.fileStatesFor('lofiaistudio', [onDisk('states/stale/notes.txt')]);

    expect(states[0]).toMatchObject({ collectionIds: [record.id], stale: true });
  });

  it('answers nothing for an empty listing', () => {
    expect(indexer.fileStatesFor('lofiaistudio', [])).toEqual([]);
  });
});

describe('embeddingModels', () => {
  /** A registry in the shape `AdapterRegistry` exposes. */
  function registry(adapters: unknown[]) {
    return { getAll: () => adapters } as never;
  }

  /** An adapter that lists models; `embedTexts` is optional. */
  function candidate(type: string, models: unknown[], canEmbed = true) {
    return {
      type,
      getModels: async () => models,
      ...(canEmbed ? { embedTexts: async () => [] } : {}),
    };
  }

  it('lists an installed transformers.js encoder, which needs no server running', async () => {
    // The F7 case: an encoder dropped in `models/embeddings` must appear in the vector
    // picker. This drives the real adapter (no pipeline is built: `embeddingModels` only
    // lists), so the derivation in `asEmbedCapable` and the `modality === 'text'` filter
    // are both exercised against the production code rather than a shape-alike.
    const { TransformersAudioAdapter } = await import('../../adapters/transformers.js');
    const root = mkdtempSync(join(tmpdir(), 'lofiai-vector-embed-'));
    const audioDir = join(root, 'audio');
    const embeddingsDir = join(root, 'embeddings');
    const encoderDir = join(embeddingsDir, 'all-MiniLM-L6-v2');
    mkdirSync(join(encoderDir, 'onnx'), { recursive: true });
    writeFileSync(
      join(encoderDir, 'config.json'),
      JSON.stringify({ architectures: ['BertModel'], model_type: 'bert' }),
    );
    writeFileSync(join(encoderDir, 'onnx', 'model.onnx'), 'onnx');

    try {
      const models = await indexer.embeddingModels(registry([new TransformersAudioAdapter(audioDir, embeddingsDir)]));

      expect(models).toEqual([{ modelId: 'all-MiniLM-L6-v2', name: 'all-MiniLM-L6-v2', runtime: 'transformers' }]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('lists only the text models of the runtimes that can embed', async () => {
    const models = await indexer.embeddingModels(
      registry([
        candidate('ollama', [
          { id: 'nomic-embed', name: 'Nomic Embed', modality: 'text' },
          { id: 'llava', name: 'LLaVA', modality: 'image' },
        ]),
        // A runtime without `embedTexts` contributes nothing rather than failing later.
        candidate('comfyui', [{ id: 'sd', name: 'Stable Diffusion', modality: 'image' }], false),
        candidate('llama-cpp', [{ id: 'bge-small', name: 'BGE Small', modality: 'text' }]),
      ]),
    );

    expect(models).toEqual([
      { modelId: 'nomic-embed', name: 'Nomic Embed', runtime: 'ollama' },
      { modelId: 'bge-small', name: 'BGE Small', runtime: 'llama-cpp' },
    ]);
  });

  it('leaves a runtime’s own chat models out, and keeps its embedders', async () => {
    // `llama-cpp` reads each GGUF's architecture, so it can say which files are encoders. Before this the
    // picker listed every text model in the folder — including a 9B chat model, which cannot embed at all.
    const models = await indexer.embeddingModels(
      registry([
        candidate('llama-cpp', [
          { id: 'Qwen3.5-9b.gguf', name: 'Qwen3.5-9b', modality: 'text', type: 'chat' },
          { id: 'embeddinggemma-2-Q8_0.gguf', name: 'embeddinggemma-2-Q8_0', modality: 'text', type: 'embedding' },
        ]),
        // A runtime that does not classify reports no `type`, and keeps being listed as before.
        candidate('ollama', [{ id: 'nomic-embed-text', name: 'Nomic Embed Text', modality: 'text' }]),
      ]),
    );

    expect(models).toEqual([
      { modelId: 'embeddinggemma-2-Q8_0.gguf', name: 'embeddinggemma-2-Q8_0', runtime: 'llama-cpp' },
      { modelId: 'nomic-embed-text', name: 'Nomic Embed Text', runtime: 'ollama' },
    ]);
  });

  it('keeps the other runtimes when one cannot list its models', async () => {
    const broken = {
      type: 'lmstudio',
      embedTexts: async () => [],
      getModels: async () => {
        throw new Error('the server is not running');
      },
    };
    // A second one that fails without an Error, so the log line has to stringify it.
    const odd = {
      type: 'vllm',
      embedTexts: async () => [],
      getModels: async () => {
        throw 'socket closed';
      },
    };

    const models = await indexer.embeddingModels(
      registry([broken, odd, candidate('ollama', [{ id: 'nomic-embed', name: 'Nomic Embed', modality: 'text' }])]),
    );

    // One adapter that cannot answer must not hide the others'.
    expect(models).toEqual([{ modelId: 'nomic-embed', name: 'Nomic Embed', runtime: 'ollama' }]);
  });

  it('answers nothing when no runtime can embed', async () => {
    await expect(indexer.embeddingModels(registry([]))).resolves.toEqual([]);
  });
});
