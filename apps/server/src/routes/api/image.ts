import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdapterRegistry } from '../../adapters/index.js';
import { runStudioResponse } from '../../responses.js';
import { comfyWorkflowLibrary } from '../../services/comfyWorkflowLibrary.js';
import { createApiRouteHelpers } from './context.js';

/**
 * Image generation routes (text-to-image & image-to-image) plus the saved
 * ComfyUI workflow library the panel selects from.
 *
 * Mounted at `/image`, so the public paths are `POST /api/image/text-to-image`,
 * `POST /api/image/image-to-image`, `GET /api/image/workflows`, etc.
 * The workflow endpoints share the same `ComfyWorkflowLibrary` instance as
 * `/api/3d/workflows` — one `workflows/comfyui/` dir, one ComfyUI-native scan.
 */

export interface ImageRouterDeps {
  adapterRegistry: AdapterRegistry;
  /** Dynamically-provided request builders/extractors from the shared package. */
  loadShared: () => Promise<any>;
}

export function createImageRouter(deps: ImageRouterDeps): Router {
  const router = Router();
  const { respond, fail, addActivity } = createApiRouteHelpers(router);
  const { adapterRegistry, loadShared } = deps;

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
      const { name, workflow } = req.body as { name?: string; workflow?: unknown };
      if (!workflow) {
        return fail(res, 'workflow (the ComfyUI workflow JSON) is required', 400);
      }
      const imported = comfyWorkflowLibrary.importWorkflow(name || 'imported_workflow', workflow);
      addActivity({
        type: 'workflow.imported',
        title: 'ComfyUI workflow imported',
        message: `${imported.name} (${imported.nodeCount} nodes) is available for image generation.`,
        tone: 'pink',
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

  // Text-to-image generation
  router.post('/text-to-image', async (req: Request, res: Response) => {
    try {
      const { modelId, prompt, negativePrompt, params, runtime } = req.body as {
        modelId: string;
        prompt: string;
        negativePrompt: string | null;
        params: import('@lofiaistudio/shared').ImageGenerationParams;
        /** Optional provider/runtime opt-in (e.g. 'unsloth', 'comfyui'). */
        runtime?: import('@lofiaistudio/shared').RuntimeType;
      };

      const studioResponse = await runStudioResponse(
        adapterRegistry,
        (await loadShared()).imageToResponseRequest({ modelId, prompt, negativePrompt, params, runtime })
      );
      const result = (await loadShared()).responseImages(studioResponse);
      addActivity({
        type: 'runtime.image.completed',
        title: 'Image generation completed',
        message: `${studioResponse.runtime ?? 'local'} generated ${result.images.length} image${result.images.length === 1 ? '' : 's'}.`,
        tone: 'pink',
        entityType: 'runtime',
        entityId: studioResponse.runtime ?? 'local',
      });
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  // Image-to-image transformation
  router.post('/image-to-image', async (req: Request, res: Response) => {
    try {
      const { modelId, prompt, negativePrompt, referenceImage, params, runtime } = req.body as {
        modelId: string;
        prompt: string;
        negativePrompt: string | null;
        referenceImage: string;
        params: import('@lofiaistudio/shared').ImageGenerationParams;
        /** Optional provider/runtime opt-in (e.g. 'unsloth', 'comfyui'). */
        runtime?: import('@lofiaistudio/shared').RuntimeType;
      };

      const studioResponse = await runStudioResponse(
        adapterRegistry,
        (await loadShared()).imageToResponseRequest({ modelId, prompt, negativePrompt, referenceImage, params, runtime })
      );
      const result = (await loadShared()).responseImages(studioResponse);
      addActivity({
        type: 'runtime.image.completed',
        title: 'Image transformation completed',
        message: `${studioResponse.runtime ?? 'local'} transformed an image with ${modelId}.`,
        tone: 'pink',
        entityType: 'runtime',
        entityId: studioResponse.runtime ?? 'local',
      });
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
