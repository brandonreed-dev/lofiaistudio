import type {
  RuntimeType,
  VectorCollection,
  VectorCollectionStatus,
  VectorFileState,
  VectorMetric,
  VectorSearchHit,
} from '@lofiaistudio/shared';
import { storeHandle } from '../../db/index.js';
import { blobToVector, vectorToBlob } from './vectorIndex.js';

/**
 * The vector index's storage.
 *
 * The only consumer of `storeHandle()`, and the only place that knows the shape of
 * `vector_collections` / `vector_chunks` (migration `0002_vector_index`). Everything
 * above it works in the shared `VectorCollection` type.
 *
 * Two deliberate choices:
 *
 * - **Embeddings are bound as `Float32Array` bytes**, 4 per dimension, with `dim` in its
 *   own column so a truncated blob is detectable (`vectorIndex.blobToVector`).
 * - **A file's chunks are replaced in one transaction.** A re-index deletes a file's rows
 *   and inserts the new ones together, so a failure half-way cannot leave a file with
 *   chunks from two different runs — which would silently poison every search result.
 */

/** The narrow slice of `node:sqlite` this module uses. */
interface StatementLike {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
  run(...params: unknown[]): unknown;
}

interface DatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): StatementLike;
}

const database = storeHandle() as unknown as DatabaseLike;

interface CollectionRow {
  id: string;
  name: string;
  source_id: string;
  path: string;
  model_id: string;
  runtime: string;
  dimensions: number;
  metric: string;
  chunk_chars: number;
  chunk_overlap: number;
  status: string;
  last_error: string | null;
  last_indexed_at: string | null;
  created_at: string;
  updated_at: string;
}

/** A stored collection plus the totals that live in the chunks table. */
export type CollectionRecord = VectorCollection;

export interface ChunkWrite {
  text: string;
  embedding: Float32Array;
}

export interface ChunkRow {
  relativePath: string;
  chunkIndex: number;
  text: string;
  embedding: Float32Array;
}

/** `undefined` leaves the key out, so `exactOptionalPropertyTypes` is satisfied. */
function defined<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]: V });
}

