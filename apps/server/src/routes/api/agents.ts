import { Router } from 'express';
import type { Agent } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';

/**
 * Agent CRUD routes.
 *
 * Mounted at `/agents`, so the public paths are `GET/POST /agents` and
 * `GET/PUT/DELETE /agents/:id`.
 */

export function createAgentsRouter(): Router {
  const router = Router();
  const { createCrudRoutes } = createApiRouteHelpers(router);
  createCrudRoutes<Agent>('/', 'agents');
  return router;
}
