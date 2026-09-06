import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdapterRegistry } from '../../adapters/index.js';
import type { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import { runStudioResponse } from '../../responses.js';
import { createApiRouteHelpers } from './context.js';

/**
 * Text generation routes (chat completion + completion).
 *
 * Mounted at `/text`, so the public paths are `POST /api/text/chat` and
 * `POST /api/text/complete`.
 */

export interface TextRouterDeps {
  adapterRegistry: AdapterRegistry;
  cloudAdapterRegistry: CloudAdapterRegistry;
  /** Dynamically-provided request builders/extractors from the shared package. */
  loadShared: () => Promise<any>;
}

export function createTextRouter(deps: TextRouterDeps): Router {
  const router = Router();
  const { respond, fail, addActivity } = createApiRouteHelpers(router);
  const { adapterRegistry, cloudAdapterRegistry, loadShared } = deps;

  // Chat completion
  router.post('/chat', async (req: Request, res: Response) => {
    try {
      const { modelId, messages, params, provider } = req.body as {
        modelId: string;
        messages: import('@lofiaistudio/shared').ChatMessage[];
        params: import('@lofiaistudio/shared').TextGenerationParams;
        /** Optional explicit cloud provider opt-in (e.g. 'openrouter'). */
        provider?: string;
      };

      const { chatToResponseRequest, responseOutputText } = await loadShared();
      const request = chatToResponseRequest({ modelId, messages, params });
      if (provider) request.provider = provider;
      const studioResponse = await runStudioResponse(
        adapterRegistry,
        request,
        {},
        cloudAdapterRegistry
      );
      const result = responseOutputText(studioResponse);
      addActivity({
        type: 'runtime.text.completed',
        title: 'Text generation completed',
        message: `${studioResponse.runtime ?? 'local'} completed a chat request with ${modelId}.`,
        tone: 'green',
        entityType: 'runtime',
        entityId: studioResponse.runtime ?? 'local',
      });
      respond(res, { text: result });
    } catch (error) {
      fail(res, error);
    }
  });

  // Completion
  router.post('/complete', async (req: Request, res: Response) => {
    try {
      const { modelId, prompt, params, provider } = req.body as {
        modelId: string;
        prompt: string;
        params: import('@lofiaistudio/shared').TextGenerationParams;
        provider?: string;
      };

      const request = (await loadShared()).completionToResponseRequest({ modelId, prompt, params });
      if (provider) request.provider = provider;
      const studioResponse = await runStudioResponse(
        adapterRegistry,
        request,
        {},
        cloudAdapterRegistry
      );
      const result = (await loadShared()).responseOutputText(studioResponse);
      addActivity({
        type: 'runtime.text.completed',
        title: 'Text completion completed',
        message: `${studioResponse.runtime ?? 'local'} completed a prompt with ${modelId}.`,
        tone: 'green',
        entityType: 'runtime',
        entityId: studioResponse.runtime ?? 'local',
      });
      respond(res, { text: result });
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
