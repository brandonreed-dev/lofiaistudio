import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VectorSearchHit } from '@lofiaistudio/shared';
import { buildRagContext, formatRagContext } from './chatRag.js';

const { repository, indexer } = vi.hoisted(() => ({
  repository: { getCollection: vi.fn() },
  indexer: { queryCollection: vi.fn() },
}));

vi.mock('./vectors/vectorRepository.js', () => repository);
vi.mock('./vectors/vectorIndexer.js', () => indexer);

function hit(overrides: Partial<VectorSearchHit> = {}): VectorSearchHit {
  return {
    text: 'The blue button deploys the build.',
    score: 0.91,
    sourceId: 'lofiaistudio',
    relativePath: 'notes/spec.md',
    chunkIndex: 0,
    ...overrides,
  };
}

describe('chatRag', () => {
  beforeEach(() => {
    repository.getCollection.mockReset();
    indexer.queryCollection.mockReset();
  });

  it('retrieves from every selected collection and labels the excerpts', async () => {
    repository.getCollection.mockReturnValue({ name: 'Release notes', chunks: 4 });
    indexer.queryCollection.mockResolvedValue({ hits: [hit()] });

    const context = await buildRagContext({} as never, ['c1'], 'How do I deploy?');

    expect(indexer.queryCollection).toHaveBeenCalledWith({ adapterRegistry: {} }, 'c1', 'How do I deploy?', 5);
    expect(context).toContain('<excerpt collection="Release notes" path="notes/spec.md">');
    expect(context).toContain('The blue button deploys the build.');
  });

  it('skips an empty collection and a failed search without failing the turn', async () => {
    repository.getCollection
      .mockReturnValueOnce({ name: 'Empty', chunks: 0 })
      .mockReturnValueOnce({ name: 'Broken', chunks: 2 });
    indexer.queryCollection.mockRejectedValue(new Error('model offline'));

    expect(await buildRagContext({} as never, ['empty', 'broken'], 'question')).toBe('');
  });

  it('dedupes chunks and reports excerpts omitted for length', () => {
    const context = formatRagContext([
      { collectionName: 'A', hit: hit({ chunkIndex: 1, text: 'x'.repeat(4000) }) },
      { collectionName: 'A', hit: hit({ chunkIndex: 2, text: 'y'.repeat(4000) }) },
    ]);

    expect(context).toContain('1 more excerpts omitted for length');
  });
});
