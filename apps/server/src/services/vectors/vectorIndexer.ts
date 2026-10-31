import { readdirSync, readFileSync, statSync, type Dirent } from 'fs';
import { extname, join, relative, sep } from 'path';
import {
  VECTOR_LIMITS,
  type VectorEmbeddingModel,
  type VectorFileState,
  type VectorIndexProgress,
  type VectorSearchResult,
} from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { asEmbedCapable } from '../../adapters/base.js';
import { isSkippedEntry, WALK_MAX_DEPTH } from '../directoryWalk.js';
import { getFileCategory } from '../outputMimeTypes.js';
import { createLogger } from '../logger.js';
import { resolveInsideSource, storageSource } from '../storageSources.js';
import * as repository from './vectorRepository.js';
import { agreedDimensions, chunkText, contentHash, topK } from './vectorIndex.js';

const log = createLogger('vector-indexer');

export interface VectorIndexerDeps {
  adapterRegistry: AdapterRegistry;
}

/** A file the walk decided is worth indexing. */
export interface IndexableFile {
  relativePath: string;
  absolutePath: string;
  size: number;
  modifiedAt: string;
}

export interface IndexableFilesResult {
  files: IndexableFile[];
  /** True when a cap stopped the walk, so a run's coverage can be stated rather than implied. */
  truncated: boolean;
  /** How many files were seen and left out because of their type or size. */
  skippedByType: number;
}

/**
 * The files a run would read.
 *
 * Only `text` and `json` — the same classifier the Storage and Code panels use — because a
 * `.safetensors` or a `.png` has no text to chunk. A file larger than the cap is left out
 * rather than truncated: embedding half a document would index a fragment as if it were the
 * whole thing, and the count of what was left out is reported.
 *
 * The walk skips dotfiles, vendor/build directories and symlinks through the same
 * `isSkippedEntry` the Storage totals and the Code tree use.
 */
export function listIndexableFiles(sourceId: string, subPath: string): IndexableFilesResult | undefined {
  const resolved = resolveInsideSource(sourceId, subPath);
  if (!resolved) return undefined;

  const files: IndexableFile[] = [];
  let skippedByType = 0;
  let truncated = false;

  const walk = (dir: string, depth: number): void => {
    if (truncated) return;
    if (depth > WALK_MAX_DEPTH) {
      // The same nesting bound the totals walk uses, so a deep tree cannot make an index run
      // unbounded — and the run says it stopped rather than pretending it covered everything.
      truncated = true;
      return;
    }

    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (isSkippedEntry(entry)) continue;

      const absolute = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(absolute, depth + 1);
        if (truncated) return;
        continue;
      }
      if (!entry.isFile()) continue;

      const category = getFileCategory(extname(entry.name));
      if (category !== 'text' && category !== 'json') {
        skippedByType += 1;
        continue;
      }

      if (files.length >= VECTOR_LIMITS.maxFilesPerRun) {
        truncated = true;
        return;
      }

      try {
        const stat = statSync(absolute);
        if (stat.size > VECTOR_LIMITS.maxFileBytes) {
          skippedByType += 1;
          continue;
        }
        files.push({
          relativePath: relative(resolved.root, absolute).split(sep).join('/'),
          absolutePath: absolute,
          size: stat.size,
          modifiedAt: stat.mtime.toISOString(),
        });
      } catch {
        // A file that vanished mid-walk contributes nothing.
      }
    }
  };

  if (!storageSource(sourceId)?.exists) return { files: [], truncated: false, skippedByType: 0 };
  walk(resolved.target, 1);
  return { files, truncated, skippedByType };
}

/** The adapter that can embed for a collection, or a reason it cannot. */
function embedderFor(deps: VectorIndexerDeps, runtime: string, modelId: string) {
  const adapter = deps.adapterRegistry.get(runtime as never);
  if (!adapter) {
    return { error: `The ${runtime} runtime is not registered, so nothing can be embedded.` } as const;
  }
  const capable = asEmbedCapable(adapter);
  if (!capable) {
    return {
      error: `The ${runtime} runtime cannot produce embeddings. Choose a model from a runtime that can.`,
    } as const;
  }
  return { adapter: capable, modelId } as const;
}

/**
 * Embed texts in batches, in order.
 *
 * Batched because both protocols take an array, and **in order** because the result is matched
 * positionally against the chunks that produced it. A batch that comes back with the wrong count
 * throws (`EmbedCapableAdapter` requires exactly one vector per input), so a partial answer
 * cannot silently shift every embedding by one.
 */
