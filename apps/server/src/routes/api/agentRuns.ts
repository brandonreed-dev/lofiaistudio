import { Router } from 'express';
import { createApiRouteHelpers } from './context.js';
import { agentRunRepository } from '../../services/repositories/index.js';
import { cancelAgentRun } from '../../services/agents/agentRunRecorder.js';

/**
 * Agent-run routes.
 *
 * Mounted at `/agentRuns`, so the public paths are `GET /api/agentRuns` and
 * `POST /api/agentRuns/:id/cancel`.
 *
 * Read-mostly on purpose: a run row is written by the recorder at the moment the
 * agent does the work, never by a client. The one write a client may make is
 * *stopping* a run, which is why cancel lives here rather than on the agents route.
 */

export function createAgentRunsRouter(): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);

  router.get('/', (req, res) => {
    try {
      const { agentId, status, trigger, from, to, limit = '500' } = req.query as Record<string, string | undefined>;

      let runs = agentRunRepository.list().slice();

      if (agentId) runs = runs.filter((run) => run.agentId === agentId);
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
      const sorted = runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
      respond(res, sorted.slice(0, limitValue));
    } catch (error) {
      fail(res, error);
    }
  });

  router.post('/:id/cancel', (req, res) => {
    try {
      const run = agentRunRepository.list().find((entry) => entry.id === req.params.id);
      if (!run) return fail(res, `Agent run not found: ${req.params.id}`, 404);
      // Only an in-flight run can be stopped; a finished one is a record, not a job.
      if (run.status !== 'running') return fail(res, `Agent run ${run.id} is already ${run.status}`, 409);
      const cancelled = cancelAgentRun(run.id, req.body?.reason ?? 'Cancelled from the Agents panel.');
      respond(res, cancelled ?? run);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
