// ============================================
// Vector index types (the Storage panel's vector half)
// ============================================

import type { RuntimeType } from './modality.js';

/**
 * How a collection compares two vectors.
 *
 * All three are computed for real by `services/vectors/vectorIndex.ts`; the metric is
 * stored per collection so a search's scores mean the same thing they did when the
 * collection was built.
 */
export type VectorMetric = 'cosine' | 'l2' | 'inner';

/**
 * Where a collection's build is.
 *
 * `indexing` is a real state, not a spinner: an indexing run writes it, reports how
 * many files it has finished, and clears it — so the panel can show progress that is
 * measured rather than invented.
 */
export type VectorCollectionStatus = 'idle' | 'indexing' | 'error';

/**
 * One indexed collection: a folder of a storage source, embedded with one model.
 *
 * `dimensions` is **discovered**, not configured: it is the length of the first
 * embedding the model returned, and stays `0` until a run has produced one. A model
 * that answers with a different length than a stored collection's is refused rather
 * than mixed in.
 */
export interface VectorCollection {
  id: string;
  name: string;
  /** A Storage source id (`lofiaistudio` · `comfyui` · `unsloth`). */
  sourceId: string;
  /** Path inside the source; `''` is the source root. */
  path: string;
  modelId: string;
  runtime: RuntimeType;
  dimensions: number;
  metric: VectorMetric;
  /** Characters per chunk, and how much consecutive chunks overlap. */
  chunkChars: number;
  chunkOverlap: number;
  status: VectorCollectionStatus;
  /** Why the last run failed, when it did. */
  lastError?: string;
  /** Files whose current contents are indexed. */
  filesIndexed: number;
  /** Chunks stored across those files. */
  chunks: number;
  /** Bytes of chunk text plus embeddings — the collection's real footprint. */
  bytes: number;
  lastIndexedAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** What a create request carries. Everything else is derived. */
export interface VectorCollectionDraft {
  name: string;
  sourceId: string;
  path: string;
  modelId: string;
  runtime: RuntimeType;
  metric: VectorMetric;
  chunkChars?: number;
  chunkOverlap?: number;
}

/** One file that has been indexed, and whether the copy on disk still matches. */
export interface VectorFileState {
  relativePath: string;
  /** Collections holding this path. */
  collectionIds: string[];
  /** How many chunks this file contributes across those collections. */
  chunks: number;
  /** True when the file's size or modified time differs from what was indexed. */
  stale: boolean;
}

/** One search result. `score` is the raw metric value, named by `metric`. */
export interface VectorSearchHit {
  text: string;
  score: number;
  sourceId: string;
  relativePath: string;
  chunkIndex: number;
}

/** The result of a query, including what it actually cost. */
export interface VectorSearchResult {
  collectionId: string;
  /** The metric `score` is expressed in, so the panel can label it. */
  metric: VectorMetric;
  /** Chunks the scan compared. Brute force: this is every chunk in the collection. */
  scanned: number;
  tookMs: number;
  hits: VectorSearchHit[];
}

/** Progress of an indexing run, as the panel reads it. */
export interface VectorIndexProgress {
  collectionId: string;
  status: VectorCollectionStatus;
  filesTotal: number;
  filesDone: number;
  chunks: number;
  skipped: number;
  error?: string;
}

/**
 * A model that can produce embeddings, derived from what is installed.
 *
 * There is no "embedding" modality — embeddings are a *capability* of a text model,
 * and only some runtimes implement it — so this list is computed by asking each
 * adapter rather than read from a catalogue.
 */
export interface VectorEmbeddingModel {
  modelId: string;
  name: string;
  runtime: RuntimeType;
}

/**
 * The bounds every collection and query is held to.
 *
 * Brute-force search compares the query against **every** chunk, so the chunk cap is
 * what keeps a query a query rather than a stall — and the caps are reported in the
 * panel instead of being enforced silently.
 */
export const VECTOR_LIMITS = {
  /** Chunks one collection may hold. Refused beyond this, with the number said out loud. */
  maxChunksPerCollection: 50_000,
  /** Files one indexing run reads. */
  maxFilesPerRun: 500,
  /** A file larger than this is skipped rather than embedded. */
  maxFileBytes: 1024 * 1024,
  minChunkChars: 200,
  maxChunkChars: 4000,
  defaultChunkChars: 1000,
  /** Overlap must be smaller than the chunk. */
  maxChunkOverlap: 1000,
  defaultChunkOverlap: 100,
  /** Characters a query may carry; longer is refused rather than truncated silently. */
  maxQueryChars: 2000,
  defaultTopK: 5,
  maxTopK: 50,
  /** Embedding texts sent in one request. */
  embedBatchSize: 16,
} as const;
