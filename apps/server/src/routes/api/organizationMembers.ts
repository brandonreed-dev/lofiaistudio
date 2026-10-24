import { Router } from 'express';
import { createApiRouteHelpers } from './context.js';
import { organizationMemberRepository } from '../../services/repositories/index.js';

/**
 * Every organization membership, in one read.
 *
 * The Users panel renders each account's organizations, and
 * `GET /api/organizations/:orgId/members` answers one organization at a time — so
 * the panel would need a request per organization to draw a column of chips. This
 * is the read-only whole-collection route instead, the `skillVersions` /
 * `agentRuns` precedent: a collection the panel reads in full and never writes
 * through (members are added and removed through the organization's own routes,
 * which is where the org id is part of the address).
 *
 * Mounted at `/organizationMembers` and gated with `/organizations`, since it
 * exposes the same rows.
 */
export function createOrganizationMembersRouter(): Router {
  const router = Router();
  const helpers = createApiRouteHelpers(router);

  router.get('/', (_req, res) => {
    try {
      helpers.respond(res, organizationMemberRepository.list());
    } catch (error) {
      helpers.fail(res, error);
    }
  });

  return router;
}
