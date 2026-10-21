import { Router } from 'express';
import { createApiRouteHelpers } from './context.js';
import { readSystemResources } from '../../services/systemResources.js';

/**
 * Host resource readings for the Dashboard's Resources card.
 *
 * Read-only and local-only. The route exists because the browser cannot ask the
 * host for machine RAM, CPU counters, or the filesystem's free space.
 */

export interface SystemRouterDeps {
  readResources?: typeof readSystemResources;
}

export function createSystemRouter(deps: SystemRouterDeps = {}): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);
  const readResources = deps.readResources ?? readSystemResources;

  router.get('/resources', async (_req, res) => {
    try {
      respond(res, await readResources());
    } catch (error) {
      fail(res, `Failed to read system resources: ${error instanceof Error ? error.message : String(error)}`);
    }
  });

  return router;
}
