import { Router } from 'express';
import type { DashboardMetrics, DashboardRange, DashboardSummary, Modality } from '@lofiaistudio/shared';
import { dashboardWindow, defined } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { createApiRouteHelpers } from './context.js';
import { aggregateUsage } from '../../services/usage/aggregateUsage.js';
import {
  activityRepository,
  agentRepository,
  agentRunRepository,
  skillRepository,
  taskScheduleRepository,
  usageEventRepository,
  workflowRepository,
  workflowRunRepository,
} from '../../services/repositories/index.js';
import { aggregateAgentRuns } from '../../services/agents/aggregateAgentRuns.js';

const RANGES: readonly DashboardRange[] = ['today', '7d', '30d', '90d'];

/** Parse `?range=`; anything unknown is a 400 rather than a silent default. */
function parseRange(value: unknown): DashboardRange | undefined {
  if (value === undefined || value === '') return '7d';
  return typeof value === 'string' && (RANGES as readonly string[]).includes(value)
    ? (value as DashboardRange)
    : undefined;
}

/** Clamp the browser's UTC offset to the real range, falling back to the server's. */
function parseOffset(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return new Date().getTimezoneOffset();
  return Math.max(-840, Math.min(840, Math.trunc(parsed)));
}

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
      const [runtimes, agents, workflows, skills, taskSchedules, activity, runs, agentRuns] = await Promise.all([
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
        Promise.resolve(
          agentRunRepository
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
      const byModality: Record<Modality, number> = { text: 0, image: 0, audio: 0, video: 0, '3d': 0 };
      let loaded = 0;
      for (const runtime of runtimes) {
        for (const model of runtime.models) {
          byModality[model.modality] += 1;
          if (model.status === 'loaded') loaded += 1;
        }
      }
      const summary: DashboardSummary = {
        agents: {
          total: agents.length,
          active: agents.filter((agent) => agent.status === 'active' || agent.status === 'busy').length,
          running: agentRuns.filter((run) => run.status === 'running').length,
          runs24h: agentRuns.filter((run) => Date.parse(run.startedAt) >= dayAgo).length,
          recentRuns: agentRuns.slice(0, 5),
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
          loaded,
          byModality,
        },
        activity: activity.slice(0, 12),
        recentRuns: runs.slice(0, 8),
      };
      respond(res, summary);
    } catch (error) {
      fail(res, error);
    }
  });

  /**
   * Usage analytics (`GET /api/dashboard/metrics?range=7d&tzOffset=-300`).
   *
   * Reads the structured `usageEvents` collection and aggregates it over the
   * shared `dashboardWindow()` rule. This is deliberately a separate endpoint
   * from `/summary`: the summary answers "how much exists right now", while this
   * answers "what happened over a window", and a range change should not refetch
   * every collection the summary touches.
   */
  router.get('/metrics', (req, res) => {
    try {
      const range = parseRange(req.query.range);
      if (!range) {
        return fail(res, 'range must be one of today, 7d, 30d, 90d', 400);
      }
      const tzOffsetMinutes = parseOffset(req.query.tzOffset);
      const window = dashboardWindow(range, new Date(), tzOffsetMinutes);

      const all = usageEventRepository.list();
      const usageSince = all.reduce<string | undefined>(
        (earliest, event) => (!earliest || event.createdAt < earliest ? event.createdAt : earliest),
        undefined,
      );
      // The aggregator only reads the current and previous windows; filtering here
      // keeps a long-lived install from walking years of rows on every request.
      const events = all.filter((event) => event.createdAt >= window.previousFrom && event.createdAt <= window.to);
      const agentRuns = agentRunRepository
        .list()
        .filter((run) => run.startedAt >= window.previousFrom && run.startedAt <= window.to);
      const metrics: DashboardMetrics = {
        range,
        ...aggregateUsage({
          events,
          window,
          tzOffsetMinutes,
          ...(usageSince ? { usageSince } : {}),
        }),
        // Agent work is measured separately from generation requests: one run can be
        // several model rounds, and a run that never reached a model still happened.
        agents: aggregateAgentRuns({ runs: agentRuns, window, tzOffsetMinutes }),
      };
      respond(res, metrics);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
