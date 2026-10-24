import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { VECTOR_LIMITS, type VectorCollectionDraft, type VectorMetric } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { asEmbedCapable } from '../../adapters/base.js';
import { createLogger } from '../../services/logger.js';
import { resolveInsideSource, storageSource } from '../../services/storageSources.js';
import * as repository from '../../services/vectors/vectorRepository.js';
import {
  embeddingModels,
  fileStatesFor,
  indexCollection,
  listIndexableFiles,
  queryCollection,
} from '../../services/vectors/vectorIndexer.js';
import { createApiRouteHelpers } from './context.js';

const log = createLogger('vectors');

const METRICS: readonly VectorMetric[] = ['cosine', 'l2', 'inner'];

export interface VectorsRouterDeps {
  adapterRegistry: AdapterRegistry;
}

/**
 * The vector index's routes.
 *
 * Two shapes worth noting:
 *
 * - **`POST /collections` creates; `POST /:id/index` builds.** Creating is instant and building is
 *   not (a folder of documents is a batch of model calls), so the run is started and answered with
 *   **202** rather than held open — the collection's own `status` is what the panel polls, and it
 *   is a real state written by the run (`idle` · `indexing` · `error`).
 * - **A refusal is a 400 with a reason**, never a 500: an unknown source, a path that escapes it, a
 *   runtime that cannot embed, or a chunk size outside the bounds are all things the user can fix,
 *   and the message says which.
 */
