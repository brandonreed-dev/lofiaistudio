import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdapterRegistry } from '../../adapters/index.js';
import { runStudioResponse } from '../../responses.js';
import { createApiRouteHelpers } from './context.js';

/**
 * Image generation routes (text-to-image & image-to-image).
 *
 * Mounted at `/image`, so the public paths are `POST /api/image/text-to-image`
 * and `POST /api/image/image-to-image`.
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

  // Text-to-image generation
  router.post('/text-to-image', async (req: Request, res: Response) => {
    try {
      const { modelId, prompt, negativePrompt, params } = req.body as {
        modelId: string;
        prompt: string;
        negativePrompt: string | null;
        params: import('@lofiaistudio/shared').ImageGenerationParams;
      };

      const studioResponse = await runStudioResponse(
        adapterRegistry,
        (await loadShared()).imageToResponseRequest({ modelId, prompt, negativePrompt, params })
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
      const { modelId, prompt, negativePrompt, referenceImage, params } = req.body as {
        modelId: string;
        prompt: string;
        negativePrompt: string | null;
        referenceImage: string;
        params: import('@lofiaistudio/shared').ImageGenerationParams;
      };

      const studioResponse = await runStudioResponse(
        adapterRegistry,
        (await loadShared()).imageToResponseRequest({ modelId, prompt, negativePrompt, referenceImage, params })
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
