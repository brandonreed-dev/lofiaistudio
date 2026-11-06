import { Router } from 'express';
import type { Webhook, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import { webhookRepository, workflowRepository } from '../../services/repositories/index.js';
import { createLogger } from '../../services/logger.js';
import { webhookRateLimit } from '../../services/rateLimit.js';
import { constantTimeEquals } from '../../services/transportSecurity.js';
import { currentEventOrigin } from '../../services/jobs/eventLedger.js';
import type { EmitJobEvent } from '../../services/jobs/jobEvents.js';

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
  /** Hand a job event over. Absent for a caller that does not wire job events. */
  emit?: EmitJobEvent;
}

export function createWebhooksRouter(deps: WebhooksRouterDeps): Router {
  const router = Router();
  const { respond, fail, now, addActivity, createCrudRoutes } = createApiRouteHelpers(router);
  const { runWorkflow } = deps;

  /** Same containment as the workflow runner's: a source must not fail because of a job event. */
  const emitEvent: EmitJobEvent = async (event) => {
    try {
      return (await deps.emit?.(event)) ?? [];
    } catch {
      return [];
    }
  };

  createCrudRoutes<Webhook>('/', 'webhooks');

  // Webhook trigger endpoint: POST /api/webhooks/trigger/:token
  //
  // The only endpoint meant to be called by other tools, which is why it is the one
  // exemption from the per-launch transport token (`TOKEN_EXEMPT_PREFIXES` in
  // `services/transportSecurity.ts` — S-11 in `docs/refactor/16-security-audit.md`). Its
  // **own** token is the credential, and everything else still applies: the Host and Origin
  // allowlists (which keep a browser out), a 1 MB body cap, and the rate limit below.
  router.post('/trigger/:token', webhookRateLimit(), async (req, res) => {
    try {
      // Express fills `:token` for this route, so the segment is always present; the strict
      // `noUncheckedIndexedAccess` flag is what widens a `params` read to `string | undefined`.
      const presented = req.params.token as string;
      // A constant-time compare per stored webhook, and **one** 404 for unknown, disabled
      // and wrong alike: the endpoint cannot be used to learn which tokens exist. The token
      // is the credential here (the launch token is exempt for this path), so it is the only
      // thing standing between a caller and a workflow run.
      let match: Webhook | undefined;
      for (const candidate of webhookRepository.list()) {
        if (!constantTimeEquals(candidate.token ?? '', presented)) continue;
        match = candidate.enabled ? candidate : undefined;
        break;
      }
      if (!match) return fail(res, 'Webhook not found or disabled', 404);

      const workflow = workflowRepository.list().find((entry) => entry.id === match.workflowId);
      if (!workflow) return fail(res, `Workflow not found: ${match.workflowId}`, 404);

      // Fire-and-forget: run the workflow in the background
      runWorkflow(workflow, 'task', req.body).catch((err) => log.error({ err }, 'Webhook run failed'));

      // Update last triggered timestamp
      webhookRepository.update(match.id, {
        lastTriggeredAt: now(),
      });

      addActivity({
        type: 'webhook.triggered',
        title: 'Webhook triggered',
        message: `Webhook "${match.name}" triggered workflow "${workflow.name}".`,
        tone: 'purple',
        status: 'success',
        trigger: 'task',
        entityType: 'webhook',
        entityId: match.id,
      });

      // A job listening for "a webhook is received" runs from here.
      //
      // The token is deliberately not in the payload: it is the caller's credential, and a payload is
      // stored as the run's `input` and rendered in the panel.
      void emitEvent({
        type: 'webhook.received',
        payload: {
          webhookId: match.id,
          webhookName: match.name,
          workflowId: workflow.id,
          workflowName: workflow.name,
          body: req.body,
        },
        origin: currentEventOrigin(),
      });

      respond(res, { accepted: true, workflowName: workflow.name });
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