export function createVectorsRouter({ adapterRegistry }: VectorsRouterDeps): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);

  const deps = { adapterRegistry };

  /** Every collection, with its real totals. */
  router.get('/collections', (_req, res) => {
    respond(res, repository.listCollections());
  });

  /** The installed models that can produce embeddings. */
  router.get('/models', async (_req, res) => {
    try {
      respond(res, await embeddingModels(adapterRegistry));
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Could not list embedding models', 500);
    }
  });

  /** One collection. */
  router.get('/collections/:id', (req, res) => {
    const collection = repository.getCollection(req.params.id);
    if (!collection) return fail(res, 'Vector collection not found', 404);
    respond(res, collection);
  });

  /** Create a collection. Validation is the panel's contract, checked before anything is stored. */
  router.post('/collections', (req, res) => {
    const body = (req.body ?? {}) as Partial<VectorCollectionDraft>;

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) return fail(res, 'Give the collection a name.', 400);

    const sourceId = typeof body.sourceId === 'string' ? body.sourceId : '';
    const source = storageSource(sourceId);
    if (!source) return fail(res, `Unknown storage source: ${sourceId}`, 400);
    if (!source.exists) return fail(res, `The ${source.label} directory does not exist yet.`, 400);

    const path = typeof body.path === 'string' ? body.path : '';
    if (!resolveInsideSource(sourceId, path)) return fail(res, 'That path is outside the source.', 400);

    const modelId = typeof body.modelId === 'string' ? body.modelId.trim() : '';
    const runtime = typeof body.runtime === 'string' ? body.runtime : '';
    if (!modelId || !runtime) return fail(res, 'Choose an embedding model.', 400);

    // The runtime must really be able to embed, or the collection could never be built — the same
    // rule the Models panel applies to a load action that cannot act.
    const adapter = adapterRegistry.get(runtime as never);
    if (!adapter || !asEmbedCapable(adapter)) {
      return fail(res, `The ${runtime} runtime cannot produce embeddings.`, 400);
    }

    const metric = (body.metric ?? 'cosine') as VectorMetric;
    if (!METRICS.includes(metric)) return fail(res, `Unknown metric: ${String(body.metric)}`, 400);

    const chunkChars = Number(body.chunkChars ?? VECTOR_LIMITS.defaultChunkChars);
    if (
      !Number.isFinite(chunkChars) ||
      chunkChars < VECTOR_LIMITS.minChunkChars ||
      chunkChars > VECTOR_LIMITS.maxChunkChars
    ) {
      return fail(
        res,
        `Chunk size must be between ${VECTOR_LIMITS.minChunkChars} and ${VECTOR_LIMITS.maxChunkChars} characters.`,
        400,
      );
    }

    const chunkOverlap = Number(body.chunkOverlap ?? VECTOR_LIMITS.defaultChunkOverlap);
    if (!Number.isFinite(chunkOverlap) || chunkOverlap < 0 || chunkOverlap >= chunkChars) {
      return fail(res, 'Overlap must be smaller than the chunk size.', 400);
    }

    try {
      const created = repository.insertCollection({
        id: randomUUID(),
        name,
        sourceId,
        path,
        modelId,
        runtime: runtime as never,
        metric,
        chunkChars: Math.floor(chunkChars),
        chunkOverlap: Math.floor(chunkOverlap),
        now: new Date().toISOString(),
      });
      respond(res, created);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Could not create the collection', 500);
    }
  });

  /** Delete a collection and every chunk it owns. */
  router.delete('/collections/:id', (req, res) => {
    if (!repository.getCollection(req.params.id)) return fail(res, 'Vector collection not found', 404);
    try {
      repository.deleteCollection(req.params.id);
      respond(res, true);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Could not delete the collection', 500);
    }
  });

  /** What a run would read, so the panel can say what a collection covers before building it. */
  router.get('/collections/:id/preview', (req, res) => {
    const collection = repository.getCollection(req.params.id);
    if (!collection) return fail(res, 'Vector collection not found', 404);

    const found = listIndexableFiles(collection.sourceId, collection.path);
    if (!found) return fail(res, 'That folder is no longer inside the source.', 400);
    respond(res, { files: found.files.length, skippedByType: found.skippedByType, truncated: found.truncated });
  });

  /**
   * Start an indexing run.
   *
   * Answers **202** with the collection as it stands: the run writes `status: 'indexing'` and the
   * panel polls for the result. Awaiting it would hold an HTTP request open for as long as the
   * folder takes, and would tell the panel nothing until it was over.
   */
  router.post('/collections/:id/index', (req, res) => {
    const collection = repository.getCollection(req.params.id);
    if (!collection) return fail(res, 'Vector collection not found', 404);
    if (collection.status === 'indexing') return fail(res, 'This collection is already indexing.', 409);

    const relativePath = typeof req.body?.relativePath === 'string' ? req.body.relativePath : undefined;

    // Deliberately not awaited: the run reports through the collection row. A failure is already
    // recorded on that row by `indexCollection`, so this catch only stops an unhandled rejection.
    void indexCollection(deps, req.params.id, relativePath ? { relativePath } : {}).catch((error) => {
      log.warn(`Indexing ${req.params.id} failed: ${error instanceof Error ? error.message : String(error)}`);
    });

    respond(res, repository.getCollection(req.params.id), 202);
  });

  /** Search a collection. */
  router.post('/collections/:id/query', async (req, res) => {
    const body = (req.body ?? {}) as { query?: unknown; k?: unknown };
    const query = typeof body.query === 'string' ? body.query : '';
    const k = Number(body.k ?? VECTOR_LIMITS.defaultTopK);

    try {
      const result = await queryCollection(
        deps,
        req.params.id,
        query,
        Number.isFinite(k) ? k : VECTOR_LIMITS.defaultTopK,
      );
      respond(res, result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not search this collection';
      fail(res, message, message.startsWith('Unknown vector collection') ? 404 : 400);
    }
  });

  /**
   * Which files in one folder are indexed, and whether the copy on disk still matches.
   *
   * The server reads the folder itself rather than trusting stats sent by the client: the
   * comparison is only meaningful against what is really on disk.
   */
  router.get('/files', (req, res) => {
    const sourceId = typeof req.query.sourceId === 'string' ? req.query.sourceId : '';
    const path = typeof req.query.path === 'string' ? req.query.path : '';

    const resolved = resolveInsideSource(sourceId, path);
    if (!resolved) return fail(res, 'Unknown source or a path outside it', 400);

    try {
      const current = readdirSync(resolved.target, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .flatMap((entry) => {
          try {
            const stat = statSync(join(resolved.target, entry.name));
            return [
              {
                relativePath: path ? `${path}/${entry.name}` : entry.name,
                size: stat.size,
                modifiedAt: stat.mtime.toISOString(),
              },
            ];
          } catch {
            return [];
          }
        });

      respond(res, fileStatesFor(sourceId, current));
    } catch {
      // A folder that vanished reads as "nothing indexed here" rather than as a failure.
      respond(res, []);
    }
  });

  return router;
}
