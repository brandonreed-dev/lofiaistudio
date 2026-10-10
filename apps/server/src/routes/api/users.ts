import { Router } from 'express';
import type { User } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';

/**
 * Users routes.
 *
 * Extracted from the legacy `registerApiRoutes` monolith (v0.2.0 routing
 * refactor). Mounted at `/users` and gated behind owner/admin auth by
 * `createApiRouter` when auth is enforced.
 */
export function createUsersRouter(): Router {
  const router = Router();
  const helpers = createApiRouteHelpers(router);

  // CRUD at the mount root: GET /, POST /, PUT /:id, DELETE /:id
  helpers.createCrudRoutes<User>('/', 'users');

  return router;
}
