import { Router } from 'express';
import type { Request, Response } from 'express';
import { videoImageToVideoRequestSchema, videoTextToVideoRequestSchema } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import type { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import { runStudioResponse } from '../../responses.js';
import { measureUsage } from '../../services/usage/usageRecorder.js';
import { withUsageFields } from '../../services/activity/usageActivity.js';
import { createApiRouteHelpers } from './context.js';
import { registerComfyWorkflowRoutes } from './comfyWorkflowRoutes.js';

/**
 * Video generation routes (text-to-video & image-to-video) plus the saved
 * ComfyUI workflow library the panel selects from.
 *
 * Mounted at `/video`, so the public paths are `POST /api/video/text-to-video`,
 * `POST /api/video/image-to-video`, `GET /api/video/workflows`, etc. Generation goes
 * through `runStudioResponse` like images and text, so a provider that offers video
 * serves the request without the route knowing anything about it.
 * The workflow endpoints share the same `ComfyWorkflowLibrary` instance as
 * `/api/image/workflows` and `/api/3d/workflows` — one `workflows/comfyui/` dir,
 * one ComfyUI-native scan.
 */

export interface VideoRouterDeps {
  adapterRegistry: AdapterRegistry;
  cloudAdapterRegistry: CloudAdapterRegistry;
  /** Dynamically-provided request builders/extractors from the shared package. */
  loadShared: () => Promise<any>;
}

export function createVideoRouter(deps: VideoRouterDeps): Router {
  const router = Router();
  const { adapterRegistry, cloudAdapterRegistry, loadShared } = deps;
  const { respond, fail, parseBody, addActivity } = createApiRouteHelpers(router);

  // ── Saved ComfyUI workflows (API-format JSON) ────────────────────────
  //
  // One `workflows/comfyui/` directory serves every modality, so the three
  // handlers live in comfyWorkflowRoutes.ts rather than in each router.
  registerComfyWorkflowRoutes(
    router,
    { respond, fail, parseBody, addActivity },
    {
      purpose: 'video generation',
      tone: 'purple',
    },
  );

  // Text-to-video generation
  router.post('/text-to-video', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, videoTextToVideoRequestSchema, req.body);
      if (!body) return;
      const { modelId, prompt, negativePrompt, params, runtime } = body;

      const { result } = await measureUsage(
        {
          modality: 'video',
          operation: 'text-to-video',
          source: 'api',
          modelId,
          runtime: (value) => value.studioResponse.provider ?? value.studioResponse.runtime ?? runtime,
          units: 1,
          onRecord: (usage, measured) => {
            const failed = usage.status === 'failed';
            addActivity(
              withUsageFields(usage, {
                type: 'runtime.video.completed',
                title: failed ? 'Video generation failed' : 'Video generation completed',
                message: failed
                  ? `${modelId} failed: ${usage.error ?? 'unknown error'}`
                  : `${usage.runtime ?? 'local'} rendered ${measured?.result.frames ?? 0} frames with ${modelId}.`,
                tone: failed ? 'red' : 'purple',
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
            shared.videoToResponseRequest({ modelId, prompt, negativePrompt, params, runtime }),
            {},
            cloudAdapterRegistry,
          );
          const result = shared.responseVideo(studioResponse);
          if (!result) throw new Error('Video generation returned no video');
          return { studioResponse, result };
        },
      );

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

      const { result } = await measureUsage(
        {
          modality: 'video',
          operation: 'image-to-video',
          source: 'api',
          modelId,
          runtime: (value) => value.studioResponse.provider ?? value.studioResponse.runtime ?? runtime,
          units: 1,
          onRecord: (usage, measured) => {
            const failed = usage.status === 'failed';
            addActivity(
              withUsageFields(usage, {
                type: 'runtime.video.completed',
                title: failed ? 'Image-to-video failed' : 'Image-to-video completed',
                message: failed
                  ? `${modelId} failed: ${usage.error ?? 'unknown error'}`
                  : `${usage.runtime ?? 'local'} rendered ${measured?.result.frames ?? 0} frames with ${modelId}.`,
                tone: failed ? 'red' : 'purple',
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
            shared.videoToResponseRequest({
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
          const result = shared.responseVideo(studioResponse);
          if (!result) throw new Error('Video generation returned no video');
          return { studioResponse, result };
        },
      );

      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
