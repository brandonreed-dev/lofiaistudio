import { Router } from 'express';
import type { Request, Response } from 'express';
import { imageImageToImageRequestSchema, imageTextToImageRequestSchema } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import type { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import { runStudioResponse } from '../../responses.js';
import { measureUsage } from '../../services/usage/usageRecorder.js';
import { withUsageFields } from '../../services/activity/usageActivity.js';
import { createApiRouteHelpers } from './context.js';
import { registerComfyWorkflowRoutes } from './comfyWorkflowRoutes.js';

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
  /** Cloud providers, so an explicitly-chosen one can serve the request. */
  cloudAdapterRegistry: CloudAdapterRegistry;
  /** Dynamically-provided request builders/extractors from the shared package. */
  loadShared: () => Promise<any>;
}

export function createImageRouter(deps: ImageRouterDeps): Router {
  const router = Router();
  const { respond, fail, parseBody, addActivity } = createApiRouteHelpers(router);
  const { adapterRegistry, cloudAdapterRegistry, loadShared } = deps;

  // ── Saved ComfyUI workflows (API-format JSON) ────────────────────────
  //
  // One `workflows/comfyui/` directory serves every modality, so the three
  // handlers live in comfyWorkflowRoutes.ts rather than in each router.
  registerComfyWorkflowRoutes(
    router,
    { respond, fail, parseBody, addActivity },
    {
      purpose: 'image generation',
      tone: 'pink',
    },
  );

  // Text-to-image generation
  router.post('/text-to-image', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, imageTextToImageRequestSchema, req.body);
      if (!body) return;
      const { modelId, prompt, negativePrompt, params, runtime } = body;

      const { result } = await measureUsage(
        {
          modality: 'image',
          operation: 'text-to-image',
          source: 'api',
          modelId,
          runtime: (value) => value.studioResponse.runtime ?? runtime,
          units: (value) => value.result.images.length,
          onRecord: (usage) => {
            const failed = usage.status === 'failed';
            const count = usage.units ?? 0;
            addActivity(
              withUsageFields(usage, {
                type: 'runtime.image.completed',
                title: failed ? 'Image generation failed' : 'Image generation completed',
                message: failed
                  ? `${modelId} failed: ${usage.error ?? 'unknown error'}`
                  : `${usage.runtime ?? 'local'} generated ${count} image${count === 1 ? '' : 's'}.`,
                tone: failed ? 'red' : 'pink',
                status: failed ? 'error' : 'success',
                entityType: 'runtime',
                entityId: usage.runtime ?? 'local',
              }),
            );
          },
        },
        async () => {
          const shared = await loadShared();
          const studioResponse = await runStudioResponse(
            adapterRegistry,
            shared.imageToResponseRequest({ modelId, prompt, negativePrompt, params, runtime }),
            {},
            cloudAdapterRegistry,
          );
          return { studioResponse, result: shared.responseImages(studioResponse) };
        },
      );
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  // Image-to-image transformation
  router.post('/image-to-image', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, imageImageToImageRequestSchema, req.body);
      if (!body) return;
      const { modelId, prompt, negativePrompt, referenceImage, params, runtime } = body;

      const { result } = await measureUsage(
        {
          modality: 'image',
          operation: 'image-to-image',
          source: 'api',
          modelId,
          runtime: (value) => value.studioResponse.runtime ?? runtime,
          units: (value) => value.result.images.length,
          onRecord: (usage) => {
            const failed = usage.status === 'failed';
            addActivity(
              withUsageFields(usage, {
                type: 'runtime.image.completed',
                title: failed ? 'Image transformation failed' : 'Image transformation completed',
                message: failed
                  ? `${modelId} failed: ${usage.error ?? 'unknown error'}`
                  : `${usage.runtime ?? 'local'} transformed an image with ${modelId}.`,
                tone: failed ? 'red' : 'pink',
                status: failed ? 'error' : 'success',
                entityType: 'runtime',
                entityId: usage.runtime ?? 'local',
              }),
            );
          },
        },
        async () => {
          const shared = await loadShared();
          const studioResponse = await runStudioResponse(
            adapterRegistry,
            shared.imageToResponseRequest({
              modelId,
              prompt,
              negativePrompt,
              referenceImage,
              params,
              runtime,
            }),
            {},
            cloudAdapterRegistry,
          );
          return { studioResponse, result: shared.responseImages(studioResponse) };
        },
      );
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
