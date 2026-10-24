import { Router } from 'express';
import type { Request, Response } from 'express';
import type { User, UserSessionsResponse } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import type { AuthenticatedRequest } from './authMiddleware.js';
import {
  getSecurityPolicy,
  getSessionByToken,
  listSessionsForUser,
  revokeAllSessions,
  revokeSession,
  toSessionSummary,
} from '../../services/auth/index.js';
import { userRepository } from '../../services/repositories/index.js';
import { lastAdminProblem, prepareUserCreate, selfWriteProblem, userWriteProblem } from './userWriteGuards.js';

/**
 * Users routes.
 *
 * Extracted from the legacy `registerApiRoutes` monolith (v0.2.0 routing
 * refactor). Mounted at `/users` and gated behind owner/admin auth by
 * `createApiRouter` when auth is enforced.
 *
 * Beyond the generic CRUD it owns three things the collection cannot express:
 *
 * - a **validator** that refuses a role or status outside the unions the rest of
 *   the app compares against;
 * - a **guard** for the two rules that keep the studio administrable (never
 *   remove the last active owner/admin, never remove or disable yourself), which
 *   is enforced here because a UI guard is a courtesy and not a boundary;
 * - **session management** per user, so the panel's Sessions tab and its "sign
 *   out everywhere" are real rather than decorative.
 *
 * An invitation is stamped with `inviteExpiresAt` from the security policy at
 * create time (`prepareUserCreate`), and disabling or removing an account revokes
 * its sessions — a disabled token already fails `requireAuth`'s status filter, but
 * revoking makes the revocation visible in the session list instead of implied.
 */
export function createUsersRouter(): Router {
  const router = Router();
  const helpers = createApiRouteHelpers(router);

  // ── Sessions ────────────────────────────────────────────────────────────
  // Registered before the CRUD so a session path can never be read as an `:id`.
  // (The shapes differ, so this is ordering for clarity rather than necessity.)

  router.get('/:id/sessions', (req: Request, res: Response) => {
    try {
      const user = userRepository.list().find((entry) => entry.id === req.params.id);
      if (!user) return helpers.fail(res, 'User not found', 404);

      const token = (req as AuthenticatedRequest).sessionToken;
      const current = token ? getSessionByToken(token) : undefined;
      const response: UserSessionsResponse = {
        sessions: listSessionsForUser(user.id).map(toSessionSummary),
        // Only when the caller is looking at their own sessions: the panel marks
        // "this device", and saying so for somebody else's row would be a lie.
        ...(current && current.userId === user.id ? { currentSessionId: current.id } : {}),
      };
      helpers.respond(res, response);
    } catch (error) {
      helpers.fail(res, error);
    }
  });

  router.post('/:id/sessions/revoke-all', (req: Request, res: Response) => {
    try {
      const user = userRepository.list().find((entry) => entry.id === req.params.id);
      if (!user) return helpers.fail(res, 'User not found', 404);

      const revoked = revokeAllSessions(user.id);
      helpers.addActivity({
        type: 'users.sessions.revoked',
        title: 'Sessions revoked',
        message: `${revoked} session${revoked === 1 ? '' : 's'} ended for ${user.name}.`,
        tone: 'amber',
        status: 'warning',
        entityType: 'users',
        entityId: user.id,
      });
      helpers.respond(res, { revoked });
    } catch (error) {
      helpers.fail(res, error);
    }
  });

  router.post('/:id/sessions/:sessionId/revoke', (req: Request, res: Response) => {
    try {
      const target = listSessionsForUser(String(req.params.id)).find((session) => session.id === req.params.sessionId);
      if (!target) return helpers.fail(res, 'Session not found', 404);

      revokeSession(target.id);
      helpers.respond(res, true);
    } catch (error) {
      helpers.fail(res, error);
    }
  });

  // ── CRUD ────────────────────────────────────────────────────────────────
  helpers.createCrudRoutes<User>(
    '/',
    'users',
    userWriteProblem,
    ({ action, entity }) => {
      // A disabled or removed account should not keep a live session around.
      if (action === 'deleted' || entity.status !== 'active') revokeAllSessions(entity.id);
    },
    {
      prepare: (record) => prepareUserCreate(record, getSecurityPolicy()),
      guard: (req, action, next, previous) => {
        const actorId = (req as AuthenticatedRequest).user?.id;
        const users = userRepository.list();
        return selfWriteProblem(actorId, action, next) ?? lastAdminProblem(action, next, previous, users) ?? undefined;
      },
    },
  );

  return router;
}
