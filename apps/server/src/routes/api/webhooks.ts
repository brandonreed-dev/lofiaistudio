import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type { Webhook, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import { webhookRepository, workflowRepository } from '../../services/repositories/index.js';
import { createLogger } from '../../services/logger.js';
import { webhookRateLimit } from '../../services/rateLimit.js';

const log = createLogger('webhooks');

/**
 * Webhook CRUD + the public trigger endpoint.
 *
 * Mounted at `/webhooks`, so the public paths are `GET/POST /webhooks`,
 * `GET/PUT/DELETE /webhooks/:id`, and `POST /webhooks/trigger/:token`.
 */

export interface WebhooksRouterDeps {
  runWorkflow: (
    workflow: Workflow,
    trigger: WorkflowRun['trigger'],
    input?: Record<string, unknown>,
  ) => Promise<WorkflowRun>;
}

export function createWebhooksRouter(deps: WebhooksRouterDeps): Router {
  const router = Router();
  const { respond, fail, now, addActivity, createCrudRoutes } = createApiRouteHelpers(router);
  const { runWorkflow } = deps;

  createCrudRoutes<Webhook>('/', 'webhooks');

  // Webhook trigger endpoint: POST /api/webhooks/trigger/:token
  //
  // The only endpoint meant to be called by other tools, and the only one with a
  // rate limit that is about courtesy rather than guessing.
  router.post('/trigger/:token', webhookRateLimit(), async (req, res) => {
    try {
      const webhooks = webhookRepository.list();
      const webhook = webhooks.find((w) => w.token === req.params.token && w.enabled);
      if (!webhook) return fail(res, 'Webhook not found or disabled', 404);

      const workflow = workflowRepository.list().find((entry) => entry.id === webhook.workflowId);
      if (!workflow) return fail(res, `Workflow not found: ${webhook.workflowId}`, 404);

      // Fire-and-forget: run the workflow in the background
      runWorkflow(workflow, 'task', req.body).catch((err) => log.error({ err }, 'Webhook run failed'));

      // Update last triggered timestamp
      webhookRepository.update(webhook.id, {
        lastTriggeredAt: now(),
      });

      addActivity({
        type: 'webhook.triggered',
        title: 'Webhook triggered',
        message: `Webhook "${webhook.name}" triggered workflow "${workflow.name}".`,
        tone: 'purple',
        status: 'success',
        trigger: 'task',
        entityType: 'webhook',
        entityId: webhook.id,
      });

      respond(res, { accepted: true, workflowName: workflow.name });
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
