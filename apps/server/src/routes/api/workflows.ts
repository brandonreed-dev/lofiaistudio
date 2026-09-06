import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type { Workflow, WorkflowNode, WorkflowEdge, WorkflowRun, WorkflowResult } from '@lofiaistudio/shared';
import { dbOperations } from '../../db/index.js';
import { createApiRouteHelpers } from './context.js';

/**
 * Workflow routes: CRUD, version snapshots, and one-off execution.
 *
 * Mounted at `/workflows`, so the public paths are `GET/PUT/DELETE /workflows/:id`,
 * `POST /workflows/:workflowId/versions`,
 * `GET /workflows/:workflowId/versions`,
 * `POST /workflows/:workflowId/versions/:versionId/restore`,
 * `POST /workflows/:id/run`,
 * plus `GET /workflow-results` and `GET /workflow-runs` (mounted separately via
 * {@link createWorkflowHistoryRouters}).
 */

export interface WorkflowsRouterDeps {
  runWorkflow: (
    workflow: Workflow,
    trigger: WorkflowRun['trigger'],
    input?: Record<string, unknown>,
  ) => Promise<WorkflowRun>;
}

/** A version snapshot row stored in the `workflowVersions` collection. */
export interface WorkflowVersion {
  id: string;
  workflowId: string;
  versionNumber: number;
  name?: string;
  description?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  enabled?: boolean;
  message?: string;
  createdAt: string;
}

export function createWorkflowsRouter(deps: WorkflowsRouterDeps): Router {
  const router = Router();
  const { respond, fail, now, addActivity, createCrudRoutes } = createApiRouteHelpers(router);
  const { runWorkflow } = deps;

  // CRUD for /workflows (GET/POST/PUT/:id/DELETE/:id)
  createCrudRoutes<Workflow>('/', 'workflows');

  // Save a version snapshot for a workflow
  router.post('/:workflowId/versions', async (req, res) => {
    try {
      const workflow = dbOperations.getCollection<Workflow>('workflows').find((entry) => entry.id === req.params.workflowId);
      if (!workflow) return fail(res, `Workflow not found: ${req.params.workflowId}`, 404);

      const versions = dbOperations.getCollection<WorkflowVersion>('workflowVersions');
      const existing = versions.filter((v) => v.workflowId === workflow.id);
      const maxVer = existing.reduce((max, v) => Math.max(max, Number(v.versionNumber ?? 0)), 0);

      const version: WorkflowVersion = {
        id: uuidv4(),
        workflowId: workflow.id,
        versionNumber: maxVer + 1,
        name: workflow.name,
        description: workflow.description,
        nodes: workflow.nodes,
        edges: workflow.edges,
        enabled: workflow.enabled,
        message: (req.body as { message?: string }).message ?? undefined,
        createdAt: now(),
      };

      dbOperations.addToCollection('workflowVersions', version);
      respond(res, version, 201);
    } catch (error) {
      fail(res, error);
    }
  });

  // List versions for a workflow (newest first)
  router.get('/:workflowId/versions', async (req, res) => {
    try {
      const versions = dbOperations
        .getCollection<WorkflowVersion>('workflowVersions')
        .filter((v) => v.workflowId === req.params.workflowId)
        .sort((a, b) => Number(b.versionNumber ?? 0) - Number(a.versionNumber ?? 0));
      respond(res, versions);
    } catch (error) {
      fail(res, error);
    }
  });

  // Restore a specific version
  router.post('/:workflowId/versions/:versionId/restore', async (req, res) => {
    try {
      const versions = dbOperations.getCollection<WorkflowVersion>('workflowVersions');
      const version = versions.find(
        (v) => v.id === req.params.versionId && v.workflowId === req.params.workflowId
      );
      if (!version) return fail(res, 'Version not found', 404);

      const updated = dbOperations.updateInCollection<Workflow>('workflows', req.params.workflowId, {
        nodes: version.nodes,
        edges: version.edges,
        updatedAt: now(),
      });

      if (!updated) return fail(res, 'Workflow not found', 404);

      addActivity({
        type: 'workflow.version.restored',
        title: 'Version restored',
        message: `"${updated.name}" restored to v${version.versionNumber}.`,
        tone: 'purple',
        entityType: 'workflow',
        entityId: updated.id,
      });

      respond(res, updated);
    } catch (error) {
      fail(res, error);
    }
  });

  // Run a workflow
  router.post('/:id/run', async (req, res) => {
    try {
      const workflow = dbOperations.getCollection<Workflow>('workflows').find((entry) => entry.id === req.params.id);
      if (!workflow) return fail(res, `Workflow not found: ${req.params.id}`, 404);
      const run = await runWorkflow(workflow, req.body.trigger ?? 'manual', req.body.input);
      respond(res, run, 201);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}

/**
 * History list routers. These read-only endpoints live at the top-level
 * `/workflow-results` and `/workflow-runs` prefixes (not under `/workflows`),
 * so they are returned from a single factory and mounted separately by the
 * orchestrator.
 */
export function createWorkflowHistoryRouters(): {
  resultsRouter: Router;
  runsRouter: Router;
} {
  const resultsRouter = Router();
  const runsRouter = Router();

  resultsRouter.get('/', (_req, res) => {
    try {
      const results = dbOperations
        .getCollection<WorkflowResult>('workflowResults')
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const { respond } = createApiRouteHelpers(resultsRouter);
      respond(res, results);
    } catch (error) {
      const { fail } = createApiRouteHelpers(resultsRouter);
      fail(res, error);
    }
  });

  runsRouter.get('/', (_req, res) => {
    try {
      const runs = dbOperations
        .getCollection<WorkflowRun>('workflowRuns')
        .slice()
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
      const { respond } = createApiRouteHelpers(runsRouter);
      respond(res, runs);
    } catch (error) {
      const { fail } = createApiRouteHelpers(runsRouter);
      fail(res, error);
    }
  });

  return { resultsRouter, runsRouter };
}

