import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdapterRegistry } from '../../adapters/index.js';
import { runStudioResponse } from '../../responses.js';
import { createApiRouteHelpers } from './context.js';

/**
 * 3D model generation routes (text-to-3D & image-to-3D).
 *
 * Mounted at `/3d`, so the public paths are `POST /api/3d/text-to-3d` and
 * `POST /api/3d/image-to-3d`.
 */

export interface Model3DRouterDeps {
  adapterRegistry: AdapterRegistry;
  /** Dynamically-provided request builders/extractors from the shared package. */
  loadShared: () => Promise<any>;
}

export function createModel3DRouter(deps: Model3DRouterDeps): Router {
  const router = Router();
  const { respond, fail, addActivity } = createApiRouteHelpers(router);
  const { adapterRegistry, loadShared } = deps;

  // Text-to-3D generation
  router.post('/text-to-3d', async (req: Request, res: Response) => {
    try {
      const { modelId, prompt, negativePrompt, params } = req.body as {
        modelId: string;
        prompt: string;
        negativePrompt: string | null;
        params: import('@lofiaistudio/shared').Model3DGenerationParams;
      };

      const studioResponse = await runStudioResponse(
        adapterRegistry,
        (await loadShared()).model3DToResponseRequest({ modelId, prompt, negativePrompt, params })
      );
      const result = (await loadShared()).responseModel3D(studioResponse);
      addActivity({
        type: 'runtime.3d.completed',
        title: '3D model generation completed',
        message: `${studioResponse.runtime ?? 'local'} generated ${result.modelFiles.length} 3D model${result.modelFiles.length === 1 ? '' : 's'}.`,
        tone: 'amber',
        entityType: 'runtime',
        entityId: studioResponse.runtime ?? 'local',
      });
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  // Image-to-3D generation
  router.post('/image-to-3d', async (req: Request, res: Response) => {
    try {
      const { modelId, prompt, negativePrompt, referenceImage, params } = req.body as {
        modelId: string;
        prompt: string;
        negativePrompt: string | null;
        referenceImage: string;
        params: import('@lofiaistudio/shared').Model3DGenerationParams;
      };

      const studioResponse = await runStudioResponse(
        adapterRegistry,
        (await loadShared()).model3DToResponseRequest({ modelId, prompt, negativePrompt, referenceImage, params })
      );
      const result = (await loadShared()).responseModel3D(studioResponse);
      addActivity({
        type: 'runtime.3d.completed',
        title: 'Image-to-3D completed',
        message: `${studioResponse.runtime ?? 'local'} generated a 3D model from an image with ${modelId}.`,
        tone: 'amber',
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
