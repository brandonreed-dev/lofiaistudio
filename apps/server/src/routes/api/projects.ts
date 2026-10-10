import { Router } from 'express';
import type { Project } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import {
  activityRepository,
  agentRepository,
  projectRepository,
  workflowRepository,
} from '../../services/repositories/index.js';

/**
 * Project CRUD + per-project summary.
 *
 * Mounted at `/projects`, so the public paths are `GET/POST /projects`,
 * `GET/PUT/DELETE /projects/:id`, and `GET /projects/:projectId/summary`.
 */

export function createProjectsRouter(): Router {
  const router = Router();
  const { respond, fail, createCrudRoutes } = createApiRouteHelpers(router);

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
