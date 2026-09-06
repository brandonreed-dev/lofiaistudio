import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type { Webhook, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { dbOperations } from '../../db/index.js';
import { createApiRouteHelpers } from './context.js';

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
  router.post('/trigger/:token', async (req, res) => {
    try {
      const webhooks = dbOperations.getCollection<Webhook>('webhooks');
      const webhook = webhooks.find((w) => w.token === req.params.token && w.enabled);
      if (!webhook) return fail(res, 'Webhook not found or disabled', 404);

      const workflow = dbOperations
        .getCollection<Workflow>('workflows')
        .find((entry) => entry.id === webhook.workflowId);
      if (!workflow) return fail(res, `Workflow not found: ${webhook.workflowId}`, 404);

      // Fire-and-forget: run the workflow in the background
      runWorkflow(workflow, 'task', req.body).catch((err) =>
        console.error(`Webhook run failed: ${err}`)
      );

      // Update last triggered timestamp
      dbOperations.updateInCollection<Webhook>('webhooks', webhook.id, {
        lastTriggeredAt: now(),
      });

      addActivity({
        type: 'webhook.triggered',
        title: 'Webhook triggered',
        message: `Webhook "${webhook.name}" triggered workflow "${workflow.name}".`,
        tone: 'purple',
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