function toCollection(row: CollectionRow): CollectionRecord {
  return {
    id: row.id,
    name: row.name,
    sourceId: row.source_id,
    path: row.path,
    modelId: row.model_id,
    runtime: row.runtime as RuntimeType,
    dimensions: row.dimensions,
    metric: row.metric as VectorMetric,
    chunkChars: row.chunk_chars,
    chunkOverlap: row.chunk_overlap,
    status: row.status as VectorCollectionStatus,
    ...defined('lastError', row.last_error ?? undefined),
    filesIndexed: 0,
    chunks: 0,
    bytes: 0,
    ...defined('lastIndexedAt', row.last_indexed_at ?? undefined),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Files, chunks and bytes for one collection — the real footprint, from the rows. */
export function collectionStats(collectionId: string): { filesIndexed: number; chunks: number; bytes: number } {
  const row = database
    .prepare(
      `SELECT COUNT(DISTINCT relative_path) AS files,
              COUNT(*) AS chunks,
              COALESCE(SUM(length(text) + length(embedding)), 0) AS bytes
         FROM vector_chunks WHERE collection_id = ?`,
    )
    .get(collectionId) as { files: number; chunks: number; bytes: number } | undefined;

  return {
    filesIndexed: Number(row?.files ?? 0),
    chunks: Number(row?.chunks ?? 0),
    bytes: Number(row?.bytes ?? 0),
  };
}

/** Every collection, newest first, each with its real totals. */
export function listCollections(): CollectionRecord[] {
  const rows = database
    .prepare('SELECT * FROM vector_collections ORDER BY created_at DESC')
    .all() as unknown as CollectionRow[];
  return rows.map((row) => ({ ...toCollection(row), ...collectionStats(row.id) }));
}

/** One collection with its totals, or `undefined`. */
export function getCollection(id: string): CollectionRecord | undefined {
  const row = database.prepare('SELECT * FROM vector_collections WHERE id = ?').get(id) as CollectionRow | undefined;
  return row ? { ...toCollection(row), ...collectionStats(id) } : undefined;
}

/** Insert a collection. The caller has already normalised its fields. */
export function insertCollection(record: {
  id: string;
  name: string;
  sourceId: string;
  path: string;
  modelId: string;
  runtime: RuntimeType;
  metric: VectorMetric;
  chunkChars: number;
  chunkOverlap: number;
  now: string;
}): CollectionRecord {
  database
    .prepare(
      `INSERT INTO vector_collections
         (id, name, source_id, path, model_id, runtime, dimensions, metric, chunk_chars, chunk_overlap,
          status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'idle', ?, ?)`,
    )
    .run(
      record.id,
      record.name,
      record.sourceId,
      record.path,
      record.modelId,
      record.runtime,
      record.metric,
      record.chunkChars,
      record.chunkOverlap,
      record.now,
      record.now,
    );

  const created = getCollection(record.id);
  if (!created) throw new Error(`Failed to read back the collection ${record.id} it just inserted`);
  return created;
}

export interface CollectionPatch {
  name?: string;
  dimensions?: number;
  status?: VectorCollectionStatus;
  /** `null` clears the stored error. */
  lastError?: string | null;
  lastIndexedAt?: string | null;
  updatedAt: string;
}

/** Patch a collection's mutable fields. Only the named columns are written. */
export function updateCollection(id: string, patch: CollectionPatch): void {
  const assignments: string[] = [];
  const values: unknown[] = [];

  if (patch.name !== undefined) {
    assignments.push('name = ?');
    values.push(patch.name);
  }
  if (patch.dimensions !== undefined) {
    assignments.push('dimensions = ?');
    values.push(patch.dimensions);
  }
  if (patch.status !== undefined) {
    assignments.push('status = ?');
    values.push(patch.status);
  }
  if (patch.lastError !== undefined) {
    assignments.push('last_error = ?');
    values.push(patch.lastError);
  }
  if (patch.lastIndexedAt !== undefined) {
    assignments.push('last_indexed_at = ?');
    values.push(patch.lastIndexedAt);
  }
  assignments.push('updated_at = ?');
  values.push(patch.updatedAt);

  database.prepare(`UPDATE vector_collections SET ${assignments.join(', ')} WHERE id = ?`).run(...values, id);
}

/** Delete a collection and every chunk it owns. */
export function deleteCollection(id: string): void {
  database.exec('BEGIN');
  try {
    database.prepare('DELETE FROM vector_chunks WHERE collection_id = ?').run(id);
    database.prepare('DELETE FROM vector_collections WHERE id = ?').run(id);
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

/** How many chunks a collection holds — what the cap is checked against. */
export function chunkCount(collectionId: string): number {
  const row = database
    .prepare('SELECT COUNT(*) AS count FROM vector_chunks WHERE collection_id = ?')
    .get(collectionId) as { count: number } | undefined;
  return Number(row?.count ?? 0);
}

/**
 * Replace one file's chunks in a single transaction.
 *
 * Delete-then-insert rather than an upsert per chunk: a re-index may produce fewer chunks
 * than the last run (a file got shorter), and leaving the surplus rows behind would keep
 * stale text searchable for ever.
 */
export function replaceFileChunks(options: {
  collectionId: string;
  sourceId: string;
  relativePath: string;
  size: number | null;
  modifiedAt: string | null;
  contentHash: string;
  chunks: ChunkWrite[];
}): void {
  const { collectionId, sourceId, relativePath, size, modifiedAt, contentHash, chunks } = options;
  const remove = database.prepare(
    'DELETE FROM vector_chunks WHERE collection_id = ? AND source_id = ? AND relative_path = ?',
  );
  const insert = database.prepare(
    `INSERT INTO vector_chunks
       (collection_id, source_id, relative_path, chunk_index, text, dim, embedding, size, modified_at, content_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  database.exec('BEGIN');
  try {
    remove.run(collectionId, sourceId, relativePath);
    chunks.forEach((chunk, index) => {
      insert.run(
        collectionId,
        sourceId,
        relativePath,
        index,
        chunk.text,
        chunk.embedding.length,
        vectorToBlob(chunk.embedding),
        size,
        modifiedAt,
        contentHash,
      );
    });
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Record a file's new size and modified time without re-embedding it.
 *
 * Used when a file's bytes are unchanged but its timestamp moved: the vectors are still
 * correct, so the stored comparison values are refreshed and the next run skips the file
 * cheaply again. Without this, such a file would be re-read and re-hashed on every run.
 */
export function touchFileChunks(
  collectionId: string,
  sourceId: string,
  relativePath: string,
  size: number | null,
  modifiedAt: string | null,
): void {
  database
    .prepare(
      `UPDATE vector_chunks SET size = ?, modified_at = ?
        WHERE collection_id = ? AND source_id = ? AND relative_path = ?`,
    )
    .run(size, modifiedAt, collectionId, sourceId, relativePath);
}

/** Forget one file's chunks. */
export function deleteFileChunks(collectionId: string, sourceId: string, relativePath: string): void {
  database
    .prepare('DELETE FROM vector_chunks WHERE collection_id = ? AND source_id = ? AND relative_path = ?')
    .run(collectionId, sourceId, relativePath);
}

/** Every chunk in a collection, with its vector decoded. The search scan's input. */
export function listChunkRows(collectionId: string, limit: number): ChunkRow[] {
  const rows = database
    .prepare(
      `SELECT relative_path, chunk_index, text, dim, embedding
         FROM vector_chunks WHERE collection_id = ? ORDER BY relative_path, chunk_index LIMIT ?`,
    )
    .all(collectionId, limit) as unknown as Array<{
    relative_path: string;
    chunk_index: number;
    text: string;
    dim: number;
    embedding: Uint8Array;
  }>;

  return rows.map((row) => ({
    relativePath: row.relative_path,
    chunkIndex: row.chunk_index,
    text: row.text,
    embedding: blobToVector(row.embedding, row.dim),
  }));
}

/** A search hit, built from a scored chunk row. */
export function toSearchHit(row: ChunkRow, sourceId: string, score: number): VectorSearchHit {
  return {
    text: row.text,
    score,
    sourceId,
    relativePath: row.relativePath,
    chunkIndex: row.chunkIndex,
  };
}

/** The size, modified time and content hash recorded when each path was indexed. */
export function indexedFiles(
  collectionId: string,
): Map<string, { size: number | null; modifiedAt: string | null; contentHash: string | null }> {
  const rows = database
    .prepare(
      `SELECT relative_path, MAX(size) AS size, MAX(modified_at) AS modified_at, MAX(content_hash) AS content_hash
         FROM vector_chunks WHERE collection_id = ? GROUP BY relative_path`,
    )
    .all(collectionId) as unknown as Array<{
    relative_path: string;
    size: number | null;
    modified_at: string | null;
    content_hash: string | null;
  }>;

  const files = new Map<string, { size: number | null; modifiedAt: string | null; contentHash: string | null }>();
  for (const row of rows) {
    files.set(row.relative_path, {
      size: row.size === null ? null : Number(row.size),
      modifiedAt: row.modified_at,
      contentHash: row.content_hash,
    });
  }
  return files;
}

/**
 * Which collections hold each of `relativePaths`, for a folder listing.
 *
 * One query for the whole folder rather than one per file, and each entry carries the stored
 * `size`/`modifiedAt` so the caller can compare them with the file on disk and report a changed
 * file as **stale** rather than as indexed. The `chunks` count comes from the same grouped query,
 * so a file's contribution is measured where it is stored.
 */
export function fileStatesForPaths(
  sourceId: string,
  relativePaths: string[],
): Map<string, { collectionId: string; size: number | null; modifiedAt: string | null; chunks: number }[]> {
  const states = new Map<
    string,
    { collectionId: string; size: number | null; modifiedAt: string | null; chunks: number }[]
  >();
  if (relativePaths.length === 0) return states;

  const placeholders = relativePaths.map(() => '?').join(', ');
  const rows = database
    .prepare(
      `SELECT collection_id, relative_path, MAX(size) AS size, MAX(modified_at) AS modified_at, COUNT(*) AS chunks
         FROM vector_chunks WHERE source_id = ? AND relative_path IN (${placeholders})
        GROUP BY collection_id, relative_path`,
    )
    .all(sourceId, ...relativePaths) as unknown as Array<{
    collection_id: string;
    relative_path: string;
    size: number | null;
    modified_at: string | null;
    chunks: number;
  }>;

  for (const row of rows) {
    const list = states.get(row.relative_path) ?? [];
    list.push({
      collectionId: row.collection_id,
      size: row.size === null ? null : Number(row.size),
      modifiedAt: row.modified_at,
      chunks: Number(row.chunks),
    });
    states.set(row.relative_path, list);
  }
  return states;
}

/** Turn the raw per-path rows into the `VectorFileState` the panel reads. */
export function toFileState(
  relativePath: string,
  entries: { collectionId: string; size: number | null; modifiedAt: string | null; chunks?: number }[],
  current: { size: number; modifiedAt: string },
): VectorFileState {
  const stale = entries.some(
    (entry) => entry.size !== current.size || (entry.modifiedAt !== null && entry.modifiedAt !== current.modifiedAt),
  );
  return {
    relativePath,
    collectionIds: entries.map((entry) => entry.collectionId),
    chunks: entries.reduce((sum, entry) => sum + (entry.chunks ?? 0), 0),
    stale,
  };
}
