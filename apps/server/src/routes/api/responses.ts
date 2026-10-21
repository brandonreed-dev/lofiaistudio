import { Router } from 'express';
import type { Request, Response } from 'express';
import type { Modality, StudioResponseRequest } from '@lofiaistudio/shared';
import { studioResponseRequestSchema } from '@lofiaistudio/shared';
import type { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import type { AdapterRegistry } from '../../adapters/index.js';
import { runStudioResponse } from '../../responses.js';
import { measureUsage, tokensFromStudioUsage } from '../../services/usage/usageRecorder.js';
import { createApiRouteHelpers } from './context.js';

/**
 * Generic Studio response route.
 *
 * Mounted at `/responses`, so the public path is `POST /api/responses`. The
 * modality is derived from the request payload (`providerOptions.localai.modality`
 * or `request.modality`).
 */

export interface ResponsesRouterDeps {
  adapterRegistry: AdapterRegistry;
  cloudAdapterRegistry: CloudAdapterRegistry;
}

export function createResponsesRouter(deps: ResponsesRouterDeps): Router {
  const router = Router();
  const { respond, fail, parseBody } = createApiRouteHelpers(router);
  const { adapterRegistry, cloudAdapterRegistry } = deps;

  router.post('/', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, studioResponseRequestSchema, req.body);
      if (!body) return;

      const response = await measureUsage(
        {
          modality: (body.modality ?? 'text') as Modality,
          operation: 'response',
          source: 'api',
          modelId: body.model,
          runtime: (value) => value.runtime ?? value.provider,
          tokens: (value) => tokensFromStudioUsage(value.usage),
        },
        () => runStudioResponse(adapterRegistry, body as StudioResponseRequest, {}, cloudAdapterRegistry),
      );
      respond(res, response);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
