import express from 'express';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { AdapterRegistry } from '../../adapters/index.js';
import type { RuntimeAdapter } from '../../adapters/base.js';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * The vector index, end to end.
 *
 * A **deterministic stub embedder** stands in for a runtime: it hashes each word into a
 * fixed-width vector, so a document containing a query's word really does score higher than one
 * that does not. That is what makes these assertions about the pipeline rather than about the
 * numbers — chunking, batching, ordering, the stored blob, the scan and the ranking are all the
 * real implementations.
 *
 * The store is the real SQLite one, in an isolated config dir this suite owns, which is also what
 * exercises migration `0002_vector_index`.
 */

const DIMENSIONS = 8;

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

/** Every batch the stub was asked to embed, so a test can assert batching and skipping. */
const embedded: string[][] = [];

const stubAdapter = {
  type: 'ollama',
  endpoint: 'http://localhost:11434',
  connect: async () => true,
  disconnect: async () => undefined,
  isConnected: () => true,
  getStatus: async () => ({ type: 'ollama', connected: true, endpoint: 'http://localhost:11434', models: [] }),
  getModels: async () => [
    { id: 'stub-embed', name: 'Stub embedder', modality: 'text', status: 'unloaded', runtime: 'ollama' },
  ],
  loadModel: async () => true,
  unloadModel: async () => true,
  getSupportedModalities: () => ['text'],
  embedTexts: async (_modelId: string, texts: string[]) => {
    embedded.push(texts);
    return texts.map(embed);
  },
} as unknown as RuntimeAdapter;

let app: Express;
let outputsRoot: string;

/** Writes a file into the `lofiaistudio` source, creating parent directories. */
function seed(relativePath: string, content: string): string {
  const full = join(outputsRoot, relativePath);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
  return full;
}

const notes = 'the quick brown fox jumps over the lazy dog and keeps on running through the field';
const recipes = 'simmer the tomatoes with garlic and basil until the sauce thickens nicely';
const config = JSON.stringify({ model: 'gemma', temperature: 0.7, note: 'inference settings for chat' });

beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), 'lofi-vectors-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  outputsRoot = join(root, 'outputs');
  mkdirSync(outputsRoot, { recursive: true });

  const registry = new AdapterRegistry();
  registry.register(stubAdapter);

  app = express();
  app.use(express.json());
  app.use('/api/vectors', (await import('./vectors.js')).createVectorsRouter({ adapterRegistry: registry }));
});

afterAll(async () => {
  await cleanupIsolatedStore(process.env.LOFIAISTUDIO_CONFIG_DIR ?? '');
  rmSync(join(tmpdir(), 'lofi-vectors-test-'), { recursive: true, force: true });
});

beforeEach(() => {
  embedded.length = 0;
});

async function createCollection(overrides: Record<string, unknown> = {}) {
  return apiRequest(app)
    .post('/api/vectors/collections')
    .send({
      name: 'Notes',
      sourceId: 'lofiaistudio',
      path: 'docs',
      modelId: 'stub-embed',
      runtime: 'ollama',
      metric: 'cosine',
      chunkChars: 200,
      chunkOverlap: 20,
      ...overrides,
    });
}

