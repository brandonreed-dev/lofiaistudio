import { Router } from 'express';
import type { Request, Response } from 'express';
import { model3DImageTo3DRequestSchema, model3DTextTo3DRequestSchema } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { runStudioResponse } from '../../responses.js';
import { measureUsage } from '../../services/usage/usageRecorder.js';
import { withUsageFields } from '../../services/activity/usageActivity.js';
import { createApiRouteHelpers } from './context.js';
import { registerComfyWorkflowRoutes } from './comfyWorkflowRoutes.js';

/**
 * 3D model generation routes (text-to-3D & image-to-3D) plus the saved
 * ComfyUI workflow library the panel selects from.
 *
 * Mounted at `/3d`, so the public paths are `POST /api/3d/text-to-3d`,
 * `POST /api/3d/image-to-3d`, `GET /api/3d/workflows`, etc.
 */

export interface Model3DRouterDeps {
  adapterRegistry: AdapterRegistry;
  /** Dynamically-provided request builders/extractors from the shared package. */
  loadShared: () => Promise<any>;
}

export function createModel3DRouter(deps: Model3DRouterDeps): Router {
  const router = Router();
  const { respond, fail, parseBody, addActivity } = createApiRouteHelpers(router);
  const { adapterRegistry, loadShared } = deps;

  // ── Saved ComfyUI workflows (API-format JSON) ────────────────────────
  //
  // One `workflows/comfyui/` directory serves every modality, so the three
  // handlers live in comfyWorkflowRoutes.ts rather than in each router.
  registerComfyWorkflowRoutes(
    router,
    { respond, fail, parseBody, addActivity },
    {
      purpose: '3D generation',
      tone: 'green',
    },
  );

  // Text-to-3D generation
  router.post('/text-to-3d', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, model3DTextTo3DRequestSchema, req.body);
      if (!body) return;
      const { modelId, prompt, negativePrompt, params, runtime } = body;

      const { result } = await measureUsage(
        {
          modality: '3d',
          operation: 'text-to-3d',
          source: 'api',
          modelId,
          runtime: (value) => value.studioResponse.runtime ?? runtime,
          units: (value) => value.result.modelFiles.length,
          onRecord: (usage) => {
            const failed = usage.status === 'failed';
            const count = usage.units ?? 0;
            addActivity(
              withUsageFields(usage, {
                type: 'runtime.3d.completed',
                title: failed ? '3D model generation failed' : '3D model generation completed',
                message: failed
                  ? `${modelId} failed: ${usage.error ?? 'unknown error'}`
                  : `${usage.runtime ?? 'local'} generated ${count} 3D model${count === 1 ? '' : 's'}.`,
                tone: failed ? 'red' : 'amber',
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
            shared.model3DToResponseRequest({ modelId, prompt, negativePrompt, params, runtime }),
          );
          return { studioResponse, result: shared.responseModel3D(studioResponse) };
        },
      );
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  // Image-to-3D generation
  router.post('/image-to-3d', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, model3DImageTo3DRequestSchema, req.body);
      if (!body) return;
      const { modelId, prompt, negativePrompt, referenceImage, params, runtime } = body;

      const { result } = await measureUsage(
        {
          modality: '3d',
          operation: 'image-to-3d',
          source: 'api',
          modelId,
          runtime: (value) => value.studioResponse.runtime ?? runtime,
          units: (value) => value.result.modelFiles.length,
          onRecord: (usage) => {
            const failed = usage.status === 'failed';
            addActivity(
              withUsageFields(usage, {
                type: 'runtime.3d.completed',
                title: failed ? 'Image-to-3D failed' : 'Image-to-3D completed',
                message: failed
                  ? `${modelId} failed: ${usage.error ?? 'unknown error'}`
                  : `${usage.runtime ?? 'local'} generated a 3D model from an image with ${modelId}.`,
                tone: failed ? 'red' : 'amber',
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
            shared.model3DToResponseRequest({
              modelId,
              prompt,
              negativePrompt,
              referenceImage,
              params,
              runtime,
            }),
          );
          return { studioResponse, result: shared.responseModel3D(studioResponse) };
        },
      );
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
