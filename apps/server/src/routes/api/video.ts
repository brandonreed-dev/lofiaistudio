import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdapterRegistry } from '../../adapters/index.js';
import { resolveVideoModel } from './modelResolver.js';
import { createApiRouteHelpers } from './context.js';

/**
 * Video generation routes (text-to-video & image-to-video).
 *
 * Mounted at `/video`, so the public paths are `POST /api/video/text-to-video`
 * and `POST /api/video/image-to-video`. Video models are resolved through the
 * shared modality-aware resolver (the local runtime adapter must support the
 * `video` modality and be connected).
 */

export interface VideoRouterDeps {
  adapterRegistry: AdapterRegistry;
}

export function createVideoRouter(deps: VideoRouterDeps): Router {
  const router = Router();
  const { adapterRegistry } = deps;
  const { respond, fail, addActivity } = createApiRouteHelpers(router);

  // Text-to-video generation
  router.post('/text-to-video', async (req: Request, res: Response) => {
    try {
      const { modelId, prompt, params, runtime } = req.body as {
        modelId: string;
        prompt: string;
        params: import('@lofiaistudio/shared').VideoGenerationParams;
        runtime?: import('@lofiaistudio/shared').RuntimeType;
      };

      const match = await resolveVideoModel(adapterRegistry, modelId, runtime);
      if (!match) {
        return fail(res, `Video model not found: ${modelId}`, 404);
      }

      if (match.model.modality !== 'video') {
        return fail(res, `Model ${modelId} does not support video generation`, 400);
      }

      if (!match.adapter.isConnected()) {
        return fail(res, `${match.model.runtime} adapter not connected`, 503);
      }

      const result = await match.adapter.textToVideo(modelId, prompt, params);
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
      const { modelId, prompt, referenceImage, params, runtime } = req.body as {
        modelId: string;
        prompt: string;
        referenceImage: string;
        params: import('@lofiaistudio/shared').VideoGenerationParams;
        runtime?: import('@lofiaistudio/shared').RuntimeType;
      };

      const match = await resolveVideoModel(adapterRegistry, modelId, runtime);
      if (!match) {
        return fail(res, `Video model not found: ${modelId}`, 404);
      }

      if (match.model.modality !== 'video') {
        return fail(res, `Model ${modelId} does not support video generation`, 400);
      }

      if (!match.adapter.isConnected()) {
        return fail(res, `${match.model.runtime} adapter not connected`, 503);
      }

      const result = await match.adapter.imageToVideo(modelId, prompt, referenceImage, params);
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
