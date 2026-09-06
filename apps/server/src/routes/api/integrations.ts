import { Router } from 'express';
import type { Integration } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';

/**
 * Integration CRUD routes.
 *
 * Mounted at `/integrations`, so the public paths are
 * `GET/POST /integrations` and `GET/PUT/DELETE /integrations/:id`.
 */

export function createIntegrationsRouter(): Router {
  const router = Router();
  const { createCrudRoutes } = createApiRouteHelpers(router);
  createCrudRoutes<Integration>('/', 'integrations');
  return router;
}
