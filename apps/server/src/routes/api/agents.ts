import { Router } from 'express';
import type { Agent, AgentStatus } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { createApiRouteHelpers } from './context.js';
import { agentRepository } from '../../services/repositories/index.js';
import { runAgentTask } from '../../services/agents/agentTaskRunner.js';

/**
 * Agent CRUD routes, plus the one action that actually runs an agent.
 *
 * Mounted at `/agents`, so the public paths are `GET/POST /agents`,
 * `GET/PUT/DELETE /agents/:id` and `POST /agents/:id/run`.
 */

/** The four stored statuses, mirrored from the shared union so the validator can name them. */
const AGENT_STATUSES: readonly AgentStatus[] = ['active', 'idle', 'busy', 'disabled'];

export interface AgentsRouterDeps {
  adapterRegistry: AdapterRegistry;
}

/**
 * Refuse an agent the panel could not draw.
 *
 * The generic schema is a string/array check: it cannot say whether `status` is a
 * status, whether `capabilities` holds booleans, or whether `skillIds` is a list
 * of ids. `"false"` is the case that matters — it reads as *checked* to a human and
 * as *truthy* to a capability check.
 */
function validateAgent(body: Record<string, unknown>, existing?: Agent): string | undefined {
  const status = 'status' in body ? body.status : existing?.status;
  if (status !== undefined && !AGENT_STATUSES.includes(status as AgentStatus)) {
    return `status must be one of ${AGENT_STATUSES.join(', ')}`;
  }

  if ('capabilities' in body) {
    const capabilities = body.capabilities;
    if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) {
      return 'capabilities must be an object';
    }
    for (const [key, value] of Object.entries(capabilities)) {
      if (typeof value !== 'boolean') return `capabilities.${key} must be a boolean`;
    }
  }

  for (const key of ['skillIds', 'workflowIds', 'craftAppIds', 'mcpServerIds', 'subagentIds'] as const) {
    if (!(key in body)) continue;
    const value = body[key];
    if (!Array.isArray(value) || value.some((id) => typeof id !== 'string')) {
      return `${key} must be an array of strings`;
    }
  }

  return undefined;
}

export function createAgentsRouter(deps: AgentsRouterDeps): Router {
  const router = Router();
  const { respond, fail, createCrudRoutes } = createApiRouteHelpers(router);
  createCrudRoutes<Agent>('/', 'agents', validateAgent);

  /**
   * Run one agent task now.
   *
   * The panel's ▶ Run, and the path a cron schedule uses when it names an agent
   * instead of a workflow. The run is recorded whatever happens — including a
   * failure, which is why the error path still answers with a body describing it.
   */
  router.post('/:id/run', async (req, res) => {
    try {
      const agent = agentRepository.list().find((entry) => entry.id === req.params.id);
      if (!agent) return fail(res, `Agent not found: ${req.params.id}`, 404);

      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      if (!prompt) return fail(res, 'prompt is required', 400);

      const result = await runAgentTask(
        { adapterRegistry: deps.adapterRegistry },
        {
          agent,
          prompt,
          trigger: req.body?.trigger === 'schedule' ? 'schedule' : 'manual',
          ...(typeof req.body?.scheduleId === 'string' ? { scheduleId: req.body.scheduleId } : {}),
        },
      );
      respond(res, result, 201);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
