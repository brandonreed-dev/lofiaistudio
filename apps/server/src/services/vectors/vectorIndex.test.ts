import { describe, expect, it } from 'vitest';
import {
  agreedDimensions,
  blobToVector,
  chunkText,
  contentHash,
  cosineSimilarity,
  innerProduct,
  isBetter,
  l2Distance,
  metricValue,
  topK,
  vectorToBlob,
} from './vectorIndex';

/**
 * The index's pure rules.
 *
 * Two of these are easy to get subtly wrong and both are pinned here: a chunk boundary
 * that loses text, and a metric whose "better" direction is backwards (an L2 *distance*
 * sorts ascending; a similarity sorts descending).
 */

describe('chunkText', () => {
  it('returns nothing for empty or whitespace-only text', () => {
    expect(chunkText('', { chunkChars: 100, overlap: 10 })).toEqual([]);
    expect(chunkText('   \n\t ', { chunkChars: 100, overlap: 10 })).toEqual([]);
  });

  it('returns one chunk when the text fits', () => {
    expect(chunkText('short note', { chunkChars: 100, overlap: 10 })).toEqual(['short note']);
  });

  it('normalises CRLF and trims the whole document', () => {
    expect(chunkText('  a\r\nb  ', { chunkChars: 100, overlap: 0 })).toEqual(['a\nb']);
  });

  it('splits long text into chunks no longer than the window', () => {
    const text = 'a'.repeat(50) + ' ' + 'b'.repeat(50) + ' ' + 'c'.repeat(50);
    const chunks = chunkText(text, { chunkChars: 60, overlap: 10 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(60);
  });

  it('never loses text: every word of the input appears in some chunk', () => {
    const words = Array.from({ length: 200 }, (_, index) => `word${index}`);
    const chunks = chunkText(words.join(' '), { chunkChars: 200, overlap: 40 });

    for (const word of words) {
      expect(chunks.some((chunk) => chunk.includes(word))).toBe(true);
    }
  });

  it('prefers a paragraph break near the end of the window', () => {
    const first = 'x'.repeat(70);
    const second = 'y'.repeat(70);
    const chunks = chunkText(`${first}\n\n${second}`, { chunkChars: 100, overlap: 0 });

    expect(chunks[0]).toBe(first);
  });

  it('cuts at the window length when there is no boundary at all', () => {
    const chunks = chunkText('z'.repeat(250), { chunkChars: 100, overlap: 0 });
    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toHaveLength(100);
  });

  it('terminates when the overlap is as large as the chunk', () => {
    const chunks = chunkText('q'.repeat(300), { chunkChars: 50, overlap: 50 });
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.length).toBeLessThan(20);
  });
});

describe('contentHash', () => {
  it('is deterministic and sensitive to content', () => {
    expect(contentHash('same')).toBe(contentHash('same'));
    expect(contentHash('same')).not.toBe(contentHash('other'));
  });
});

describe('the three metrics', () => {
  const a = new Float32Array([1, 0, 0]);
  const b = new Float32Array([1, 0, 0]);
  const orthogonal = new Float32Array([0, 1, 0]);

  it('cosine is 1 for identical and 0 for orthogonal vectors', () => {
    expect(cosineSimilarity(a, b)).toBeCloseTo(1);
    expect(cosineSimilarity(a, orthogonal)).toBeCloseTo(0);
  });

  it('cosine answers 0 rather than NaN for a zero vector', () => {
    expect(cosineSimilarity(a, new Float32Array([0, 0, 0]))).toBe(0);
  });

  it('l2 is 0 for identical vectors and grows with distance', () => {
    expect(l2Distance(a, b)).toBe(0);
    expect(l2Distance(a, new Float32Array([2, 0, 0]))).toBeCloseTo(1);
  });

  it('inner product is the unnormalised dot product', () => {
    expect(innerProduct(new Float32Array([2, 0]), new Float32Array([3, 0]))).toBe(6);
  });

  it('metricValue dispatches to the metric the collection was built with', () => {
    expect(metricValue('cosine', a, b)).toBeCloseTo(1);
    expect(metricValue('l2', a, b)).toBe(0);
    expect(metricValue('inner', a, b)).toBeCloseTo(1);
  });
});

describe('isBetter', () => {
  it('treats a smaller value as better for a distance', () => {
    expect(isBetter('l2', 1, 2)).toBe(true);
    expect(isBetter('l2', 3, 2)).toBe(false);
  });

  it('treats a larger value as better for a similarity', () => {
    expect(isBetter('cosine', 0.9, 0.5)).toBe(true);
    expect(isBetter('inner', 5, 9)).toBe(false);
  });
});

describe('topK', () => {
  const rows = [
    { id: 'near', embedding: new Float32Array([1, 0, 0]) },
    { id: 'far', embedding: new Float32Array([0, 1, 0]) },
    { id: 'mid', embedding: new Float32Array([0.7, 0.7, 0]) },
  ];
  const query = new Float32Array([1, 0, 0]);

  it('ranks similarities descending', () => {
    expect(topK(query, rows, 'cosine', 3).map((entry) => entry.row.id)).toEqual(['near', 'mid', 'far']);
  });

  it('ranks distances ascending, which is the opposite direction', () => {
    expect(topK(query, rows, 'l2', 3).map((entry) => entry.row.id)).toEqual(['near', 'mid', 'far']);
  });

  it('honours k', () => {
    expect(topK(query, rows, 'cosine', 1)).toHaveLength(1);
    expect(topK(query, rows, 'cosine', 0)).toHaveLength(0);
  });

  it('skips a row whose dimensions differ, rather than comparing unrelated spaces', () => {
    const mixed = [...rows, { id: 'wrong-dim', embedding: new Float32Array([1, 0]) }];
    expect(topK(query, mixed, 'cosine', 10).map((entry) => entry.row.id)).not.toContain('wrong-dim');
  });

  it('answers an empty list for no rows', () => {
    expect(topK(query, [], 'cosine', 5)).toEqual([]);
  });
});

describe('vector blobs', () => {
  it('round-trips a vector through the stored bytes', () => {
    const vector = new Float32Array([0.25, -1.5, 3]);
    expect(Array.from(blobToVector(vectorToBlob(vector), 3))).toEqual([0.25, -1.5, 3]);
  });

  it('yields a short vector for a truncated blob, which topK then skips', () => {
    const vector = new Float32Array([1, 2, 3, 4]);
    const restored = blobToVector(vectorToBlob(vector).subarray(0, 4), 4);

    expect(restored.length).toBe(1);
    expect(topK(new Float32Array([1, 2, 3, 4]), [{ embedding: restored }], 'cosine', 1)).toEqual([]);
  });
});

describe('agreedDimensions', () => {
  it('reports the shared length', () => {
    expect(
      agreedDimensions([
        [1, 2, 3],
        [4, 5, 6],
      ]),
    ).toBe(3);
  });

  it('refuses a list whose embeddings disagree, and an empty one', () => {
    expect(
      agreedDimensions([
        [1, 2],
        [1, 2, 3],
      ]),
    ).toBeNull();
    expect(agreedDimensions([])).toBeNull();
    expect(agreedDimensions([[]])).toBeNull();
  });
});
