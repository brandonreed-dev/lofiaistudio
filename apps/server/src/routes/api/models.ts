import { Router } from 'express';
import type { Request, Response } from 'express';
import { existsSync } from 'fs';
import { join } from 'path';
import type { Modality, StartDownloadRequest } from '@lofiaistudio/shared';
import type { Model } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { modelDownloadManager, isSafeModelFileName } from '../../services/modelDownloadManager.js';
import { modelsRootsFor } from '../../services/modelsDir.js';
import { createApiRouteHelpers } from './context.js';
import { createLogger } from '../../services/logger.js';

const log = createLogger('models');

/**
 * Model management & catalog routes.
 *
 * Mounted at `/models`, so the public paths are
 * `POST /models/:runtime/:modelId/load`, `GET /models/catalog`,
 * `GET /models/:modality`, etc.
 *
 * NOTE: the parameterized `GET /:modality` route MUST be registered AFTER the
 * literal `/catalog`, `/repo-files`, `/downloads`, and `/local` routes (and the
 * `/downloads/:id/...`, `/local/:modality/:fileName` routes) — exactly as in the
 * legacy monolith — otherwise it shadows them.
 */

export interface ModelsRouterDeps {
  adapterRegistry: AdapterRegistry;
}

export function createModelsRouter(deps: ModelsRouterDeps): Router {
  const router = Router();
  const { adapterRegistry } = deps;
  const { respond, fail, addActivity } = createApiRouteHelpers(router);

  // Load a model on a runtime
  router.post('/:runtime/:modelId/load', async (req: Request, res: Response) => {
    try {
      const adapter = adapterRegistry.get(req.params.runtime as never);
      if (!adapter) {
        return fail(res, `Unknown runtime: ${req.params.runtime}`, 404);
      }
      const success = await adapter.loadModel(decodeURIComponent(req.params.modelId!));
      respond(res, success);
    } catch (error) {
      fail(res, error);
    }
  });

  // Unload a model from a runtime
  router.post('/:runtime/:modelId/unload', async (req: Request, res: Response) => {
    try {
      const adapter = adapterRegistry.get(req.params.runtime as never);
      if (!adapter) {
        return fail(res, `Unknown runtime: ${req.params.runtime}`, 404);
      }
      const success = await adapter.unloadModel(decodeURIComponent(req.params.modelId!));
      respond(res, success);
    } catch (error) {
      fail(res, error);
    }
  });

  // Search the HuggingFace model catalog
  router.get('/catalog', async (req: Request, res: Response) => {
    try {
      const query = typeof req.query.query === 'string' ? req.query.query : '';
      const modalityParam = typeof req.query.modality === 'string' ? req.query.modality : 'all';
      const modality = modalityParam !== 'all' ? (modalityParam as Modality) : undefined;
      const results = await modelDownloadManager.searchCatalog(query, modality);
      respond(res, results);
    } catch (error) {
      fail(res, error);
    }
  });

  // List downloadable weight files inside a catalog repo
  router.get('/repo-files', async (req: Request, res: Response) => {
    try {
      const repoId = typeof req.query.repoId === 'string' ? req.query.repoId : '';
      if (!repoId) {
        return fail(res, 'repoId query parameter is required', 400);
      }
      const files = await modelDownloadManager.getRepoFiles(
        repoId,
        typeof req.query.modality === 'string' && req.query.modality !== 'all'
          ? (req.query.modality as Modality)
          : undefined,
      );
      respond(res, files);
    } catch (error) {
      fail(res, error);
    }
  });

  // List all download jobs
  router.get('/downloads', (_req: Request, res: Response) => {
    respond(res, modelDownloadManager.listDownloads());
  });

  // Start a new model download (HuggingFace file or Ollama registry pull)
  router.post('/downloads', async (req: Request, res: Response) => {
    try {
      const { source, repoId, fileId, fileName, size, modality } = req.body as Partial<StartDownloadRequest>;
      if (!source || !repoId || !fileId || !fileName || !modality) {
        return fail(res, 'source, repoId, fileId, fileName and modality are required', 400);
      }
      const job = await modelDownloadManager.startDownload({
        source,
        repoId,
        fileId,
        fileName,
        ...defined('size', size),
        modality,
      });
      addActivity({
        type: 'models.download.started',
        title: 'Model download started',
        message: `${fileName} (${repoId}) is downloading.`,
        tone: 'purple',
        status: 'info',
        entityType: 'downloads',
        entityId: job.id,
      });
      respond(res, job, 201);
    } catch (error) {
      fail(res, error);
    }
  });

  // Pause / resume / cancel a download job
  router.post('/downloads/:id/pause', (req: Request, res: Response) => {
    const ok = modelDownloadManager.pauseDownload(req.params.id!);
    respond(res, ok, ok ? 200 : 409);
  });

  router.post('/downloads/:id/resume', (req: Request, res: Response) => {
    const ok = modelDownloadManager.resumeDownload(req.params.id!);
    respond(res, ok, ok ? 200 : 409);
  });

  router.post('/downloads/:id/cancel', (req: Request, res: Response) => {
    const ok = modelDownloadManager.cancelDownload(req.params.id!);
    respond(res, ok, ok ? 200 : 409);
  });

  // Delete the file (or audio repo directory) a finished job produced. Registered
  // before `/downloads/:id` so the extra segment is never read as an id.
  router.delete('/downloads/:id/file', (req: Request, res: Response) => {
    const ok = modelDownloadManager.deleteJobOutput(req.params.id!);
    respond(res, ok, ok ? 200 : 409);
  });

  // Forget a finished job's record. List hygiene only — the file on disk is left
  // alone, so this is what the Downloads tab's "Clear completed" calls.
  router.delete('/downloads/:id', (req: Request, res: Response) => {
    const ok = modelDownloadManager.removeDownload(req.params.id!);
    respond(res, ok, ok ? 200 : 409);
  });

  // List model files downloaded into the Studio-managed models directory
  router.get('/local', (_req: Request, res: Response) => {
    respond(res, modelDownloadManager.listLocalFiles());
  });

  // Delete a downloaded model file
  router.delete('/local/:modality/:fileName', (req: Request, res: Response) => {
    try {
      const modality = req.params.modality as Modality;
      const fileName = req.params.fileName!;
      if (!isSafeModelFileName(fileName)) {
        return fail(res, 'Invalid file name', 400);
      }
      /**
       * The user's own copy is deletable even when the bundle ships a file of the same name.
       *
       * The order matters and is the whole point of this block: `GET /local` lists the user's root
       * only, so a row the panel showed is the user's — a shadowed name is **their** download, not
       * the bundle's, and refusing it (as this route first did) makes a file listed on screen
       * undeletable. The bundle is consulted only when the primary root has nothing under that name,
       * and then the answer is 409 rather than "File not found": the file is real, just not ours.
       */
      if (modelDownloadManager.hasLocalModel(modality, fileName)) {
        if (!modelDownloadManager.deleteLocalModel(modality, fileName)) {
          return fail(res, 'File not found', 404);
        }
      } else {
        const bundled = modelsRootsFor(modality)
          .slice(1)
          .some((root) => existsSync(join(root, fileName)));
        if (bundled) {
          return fail(
            res,
            `${fileName} ships with the Studio (defaults/models), so it cannot be deleted here. Remove it from the bundle instead.`,
            409,
          );
        }
        return fail(res, 'File not found', 404);
      }
      addActivity({
        type: 'models.download.deleted',
        title: 'Model file deleted',
        message: `${fileName} was removed from disk.`,
        tone: 'amber',
        status: 'warning',
        entityType: 'downloads',
      });
      respond(res, true);
    } catch (error) {
      fail(res, error, 400);
    }
  });

  // Get all models for a modality, optionally scoped to one provider/runtime.
  // NOTE: registered AFTER the literal /catalog, /repo-files, /downloads and
  // /local routes so it does not shadow them (Express matches in order).
  router.get('/:modality', async (req: Request, res: Response) => {
    const modality = req.params.modality as Modality;
    // `provider` is the UI-facing name; `runtime` is kept as a legacy alias
    // (several callers already send it).
    const provider =
      (typeof req.query.provider === 'string' && req.query.provider) ||
      (typeof req.query.runtime === 'string' && req.query.runtime) ||
      undefined;
    const models: Model[] = [];

    for (const adapter of adapterRegistry.getAll()) {
      if (provider && adapter.type !== provider) continue;
      try {
        if (!adapter.getSupportedModalities().includes(modality)) continue;
        const adapterModels = await adapter.getModels();
        models.push(...adapterModels.filter((model) => model.modality === modality));
      } catch (error) {
        // One unreachable runtime must not empty the whole list. `getModels()` genuinely throws for a
        // server that is down (the OpenAI-compatible adapter fetches over HTTP), and this loop used to
        // let that escape: a configured-but-offline LM Studio turned `/api/models/text` into a 500, so
        // every picker in the app showed no text models at all while the models were on disk.
        // The runtime's own status (`GET /api/runtimes`) is what reports it as offline; this read
        // answers with what it could reach.
        log.warn(
          `Could not list ${modality} models for '${adapter.type}': ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    // No route-level `catch` left: every call that can fail (a runtime's supported modalities, its model
    // list) is inside the per-adapter guard above, so this read always answers with a list.
    respond(res, models);
  });

  return router;
}
