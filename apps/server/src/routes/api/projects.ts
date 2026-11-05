import { Router } from 'express';
import type { Project } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import { applyBuiltInProjects } from '../../services/projects/builtInProjects.js';
import { createLogger } from '../../services/logger.js';
import {
  activityRepository,
  agentRepository,
  projectRepository,
  workflowRepository,
} from '../../services/repositories/index.js';

const log = createLogger('projects');

/**
 * Project CRUD + per-project summary.
 *
 * Mounted at `/projects`, so the public paths are `GET/POST /projects`,
 * `GET/PUT/DELETE /projects/:id`, and `GET /projects/:projectId/summary`.
 *
 * The middleware is what makes the scope picker honest: `Internal` and the `LoFi AI Studio` reference
 * project are named as constants by the shared scope rules and by the storage/code source tables, so
 * they must exist before anything reads the collection — including on an install whose seed ran
 * before project scoping existed. See `services/projects/builtInProjects.ts`.
 */

export function createProjectsRouter(): Router {
  const router = Router();
  const { respond, fail, createCrudRoutes } = createApiRouteHelpers(router);

  router.use((_req, _res, next) => {
    try {
      applyBuiltInProjects();
    } catch (error) {
      // A store that cannot be written must not turn every project read into a 500: the routes
      // below already answer for a store they cannot reach, and the built-ins are a guarantee that
      // is retried on the next request rather than a precondition for this one. Logged rather than
      // swallowed, because a persistent failure here is why a scope picker would look empty.
      log.warn(`Could not ensure the built-in projects: ${error instanceof Error ? error.message : String(error)}`);
    }
    next();
  });

  createCrudRoutes<Project>('/', 'projects');

  // Per-project summary (counts + recent activity)
  router.get('/:projectId/summary', async (req, res) => {
    try {
      const project = projectRepository.list().find((p) => p.id === req.params.projectId);
      if (!project) return fail(res, 'Project not found', 404);
      const workflows = workflowRepository.list().filter((w) => w.project === project.id);
      const agents = agentRepository.list().filter((a) => a.project === project.id);
      const activity = activityRepository.list().filter((a) => a.projectId === project.id);
      const summary = {
        project,
        workflows: workflows.length,
        agents: agents.length,
        activity: activity.slice(0, 20),
      };
      respond(res, summary);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
