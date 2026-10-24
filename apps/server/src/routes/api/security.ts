import { Router } from 'express';
import type { Request, Response } from 'express';
import type { SecurityPolicy } from '@lofiaistudio/shared';
import { securityPolicyChanges, securityPolicyProblem } from '@lofiaistudio/shared';
import { getSecurityPolicy, saveSecurityPolicy } from '../../services/auth/index.js';
import { createApiRouteHelpers } from './context.js';

/**
 * The stored security policy — what the Users panel's Security tab edits.
 *
 * Mounted at `/security` and gated behind owner/admin auth by `createApiRouter`
 * when auth is enforced, exactly like `/users`, `/organizations` and `/roles`.
 *
 * It lives on its own route rather than inside the `app` settings record on
 * purpose: the policy can *lower the password floor*, so it must not share the
 * ungated `PUT /api/settings` surface, and one key should have one owner (see
 * `services/auth/securityPolicy.ts`).
 *
 * The validator is the shared `securityPolicyProblem`, so the panel's editor and
 * this route refuse the same values — the rule the roles matrix follows.
 */

export function createSecurityRouter(): Router {
  const router = Router();
  const helpers = createApiRouteHelpers(router);

  router.get('/', (_req: Request, res: Response) => {
    try {
      helpers.respond(res, getSecurityPolicy());
    } catch (error) {
      helpers.fail(res, error);
    }
  });

  router.put('/', (req: Request, res: Response) => {
    try {
      const problem = securityPolicyProblem(req.body);
      if (problem) return helpers.fail(res, problem, 400);

      const before = getSecurityPolicy();
      const after = saveSecurityPolicy(req.body as SecurityPolicy);

      // The audit row names what moved, so a reader of the log does not have to
      // diff two policies to find out whether sign-in just got weaker.
      const changes = securityPolicyChanges(before, after);
      helpers.addActivity({
        type: 'security.updated',
        title: 'Security policy updated',
        message: changes.length > 0 ? changes.join('; ') : 'No change.',
        tone: 'purple',
        status: 'info',
        entityType: 'security',
        entityId: 'policy',
        ...(changes.length > 0 ? { attributes: { changes } } : {}),
      });

      helpers.respond(res, after);
    } catch (error) {
      helpers.fail(res, error);
    }
  });

  return router;
}
