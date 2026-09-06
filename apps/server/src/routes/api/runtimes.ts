import { Router } from 'express';
import type { AdapterRegistry } from '../../adapters/index.js';
import { createApiRouteHelpers } from './context.js';

/**
 * Runtime connection & status routes.
 *
 * Extracted from the legacy `registerApiRoutes` monolith. Mounted at
 * `/runtimes` so the public paths are `GET /api/runtimes` and
 * `POST /api/runtimes/connect`.
 */

export interface RuntimesRouterDeps {
  adapterRegistry: AdapterRegistry;
}

export function createRuntimesRouter(deps: RuntimesRouterDeps): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);
  const { adapterRegistry } = deps;

  // GET /api/runtimes — list the status of every registered runtime adapter.
  router.get('/', async (_req, res) => {
    try {
      const statuses = await adapterRegistry.getStatuses();
      respond(res, statuses);
    } catch (error) {
      fail(res, error);
    }
  });

  // POST /api/runtimes/connect — connect to all registered runtimes.
  router.post('/connect', async (_req, res) => {
    try {
      const statuses = await adapterRegistry.connectAll();
      respond(res, statuses);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
