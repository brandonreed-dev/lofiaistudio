import { Router } from 'express';
import type { UserSessionsResponse } from '@lofiaistudio/shared';
import { listSessionsForUser, toSessionSummary } from '../../services/auth/index.js';
import { userRepository } from '../../services/repositories/index.js';
import { createApiRouteHelpers } from './context.js';

/**
 * Every live session, in one read.
 *
 * `GET /api/users/:id/sessions` answers one account at a time, so the Users panel's
 * "Active sessions" figure would otherwise need a request per account. This is the
 * read-only whole-collection route instead — the `organizationMembers` precedent —
 * and it is what makes that figure a measurement rather than a guess.
 *
 * It never serializes `tokenHash`: the rows go through `toSessionSummary`, the same
 * pick the per-user route uses.
 */
export function createUserSessionsRouter(): Router {
  const router = Router();
  const helpers = createApiRouteHelpers(router);

  router.get('/', (_req, res) => {
    try {
      const users = userRepository.list();
      const sessions = users
        .flatMap((user) => listSessionsForUser(user.id))
        .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
      const response: UserSessionsResponse = { sessions: sessions.map(toSessionSummary) };
      helpers.respond(res, response);
    } catch (error) {
      helpers.fail(res, error);
    }
  });

  return router;
}
