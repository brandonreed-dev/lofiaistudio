import { Router } from 'express';
import type { DashboardSummary } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { createApiRouteHelpers } from './context.js';
import {
  activityRepository,
  agentRepository,
  skillRepository,
  taskScheduleRepository,
  workflowRepository,
  workflowRunRepository,
} from '../../services/repositories/index.js';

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
      const [runtimes, agents, workflows, skills, taskSchedules, activity, runs] = await Promise.all([
        adapterRegistry.getStatuses(),
        Promise.resolve(agentRepository.list()),
        Promise.resolve(workflowRepository.list()),
        Promise.resolve(skillRepository.list()),
        Promise.resolve(taskScheduleRepository.list()),
        Promise.resolve(
          activityRepository
            .list()
            .slice()
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        ),
        Promise.resolve(
          workflowRunRepository
            .list()
            .slice()
            .sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
        ),
      ]);
      const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
      const enabledTasks = taskSchedules.filter((task) => task.enabled);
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
        jobs: {
          total: taskSchedules.length,
          enabled: enabledTasks.length,
          ...defined('nextRunAt', nextRunAt),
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
