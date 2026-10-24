import { createHash } from 'node:crypto';
import type { VectorMetric } from '@lofiaistudio/shared';

/**
 * The vector index's pure half: chunking, hashing, the three distance functions, and a
 * brute-force top-k search.
 *
 * No database, no adapter and no filesystem — so every rule the indexer depends on is
 * testable on its own, which matters because two of them are easy to get subtly wrong: a
 * chunk boundary that drops text, and a metric whose "better" direction is backwards.
 */

export interface ChunkOptions {
  /** Characters per chunk. */
  chunkChars: number;
  /** Characters consecutive chunks share, so a sentence spanning a boundary stays findable. */
  overlap: number;
}

/**
 * Split text into overlapping chunks, preferring a natural boundary near the end of each
 * window.
 *
 * The boundary search is why this is not `text.slice(i, i + n)`: cutting mid-sentence
 * leaves both halves less useful to a retrieval model, so each chunk is trimmed back to
 * the last paragraph break, line break, sentence end or word boundary **within the
 * window**, and only a window with none of those is cut at its exact length.
 *
 * The step is `chunkChars - overlap` and is always at least one character, so an overlap
 * as large as the chunk cannot produce an infinite loop.
 */
export function chunkText(text: string, options: ChunkOptions): string[] {
  const normalised = text.replace(/\r\n/g, '\n').trim();
  if (!normalised) return [];

  const chunkChars = Math.max(1, Math.floor(options.chunkChars));
  const overlap = Math.max(0, Math.min(Math.floor(options.overlap), chunkChars - 1));
  if (normalised.length <= chunkChars) return [normalised];

  const step = chunkChars - overlap;
  const chunks: string[] = [];
  let start = 0;

  while (start < normalised.length) {
    const end = Math.min(normalised.length, start + chunkChars);
    const slice = normalised.slice(start, end);
    const cut = end === normalised.length ? slice.length : boundaryWithin(slice);
    const chunk = slice.slice(0, cut).trim();
    if (chunk) chunks.push(chunk);
    if (end >= normalised.length) break;
    start += Math.max(step, cut, 1);
  }

  return chunks;
}

/**
 * Where to end a chunk, given the window's text.
 *
 * Searches for the last natural break in the window's final 30%, so a chunk is never
 * shortened to a fragment; a window with no break at all is returned whole.
 */
function boundaryWithin(slice: string): number {
  const from = Math.floor(slice.length * 0.7);
  const tail = slice.slice(from);
  const candidates = ['\n\n', '\n', '. ', '! ', '? ', '; ', ', ', ' '];
  let best = -1;
  for (const marker of candidates) {
    const found = tail.lastIndexOf(marker);
    if (found === -1) continue;
    const at = from + found + marker.length;
    if (at > best) best = at;
  }
  return best === -1 ? slice.length : best;
}

/**
 * A content hash, so an unchanged file is not re-embedded.
 *
 * Stored per file rather than compared against the file on disk: the indexer reads the
 * file anyway, and `size` + `modifiedAt` are what a listing can compare without reading
 * anything (see `VectorFileState.stale`).
 */
export function contentHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Cosine similarity: `1` is identical, `0` is orthogonal. */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index] ?? 0;
    const right = b[index] ?? 0;
    dot += left * right;
    normA += left * left;
    normB += right * right;
  }
  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator === 0 ? 0 : dot / denominator;
}

/** Euclidean distance: `0` is identical, larger is further apart. */
export function l2Distance(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let index = 0; index < a.length; index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    sum += difference * difference;
  }
  return Math.sqrt(sum);
}

/** Inner (dot) product: larger is more alike. Unnormalised, so it rewards magnitude. */
export function innerProduct(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let index = 0; index < a.length; index += 1) dot += (a[index] ?? 0) * (b[index] ?? 0);
  return dot;
}

/**
 * The raw metric value for two vectors.
 *
 * Returned as-is rather than converted to a uniform "similarity": an L2 result is a
 * *distance*, and the panel labels it as one. A single direction would have to invent a
 * monotone transform and then present it as the metric the collection was built with.
 */
export function metricValue(metric: VectorMetric, a: Float32Array, b: Float32Array): number {
  switch (metric) {
    case 'l2':
      return l2Distance(a, b);
    case 'inner':
      return innerProduct(a, b);
    case 'cosine':
    default:
      return cosineSimilarity(a, b);
  }
}

/** True when `candidate` ranks better than `best` under this metric. */
export function isBetter(metric: VectorMetric, candidate: number, best: number): boolean {
  return metric === 'l2' ? candidate < best : candidate > best;
}

export interface ScoredRow<T> {
  row: T;
  score: number;
}

/**
 * Brute-force top-k over a collection's chunks.
 *
 * Deliberately linear: a local studio's collections are small enough that an ANN index
 * would be more machinery than the problem, and a scan whose cost is exactly
 * `rows.length` is what makes the chunk cap a meaningful guarantee rather than a guess.
 *
 * A row whose vector length differs from the query's is **skipped** — it belongs to a
 * collection built with another model, and scoring it would compare unrelated spaces.
 */
export function topK<T extends { embedding: Float32Array }>(
  query: Float32Array,
  rows: T[],
  metric: VectorMetric,
  k: number,
): ScoredRow<T>[] {
  const scored: ScoredRow<T>[] = [];

  for (const row of rows) {
    if (row.embedding.length !== query.length) continue;
    scored.push({ row, score: metricValue(metric, query, row.embedding) });
  }

  scored.sort((left, right) =>
    isBetter(metric, left.score, right.score) ? -1 : isBetter(metric, right.score, left.score) ? 1 : 0,
  );

  return scored.slice(0, Math.max(0, Math.floor(k)));
}

/** A `Float32Array` as the bytes stored in the `embedding` column. */
export function vectorToBlob(vector: Float32Array): Uint8Array {
  return new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength);
}

/**
 * The bytes read back as a vector.
 *
 * `dim` comes from its own column rather than the blob's length, so a row whose blob was
 * truncated yields a short vector that `topK` then skips — instead of one silently
 * padded with zeros that would score against everything.
 */
export function blobToVector(blob: Uint8Array, dim: number): Float32Array {
  const expected = dim * 4;
  const bytes = blob.byteLength < expected ? blob : blob.subarray(0, expected);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Float32Array(copy.buffer);
}

/** The dimensions an embedding list agrees on, or `null` when they disagree. */
export function agreedDimensions(embeddings: number[][]): number | null {
  const first = embeddings[0];
  if (!first || first.length === 0) return null;
  return embeddings.every((embedding) => embedding.length === first.length) ? first.length : null;
}
