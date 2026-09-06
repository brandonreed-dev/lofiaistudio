import { Router } from 'express';
import type { Agent, Project, Workflow, ActivityEvent } from '@lofiaistudio/shared';
import { dbOperations } from '../../db/index.js';
import { createApiRouteHelpers } from './context.js';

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
      const project = dbOperations.getCollection<Project>('projects').find((p) => p.id === req.params.projectId);
      if (!project) return fail(res, 'Project not found', 404);
      const workflows = dbOperations.getCollection<Workflow>('workflows').filter((w) => w.project === project.id);
      const agents = dbOperations.getCollection<Agent>('agents').filter((a) => a.project === project.id);
      const activity = dbOperations.getCollection<ActivityEvent>('activity').filter((a) => a.projectId === project.id);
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
