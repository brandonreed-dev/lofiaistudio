import { Router } from 'express';
import { createApiRouteHelpers } from './context.js';
import { skillVersionRepository } from '../../services/repositories/index.js';

/**
 * Published skill versions.
 *
 * Mounted at `/skillVersions`, so the public path is `GET /api/skillVersions`.
 *
 * Read-only, and unfiltered by default on purpose: the Skills panel reads **every** version
 * once and derives both the version badge in its list and the Versions tab from those rows —
 * the same "one request, every figure" rule its run window follows. A per-row request would
 * be an N+1 over a collection that is small precisely because publishing is deliberate.
 *
 * Versions are written by the skills route (`POST /api/skills/:id/versions`), never here, and
 * they are never pruned: a version row exists only because somebody asked for one.
 */
export function createSkillVersionsRouter(): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);

  router.get('/', (req, res) => {
    try {
      const { skillId, limit = '500' } = req.query as Record<string, string | undefined>;

      let versions = skillVersionRepository.list().slice();
      if (skillId) versions = versions.filter((version) => version.skillId === skillId);

      const limitValue = Math.min(Math.max(Number(limit) || 500, 1), 1000);
      // Newest first, and by skill so a list can group them without re-sorting.
      respond(
        res,
        versions
          .sort((a, b) => a.skillId.localeCompare(b.skillId) || b.versionNumber - a.versionNumber)
          .slice(0, limitValue),
      );
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