async function embedAll(
  embedder: { adapter: { embedTexts(modelId: string, texts: string[]): Promise<number[][]> }; modelId: string },
  texts: string[],
): Promise<number[][]> {
  const embeddings: number[][] = [];
  for (let index = 0; index < texts.length; index += VECTOR_LIMITS.embedBatchSize) {
    const batch = texts.slice(index, index + VECTOR_LIMITS.embedBatchSize);
    embeddings.push(...(await embedder.adapter.embedTexts(embedder.modelId, batch)));
  }
  return embeddings;
}

/**
 * Build (or rebuild) a collection.
 *
 * The run is **incremental and idempotent**:
 *
 * - a file whose size and modified time match what was indexed is skipped without being read;
 * - a file whose times moved but whose bytes did not is recognised by its content hash and only
 *   has its stored comparison values refreshed — the expensive part is the embedding, so this is
 *   what stops a `touch` from costing a full re-embed;
 * - a file whose content really changed has its chunks replaced in one transaction.
 *
 * `status` is written as it goes, so the panel's "indexing" chip and its file counts are
 * measurements rather than a spinner drawn over a promise.
 */
export async function indexCollection(
  deps: VectorIndexerDeps,
  collectionId: string,
  options: { relativePath?: string } = {},
): Promise<VectorIndexProgress> {
  const collection = repository.getCollection(collectionId);
  if (!collection) throw new Error(`Unknown vector collection: ${collectionId}`);

  const embedder = embedderFor(deps, collection.runtime, collection.modelId);
  if ('error' in embedder) {
    repository.updateCollection(collectionId, {
      status: 'error',
      lastError: embedder.error,
      updatedAt: new Date().toISOString(),
    });
    throw new Error(embedder.error);
  }

  const target = options.relativePath ?? collection.path;
  const found = listIndexableFiles(collection.sourceId, target);
  if (!found) {
    const message = `The ${collection.sourceId} source has no such folder: ${target || '/'}`;
    repository.updateCollection(collectionId, {
      status: 'error',
      lastError: message,
      updatedAt: new Date().toISOString(),
    });
    throw new Error(message);
  }

  // A single-file re-index replaces that file's chunks and nothing else, so every other file's
  // stored comparison values stay as they are.
  const files = options.relativePath
    ? found.files.filter((file) => file.relativePath === options.relativePath)
    : found.files;

  const progress: VectorIndexProgress = {
    collectionId,
    status: 'indexing',
    filesTotal: files.length,
    filesDone: 0,
    chunks: repository.chunkCount(collectionId),
    skipped: 0,
  };
  repository.updateCollection(collectionId, {
    status: 'indexing',
    lastError: null,
    updatedAt: new Date().toISOString(),
  });

  const indexed = repository.indexedFiles(collectionId);
  let dimensions = collection.dimensions;

  try {
    for (const file of files) {
      const previous = indexed.get(file.relativePath);

      if (previous?.size === file.size && previous.modifiedAt === file.modifiedAt) {
        progress.skipped += 1;
        progress.filesDone += 1;
        continue;
      }

      const text = readFileSync(file.absolutePath, 'utf-8');
      const hash = contentHash(text);

      if (previous?.contentHash === hash) {
        // Same bytes, new timestamps: the vectors are still right.
        repository.touchFileChunks(collectionId, collection.sourceId, file.relativePath, file.size, file.modifiedAt);
        progress.skipped += 1;
        progress.filesDone += 1;
        continue;
      }

      const chunks = chunkText(text, { chunkChars: collection.chunkChars, overlap: collection.chunkOverlap });
      if (chunks.length === 0) {
        repository.deleteFileChunks(collectionId, collection.sourceId, file.relativePath);
        progress.filesDone += 1;
        continue;
      }

      if (progress.chunks + chunks.length > VECTOR_LIMITS.maxChunksPerCollection) {
        throw new Error(
          `This collection would exceed ${VECTOR_LIMITS.maxChunksPerCollection.toLocaleString()} chunks. Index a smaller folder, or raise the chunk size.`,
        );
      }

      const embeddings = await embedAll(embedder, chunks);
      const agreed = agreedDimensions(embeddings);
      if (agreed === null) {
        throw new Error(
          `The model returned embeddings of differing lengths for "${file.relativePath}", so they cannot be stored together.`,
        );
      }
      if (dimensions !== 0 && agreed !== dimensions) {
        throw new Error(
          `The model returns ${agreed}-dimension embeddings, but this collection was built with ${dimensions}. Create a new collection for this model.`,
        );
      }
      dimensions = agreed;

      repository.replaceFileChunks({
        collectionId,
        sourceId: collection.sourceId,
        relativePath: file.relativePath,
        size: file.size,
        modifiedAt: file.modifiedAt,
        contentHash: hash,
        chunks: chunks.map((chunk, index) => ({
          text: chunk,
          embedding: Float32Array.from(embeddings[index] ?? []),
        })),
      });

      progress.chunks = repository.chunkCount(collectionId);
      progress.filesDone += 1;
    }

    repository.updateCollection(collectionId, {
      status: 'idle',
      dimensions,
      lastError: null,
      lastIndexedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    progress.status = 'idle';
    progress.chunks = repository.chunkCount(collectionId);
    return progress;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    repository.updateCollection(collectionId, {
      status: 'error',
      lastError: message,
      updatedAt: new Date().toISOString(),
    });
    progress.status = 'error';
    progress.error = message;
    throw error;
  }
}

/**
 * Search a collection.
 *
 * The query is embedded through the **same** model the collection was built with — the model
 * is a property of the collection, not of the request — and the scan compares it against every
 * stored chunk. `scanned` and `tookMs` come back with the hits, so the panel can state what a
 * search actually cost instead of implying an index lookup.
 */
export async function queryCollection(
  deps: VectorIndexerDeps,
  collectionId: string,
  query: string,
  k: number = VECTOR_LIMITS.defaultTopK,
): Promise<VectorSearchResult> {
  const collection = repository.getCollection(collectionId);
  if (!collection) throw new Error(`Unknown vector collection: ${collectionId}`);

  const trimmed = query.trim();
  if (!trimmed) throw new Error('Enter something to search for.');
  if (trimmed.length > VECTOR_LIMITS.maxQueryChars) {
    throw new Error(`A query may be at most ${VECTOR_LIMITS.maxQueryChars} characters.`);
  }

  const embedder = embedderFor(deps, collection.runtime, collection.modelId);
  if ('error' in embedder) throw new Error(embedder.error);

  const [queryVector] = await embedAll(embedder, [trimmed]);
  if (!queryVector) throw new Error('The model returned no embedding for this query.');

  const vector = Float32Array.from(queryVector);
  if (collection.dimensions !== 0 && vector.length !== collection.dimensions) {
    throw new Error(
      `The query embedded to ${vector.length} dimensions, but this collection holds ${collection.dimensions}. The model it was built with has changed.`,
    );
  }

  const started = Date.now();
  const rows = repository.listChunkRows(collectionId, VECTOR_LIMITS.maxChunksPerCollection);
  const scored = topK(vector, rows, collection.metric, Math.min(k, VECTOR_LIMITS.maxTopK));

  return {
    collectionId,
    metric: collection.metric,
    scanned: rows.length,
    tookMs: Date.now() - started,
    hits: scored.map((entry) => repository.toSearchHit(entry.row, collection.sourceId, entry.score)),
  };
}

/**
 * The vector state of each file in a folder.
 *
 * `current` is what the caller's own listing measured, so a file whose bytes changed since it
 * was indexed is reported as **stale** rather than as indexed — which is the difference between
 * "this is searchable" and "a search will return the old version".
 */
export function fileStatesFor(
  sourceId: string,
  current: { relativePath: string; size: number; modifiedAt: string }[],
): VectorFileState[] {
  const stored = repository.fileStatesForPaths(
    sourceId,
    current.map((file) => file.relativePath),
  );

  return current.flatMap((file) => {
    const entries = stored.get(file.relativePath);
    if (!entries || entries.length === 0) return [];
    return [repository.toFileState(file.relativePath, entries, { size: file.size, modifiedAt: file.modifiedAt })];
  });
}

/**
 * The installed models that can produce embeddings.
 *
 * Derived, never declared: an adapter is asked whether it implements `embedTexts`, and only
 * then are its models listed. There is no "embedding" modality to filter on, so a runtime
 * that cannot embed simply contributes nothing — rather than appearing in the picker with
 * models that would fail on the first run.
 */
export async function embeddingModels(adapterRegistry: AdapterRegistry): Promise<VectorEmbeddingModel[]> {
  const models: VectorEmbeddingModel[] = [];

  for (const adapter of adapterRegistry.getAll()) {
    if (!asEmbedCapable(adapter)) continue;
    try {
      for (const model of await adapter.getModels()) {
        if (model.modality !== 'text') continue;
        // A runtime that classifies its files (`llama-cpp` reads each GGUF's architecture) says `chat` on
        // the ones that cannot embed. Before this check the picker offered every chat model in the
        // folder — an embedder's job is a different model, and a 9B chat model produces nothing usable.
        // Runtimes that do not classify (Ollama, an OpenAI-compatible server) report no `type` and keep
        // being listed exactly as before.
        if (model.type === 'chat') continue;
        models.push({ modelId: model.id, name: model.name, runtime: adapter.type });
      }
    } catch (error) {
      // One adapter that cannot list its models must not hide the others'.
      log.warn(`Could not list models for ${adapter.type}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return models;
}
