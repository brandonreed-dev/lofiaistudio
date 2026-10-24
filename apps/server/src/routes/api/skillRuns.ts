import { Router } from 'express';
import { createApiRouteHelpers } from './context.js';
import { skillRunRepository } from '../../services/repositories/index.js';

/**
 * Recorded skill runs.
 *
 * Mounted at `/skillRuns`, so the public path is `GET /api/skillRuns`.
 *
 * Read-only on purpose: a run row is written by `services/skills/skillRunRecorder` at the
 * moment a skill executes — from the panel's Test run, an agent's tool call or a workflow
 * node — and never by a client. There is deliberately no cancel endpoint, unlike
 * `agentRuns`: a skill call is short, nothing observes it mid-flight, and a "stop" that
 * cancelled nothing would be the kind of control this project refuses to draw.
 */
export function createSkillRunsRouter(): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);

  router.get('/', (req, res) => {
    try {
      const { skillId, status, trigger, from, to, limit = '500' } = req.query as Record<string, string | undefined>;

      let runs = skillRunRepository.list().slice();

      if (skillId) runs = runs.filter((run) => run.skillId === skillId);
      if (status) {
        const wanted = status.split(',').map((value) => value.trim());
        runs = runs.filter((run) => wanted.includes(run.status));
      }
      if (trigger) {
        const wanted = trigger.split(',').map((value) => value.trim());
        runs = runs.filter((run) => wanted.includes(run.trigger));
      }
      // `from`/`to` filter on the start instant, the field every row has.
      if (from) runs = runs.filter((run) => run.startedAt >= from);
      if (to) runs = runs.filter((run) => run.startedAt <= to);

      const limitValue = Math.min(Math.max(Number(limit) || 500, 1), 1000);
      respond(res, runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limitValue));
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
