import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type { Workflow, WorkflowRun, WorkflowVersion } from '@lofiaistudio/shared';
import { defined, projectAttributionProblem } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import {
  workflowRepository,
  workflowResultRepository,
  workflowRunRepository,
  workflowVersionRepository,
} from '../../services/repositories/index.js';
import { buildComfyWorkflow } from '../../services/comfyWorkflowManifest.js';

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

export function createWorkflowsRouter(deps: WorkflowsRouterDeps): Router {
  const router = Router();
  const { respond, fail, now, addActivity, createCrudRoutes } = createApiRouteHelpers(router);
  const { runWorkflow } = deps;

  // CRUD for /workflows (GET/POST/PUT/:id/DELETE/:id)
  createCrudRoutes<Workflow>('/', 'workflows', (body) => projectAttributionProblem(body));

  // ComfyUI-native view of a workflow: the API-format graph to queue, plus a manifest
  // of the inputs a client may tune (the panel renders one control per entry).
  //
  // Replaces the old `workflowComfyUI.ts`, which called its own API over a relative
  // URL — Node's fetch rejects those, so the route could only ever answer 500.
  router.get('/:id/comfyui', (req, res) => {
    try {
      const workflow = workflowRepository.list().find((entry) => entry.id === req.params.id);
      if (!workflow) return fail(res, `Workflow not found: ${req.params.id}`, 404);

      const { comfyWorkflow, parameterManifest } = buildComfyWorkflow(workflow);
      respond(res, {
        workflowId: workflow.id,
        name: workflow.name,
        description: workflow.description,
        comfyWorkflow,
        parameterManifest,
        lastUsed: workflow.updatedAt,
      });
    } catch (error) {
      fail(res, error);
    }
  });

  // Save a version snapshot for a workflow
  router.post('/:workflowId/versions', async (req, res) => {
    try {
      const workflow = workflowRepository.list().find((entry) => entry.id === req.params.workflowId);
      if (!workflow) return fail(res, `Workflow not found: ${req.params.workflowId}`, 404);

      const versions = workflowVersionRepository.list();
      const existing = versions.filter((v) => v.workflowId === workflow.id);
      const maxVer = existing.reduce((max, v) => Math.max(max, Number(v.versionNumber)), 0);

      const version: WorkflowVersion = {
        id: uuidv4(),
        workflowId: workflow.id,
        versionNumber: maxVer + 1,
        name: workflow.name,
        ...defined('description', workflow.description),
        nodes: workflow.nodes,
        edges: workflow.edges,
        enabled: workflow.enabled,
        ...defined('message', (req.body as { message?: string }).message ?? undefined),
        createdAt: now(),
      };

      workflowVersionRepository.add(version);
      respond(res, version, 201);
    } catch (error) {
      fail(res, error);
    }
  });

  // List versions for a workflow (newest first)
  router.get('/:workflowId/versions', async (req, res) => {
    try {
      const versions = workflowVersionRepository
        .list()
        .filter((v) => v.workflowId === req.params.workflowId)
        .sort((a, b) => Number(b.versionNumber) - Number(a.versionNumber));
      respond(res, versions);
    } catch (error) {
      fail(res, error);
    }
  });

  // Restore a specific version
  router.post('/:workflowId/versions/:versionId/restore', async (req, res) => {
    try {
      const versions = workflowVersionRepository.list();
      const version = versions.find((v) => v.id === req.params.versionId && v.workflowId === req.params.workflowId);
      if (!version) return fail(res, 'Version not found', 404);

      const updated = workflowRepository.update(req.params.workflowId, {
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
        status: 'info',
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
      const workflow = workflowRepository.list().find((entry) => entry.id === req.params.id);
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
  // Built once per router rather than per request, which is what the handlers used
  // to do.
  const { respond: respondResults, fail: failResults } = createApiRouteHelpers(resultsRouter);
  const { respond: respondRuns, fail: failRuns } = createApiRouteHelpers(runsRouter);

  resultsRouter.get('/', (_req, res) => {
    try {
      const results = workflowResultRepository
        .list()
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      respondResults(res, results);
    } catch (error) {
      failResults(res, error);
    }
  });

  runsRouter.get('/', (_req, res) => {
    try {
      const runs = workflowRunRepository
        .list()
        .slice()
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
      respondRuns(res, runs);
    } catch (error) {
      failRuns(res, error);
    }
  });

  return { resultsRouter, runsRouter };
}
