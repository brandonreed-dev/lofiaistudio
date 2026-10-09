import { Router } from 'express';
import type { Request, Response } from 'express';
import { comfyWorkflowImportRequestSchema, videoImageToVideoRequestSchema, videoTextToVideoRequestSchema } from '@lofiaistudio/shared';
import type { RuntimeType, VideoGenerationParams } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { comfyWorkflowLibrary } from '../../services/comfyWorkflowLibrary.js';
import { resolveVideoModel } from './modelResolver.js';
import { createApiRouteHelpers } from './context.js';

/**
 * Video generation routes (text-to-video & image-to-video) plus the saved
 * ComfyUI workflow library the panel selects from.
 *
 * Mounted at `/video`, so the public paths are `POST /api/video/text-to-video`,
 * `POST /api/video/image-to-video`, `GET /api/video/workflows`, etc. Video
 * models are resolved through the shared modality-aware resolver (the local
 * runtime adapter must support the `video` modality and be connected).
 * The workflow endpoints share the same `ComfyWorkflowLibrary` instance as
 * `/api/image/workflows` and `/api/3d/workflows` — one `workflows/comfyui/`
 * dir, one ComfyUI-native scan.
 */

export interface VideoRouterDeps {
  adapterRegistry: AdapterRegistry;
}

export function createVideoRouter(deps: VideoRouterDeps): Router {
  const router = Router();
  const { adapterRegistry } = deps;
  const { respond, fail, parseBody, addActivity } = createApiRouteHelpers(router);

  // ── Saved ComfyUI workflows (API-format JSON) ────────────────────────

  // List workflows from the Studio dir + ComfyUI's own saved workflows.
  router.get('/workflows', (_req: Request, res: Response) => {
    try {
      respond(res, comfyWorkflowLibrary.listWorkflows());
    } catch (error) {
      fail(res, error);
    }
  });

  // Import a workflow (API or UI format JSON) into the Studio-managed dir.
  router.post('/workflows', (req: Request, res: Response) => {
    try {
      const body = parseBody(res, comfyWorkflowImportRequestSchema, req.body);
      if (!body) return;
      const { name, workflow } = body;
      if (!workflow) {
        return fail(res, 'workflow (the ComfyUI workflow JSON) is required', 400);
      }
      const imported = comfyWorkflowLibrary.importWorkflow(name || 'imported_workflow', workflow);
      addActivity({
        type: 'workflow.imported',
        title: 'ComfyUI workflow imported',
        message: `${imported.name} (${imported.nodeCount} nodes) is available for video generation.`,
        tone: 'purple',
        entityType: 'workflow',
        entityId: imported.id,
      });
      respond(res, imported, 201);
    } catch (error) {
      fail(res, error);
    }
  });

  // Delete a Studio-managed workflow (ComfyUI-native ones are read-only).
  router.delete('/workflows/:id', (req: Request, res: Response) => {
    try {
      const ok = comfyWorkflowLibrary.deleteWorkflow(decodeURIComponent(req.params.id));
      if (!ok) return fail(res, 'Workflow not found', 404);
      respond(res, true);
    } catch (error) {
      fail(res, error);
    }
  });

  // Text-to-video generation
  router.post('/text-to-video', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, videoTextToVideoRequestSchema, req.body);
      if (!body) return;
      const { modelId, prompt, negativePrompt, params, runtime } = body;

      // Validated as a provider id; the resolver narrows to the local runtimes it can serve.
      const match = await resolveVideoModel(adapterRegistry, modelId, runtime as RuntimeType | undefined);
      if (!match) {
        return fail(res, `Video model not found: ${modelId}`, 404);
      }

      if (match.model.modality !== 'video') {
        return fail(res, `Model ${modelId} does not support video generation`, 400);
      }

      if (!match.adapter.isConnected()) {
        return fail(res, `${match.model.runtime} adapter not connected`, 503);
      }

      const result = await match.adapter.textToVideo(modelId, prompt, params as VideoGenerationParams, negativePrompt ?? null);
      addActivity({
        type: 'runtime.video.completed',
        title: 'Video generation completed',
        message: `ComfyUI rendered ${result.frames} frames with ${modelId}.`,
        tone: 'purple',
        entityType: 'runtime',
        entityId: String(match.model.runtime),
      });
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  // Image-to-video generation
  router.post('/image-to-video', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, videoImageToVideoRequestSchema, req.body);
      if (!body) return;
      const { modelId, prompt, negativePrompt, referenceImage, params, runtime } = body;

      // Validated as a provider id; the resolver narrows to the local runtimes it can serve.
      const match = await resolveVideoModel(adapterRegistry, modelId, runtime as RuntimeType | undefined);
      if (!match) {
        return fail(res, `Video model not found: ${modelId}`, 404);
      }

      if (match.model.modality !== 'video') {
        return fail(res, `Model ${modelId} does not support video generation`, 400);
      }

      if (!match.adapter.isConnected()) {
        return fail(res, `${match.model.runtime} adapter not connected`, 503);
      }

      const result = await match.adapter.imageToVideo(modelId, prompt, negativePrompt ?? null, referenceImage, params as VideoGenerationParams);
      addActivity({
        type: 'runtime.video.completed',
        title: 'Image-to-video completed',
        message: `ComfyUI rendered ${result.frames} frames with ${modelId}.`,
        tone: 'purple',
        entityType: 'runtime',
        entityId: String(match.model.runtime),
      });
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}