/** Wait for a run to finish, since `index` answers 202 and reports through the row. */
async function indexAndWait(id: string, body: Record<string, unknown> = {}) {
  const started = await apiRequest(app).post(`/api/vectors/collections/${id}/index`).send(body);
  expect(started.status).toBe(202);

  for (let attempt = 0; attempt < 200; attempt += 1) {
    const res = await apiRequest(app).get(`/api/vectors/collections/${id}`).expect(200);
    if (res.body.data.status !== 'indexing') return res.body.data;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('The indexing run never finished');
}

describe('creating a collection', () => {
  it('refuses a name that is missing', async () => {
    const res = await createCollection({ name: '  ' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('name');
  });

  it('refuses an unknown storage source', async () => {
    const res = await createCollection({ sourceId: 'dropbox' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Unknown storage source');
  });

  it('refuses a path that escapes the source', async () => {
    const res = await createCollection({ path: '../../etc' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('outside the source');
  });

  it('refuses a runtime that cannot embed, which would make the collection unbuildable', async () => {
    const res = await createCollection({ runtime: 'comfyui' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('cannot produce embeddings');
  });

  it('refuses a chunk size outside the bounds, and an overlap as large as the chunk', async () => {
    expect((await createCollection({ chunkChars: 10 })).status).toBe(400);
    expect((await createCollection({ chunkChars: 999_999 })).status).toBe(400);
    expect((await createCollection({ chunkChars: 400, chunkOverlap: 400 })).status).toBe(400);
  });

  it('refuses an unknown metric', async () => {
    expect((await createCollection({ metric: 'manhattan' })).status).toBe(400);
  });

  it('creates a collection with zero dimensions, because none has been discovered yet', async () => {
    const res = await createCollection({ name: 'Created' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      name: 'Created',
      dimensions: 0,
      status: 'idle',
      chunks: 0,
      filesIndexed: 0,
      bytes: 0,
    });
  });
});

describe('indexing and searching', () => {
  it('indexes a folder, discovers the dimension, and answers a search with real scores', async () => {
    seed('docs/notes.txt', notes);
    seed('docs/recipes.txt', recipes);
    seed('docs/config.json', config);
    seed('docs/image.png', 'not text');

    const created = await createCollection();
    const id = created.body.data.id as string;

    const indexed = await indexAndWait(id);
    expect(indexed.status).toBe('idle');
    expect(indexed.dimensions).toBe(DIMENSIONS);
    // Three text-like files; the `.png` is not indexable.
    expect(indexed.filesIndexed).toBe(3);
    expect(indexed.chunks).toBeGreaterThanOrEqual(3);
    expect(indexed.bytes).toBeGreaterThan(0);
    expect(indexed.lastIndexedAt).toBeTruthy();

    const search = await apiRequest(app)
      .post(`/api/vectors/collections/${id}/query`)
      .send({ query: 'tomatoes garlic', k: 3 })
      .expect(200);

    const result = search.body.data;
    expect(result.metric).toBe('cosine');
    expect(result.scanned).toBe(indexed.chunks);
    expect(result.hits.length).toBeGreaterThan(0);
    // The recipe is the only document with those words in it.
    expect(result.hits[0].relativePath).toBe('docs/recipes.txt');
    expect(result.hits[0].text).toContain('tomatoes');
    expect(result.hits[0].score).toBeGreaterThan(result.hits[1]?.score ?? -1);
  });

  it('re-indexes incrementally: unchanged files are skipped and a touched one is not re-embedded', async () => {
    seed('incremental/notes.txt', notes);
    const created = await createCollection({ name: 'Incremental', path: 'incremental' });
    const id = created.body.data.id as string;
    await indexAndWait(id);

    // Nothing changed at all: no file is read, so no embedding call is made.
    embedded.length = 0;
    await indexAndWait(id);
    expect(embedded).toHaveLength(0);

    // Same bytes, new timestamps: the hash is recognised and the vectors are kept.
    const file = join(outputsRoot, 'incremental/notes.txt');
    const future = new Date(Date.now() + 60_000);
    utimesSync(file, future, future);

    embedded.length = 0;
    await indexAndWait(id);
    expect(embedded).toHaveLength(0);

    const after = await apiRequest(app).get(`/api/vectors/collections/${id}`).expect(200);
    expect(after.body.data.filesIndexed).toBe(1);

    // A real change is embedded again.
    seed('incremental/notes.txt', `${notes} and now something completely different about volcanoes`);
    embedded.length = 0;
    await indexAndWait(id);
    expect(embedded.flat().join(' ')).toContain('volcanoes');
  });

  it("replaces a file's chunks rather than accumulating them when it shrinks", async () => {
    seed('shrink/notes.txt', `${notes} ${notes} ${notes}`);
    const created = await createCollection({ name: 'Shrink', path: 'shrink', chunkChars: 200, chunkOverlap: 0 });
    const id = created.body.data.id as string;
    const first = await indexAndWait(id);

    seed('shrink/notes.txt', 'short');
    const second = await indexAndWait(id);

    expect(second.chunks).toBeLessThan(first.chunks);
    expect(second.chunks).toBe(1);
  });
});

describe('refusals and the file annotation', () => {
  it('refuses a query whose model no longer matches the collection', async () => {
    const created = await createCollection({ name: 'Mismatch', path: 'mismatch' });
    const id = created.body.data.id as string;

    // Give the collection a stored dimension the stub cannot produce.
    const { updateCollection } = await import('../../services/vectors/vectorRepository.js');
    updateCollection(id, { dimensions: 64, updatedAt: new Date().toISOString() });

    const res = await apiRequest(app).post(`/api/vectors/collections/${id}/query`).send({ query: 'anything' });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('64');
  });

  it('refuses an empty query, and 404s a collection that does not exist', async () => {
    const created = await createCollection({ name: 'Empty query' });
    const empty = await apiRequest(app)
      .post(`/api/vectors/collections/${created.body.data.id}/query`)
      .send({ query: '   ' });
    expect(empty.status).toBe(400);

    const missing = await apiRequest(app).post('/api/vectors/collections/nope/query').send({ query: 'x' });
    expect(missing.status).toBe(404);
  });

  it('reports which files are indexed, and marks a changed one stale', async () => {
    seed('docs/annotated.txt', notes);
    const created = await createCollection({ name: 'Annotated', path: 'docs' });
    await indexAndWait(created.body.data.id);

    const fresh = await apiRequest(app).get('/api/vectors/files?sourceId=lofiaistudio&path=docs').expect(200);
    const freshState = (fresh.body.data as Array<{ relativePath: string; stale: boolean }>).find(
      (entry) => entry.relativePath === 'docs/annotated.txt',
    );
    expect(freshState?.stale).toBe(false);

    // The file grows, so the indexed copy is out of date.
    seed('docs/annotated.txt', `${notes} plus a much longer tail that changes the size`);
    const after = await apiRequest(app).get('/api/vectors/files?sourceId=lofiaistudio&path=docs').expect(200);
    const staleState = (after.body.data as Array<{ relativePath: string; stale: boolean }>).find(
      (entry) => entry.relativePath === 'docs/annotated.txt',
    );
    expect(staleState?.stale).toBe(true);
  });

  it('refuses an unknown source on the file annotation', async () => {
    expect((await apiRequest(app).get('/api/vectors/files?sourceId=dropbox')).status).toBe(400);
  });
});

describe('deleting and listing', () => {
  it('cascades the chunks away with the collection', async () => {
    seed('docs/deletable.txt', notes);
    const created = await createCollection({ name: 'Deletable', path: 'docs' });
    const id = created.body.data.id as string;
    const indexed = await indexAndWait(id);
    expect(indexed.chunks).toBeGreaterThan(0);

    await apiRequest(app).delete(`/api/vectors/collections/${id}`).expect(200);

    const list = await apiRequest(app).get('/api/vectors/collections').expect(200);
    expect((list.body.data as Array<{ id: string }>).some((entry) => entry.id === id)).toBe(false);

    // The files endpoint no longer reports the file, which proves the chunks went with it.
    const files = await apiRequest(app).get('/api/vectors/files?sourceId=lofiaistudio&path=docs').expect(200);
    expect(
      (files.body.data as Array<{ relativePath: string }>).some((entry) => entry.relativePath === 'docs/deletable.txt'),
    ).toBe(false);
  });

  it('404s deleting and indexing a collection that does not exist', async () => {
    expect((await apiRequest(app).delete('/api/vectors/collections/nope')).status).toBe(404);
    expect((await apiRequest(app).post('/api/vectors/collections/nope/index').send({})).status).toBe(404);
  });

  it('lists only the models whose runtime can embed', async () => {
    const res = await apiRequest(app).get('/api/vectors/models').expect(200);
    expect(res.body.data).toEqual([{ modelId: 'stub-embed', name: 'Stub embedder', runtime: 'ollama' }]);
  });

  it('reports what a run would read', async () => {
    seed('docs/preview.txt', notes);
    const created = await createCollection({ name: 'Preview', path: 'docs' });
    const res = await apiRequest(app).get(`/api/vectors/collections/${created.body.data.id}/preview`).expect(200);

    expect(res.body.data.files).toBeGreaterThanOrEqual(1);
    expect(res.body.data.truncated).toBe(false);
  });
});
