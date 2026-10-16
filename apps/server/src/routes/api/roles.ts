import { Router } from 'express';
import type { RoleDefinition } from '@lofiaistudio/shared';
import { ensureBuiltInRoles, roleDefinitionProblem } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import { roleRepository } from '../../services/repositories/index.js';

/**
 * Role definitions — the permission matrix the Users panel's Roles tab edits.
 *
 * Mounted at `/roles` and gated behind owner/admin auth by `createApiRouter`
 * when auth is enforced, exactly like `/users` and `/organizations`.
 *
 * The CRUD is the generic `createCrudRoutes` surface; what this module adds is
 * the **built-in seed**. The four roles the app understands (`owner`, `admin`,
 * `member`, `viewer`) come from `ROLE_NAMES` in `@lofiaistudio/shared`, and a
 * fresh install has no rows for them, so a middleware inserts the missing ones
 * before any request is served. That is why the tab is never empty and why a
 * later catalogue addition (a fifth role) appears without a migration.
 *
 * `POST /reset` restores the default permissions, which is the "Reset defaults"
 * action the Roles tab offers — the prototype this replaces only rebuilt a
 * `useState`, so nothing survived a reload.
 */

/**
 * A role body must name a real role and only touch capabilities the UI renders.
 *
 * On update the stored row is merged in, so a partial patch is judged against
 * the row it would produce. A patch that carries no `name` and matches no stored
 * row is left alone — the route's own 404 is the honest answer there, not a 400
 * about a missing name the caller never had to send.
 */
function validateRole(body: Record<string, unknown>, existing?: RoleDefinition): string | undefined {
  if (!existing && body.name === undefined) return undefined;
  return roleDefinitionProblem({ ...existing, ...body });
}

export function createRolesRouter(): Router {
  const router = Router();
  const helpers = createApiRouteHelpers(router);

  // Seed the built-ins before any handler reads the collection, so `GET /roles`
  // is populated on a fresh install and a `PUT` can never 404 for a role the
  // catalogue declares.
  router.use((_req, _res, next) => {
    const stored = roleRepository.list();
    const reconciled = ensureBuiltInRoles(stored, new Date().toISOString());
    for (const role of reconciled) {
      if (!stored.some((existing) => existing.name === role.name)) roleRepository.add(role);
    }
    next();
  });

  // CRUD at the mount root: GET /, POST /, PUT /:id, DELETE /:id
  helpers.createCrudRoutes<RoleDefinition>('/', 'roles', validateRole);

  // Restore the built-in permission defaults for every known role. Registered
  // after the CRUD so it cannot be read as an `:id` (the CRUD only claims `/`
  // and `/:id`, and this is `/reset`, which is neither).
  router.post('/reset', (_req, res) => {
    const now = helpers.now();
    const stored = roleRepository.list();
    for (const role of ensureBuiltInRoles([], now)) {
      const existing = stored.find((row) => row.name === role.name);
      if (existing) {
        roleRepository.update(existing.id, {
          description: role.description,
          permissions: role.permissions,
          updatedAt: now,
        } as Partial<RoleDefinition>);
      } else {
        roleRepository.add(role);
      }
    }
    helpers.respond(res, roleRepository.list());
  });

  return router;
}
