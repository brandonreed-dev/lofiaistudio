import { Router } from 'express';
import type { ActivityEvent, Agent, DashboardSummary, Skill, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { dbOperations } from '../../db/index.js';
import { createApiRouteHelpers } from './context.js';

/**
 * Dashboard summary route.
 *
 * Mounted at `/dashboard`, so the public path is `GET /api/dashboard/summary`.
 */

export interface DashboardRouterDeps {
  adapterRegistry: AdapterRegistry;
}

export function createDashboardRouter(deps: DashboardRouterDeps): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);
  const { adapterRegistry } = deps;

  router.get('/summary', async (_req, res) => {
    try {
      const [runtimes, agents, workflows, skills, tasks, activity, runs] = await Promise.all([
        adapterRegistry.getStatuses(),
        Promise.resolve(dbOperations.getCollection<Agent>('agents')),
        Promise.resolve(dbOperations.getCollection<Workflow>('workflows')),
        Promise.resolve(dbOperations.getCollection<Skill>('skills')),
        Promise.resolve(dbOperations.getCollection<import('@lofiaistudio/shared').TaskSchedule>('tasks')),
        Promise.resolve(
          dbOperations
            .getCollection<ActivityEvent>('activity')
            .slice()
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        ),
        Promise.resolve(
          dbOperations
            .getCollection<WorkflowRun>('workflowRuns')
            .slice()
            .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
        ),
      ]);
      const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
      const enabledTasks = tasks.filter((task) => task.enabled);
      const nextRunAt = enabledTasks
        .map((task) => task.nextRunAt)
        .filter((value): value is string => Boolean(value))
        .sort()[0];
      const summary: DashboardSummary = {
        agents: {
          total: agents.length,
          active: agents.filter((agent) => agent.status === 'active' || agent.status === 'busy').length,
        },
        workflows: {
          total: workflows.length,
          runs24h: runs.filter((run) => Date.parse(run.startedAt) >= dayAgo).length,
          running: runs.filter((run) => run.status === 'running' || run.status === 'pending').length,
        },
        tasks: {
          total: tasks.length,
          enabled: enabledTasks.length,
          nextRunAt,
        },
        skills: {
          total: skills.length,
          enabled: skills.filter((skill) => skill.enabled).length,
        },
        runtimes: {
          total: runtimes.length,
          connected: runtimes.filter((runtime) => runtime.connected).length,
          models: runtimes.reduce((sum, runtime) => sum + runtime.models.length, 0),
        },
        activity: activity.slice(0, 12),
        recentRuns: runs.slice(0, 8),
      };
      respond(res, summary);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
