import { Router } from 'express';
import type { Project } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import { applyBuiltInProjects } from '../../services/projects/builtInProjects.js';
import { createLogger } from '../../services/logger.js';
import { gitStatus, projectStatus, stackPlan } from '../../services/projects/projectStatus.js';
import { runtimeSupervisor } from '../../services/runtimes/index.js';
import type { ProcessSupervisor } from '../../services/runtimes/processSupervisor.js';
import {
  activityRepository,
  agentRepository,
  projectRepository,
  workflowRepository,
} from '../../services/repositories/index.js';

const log = createLogger('projects');

/**
 * Project CRUD + per-project summary.
 *
 * Mounted at `/projects`, so the public paths are `GET/POST /projects`,
 * `GET/PUT/DELETE /projects/:id`, and `GET /projects/:projectId/summary`.
 *
 * The middleware is what makes the scope picker honest: `Internal` and the `LoFi AI Studio` reference
 * project are named as constants by the shared scope rules and by the storage/code source tables, so
 * they must exist before anything reads the collection — including on an install whose seed ran
 * before project scoping existed. See `services/projects/builtInProjects.ts`.
 */

/**
 * A supervisor refusal, recognised **by name**.
 *
 * Structural rather than `instanceof` for the reason `fail()` gives: the class can arrive from another module
 * instance, and an `instanceof` that answers false turns a refusal — which has the supervisor's own words in
 * it — into a 500. The name is the contract; the class sets it.
 */
function isSupervisorError(error: unknown): error is Error {
  return error instanceof Error && error.name === 'SupervisorError';
}

export interface ProjectsRouterDeps {
  /** Injectable so a test drives the stack route without launching anything. Defaults to the real one. */
  supervisor?: ProcessSupervisor;
}

export function createProjectsRouter(deps: ProjectsRouterDeps = {}): Router {
  const router = Router();
  const { respond, fail, createCrudRoutes } = createApiRouteHelpers(router);
  const supervisor = deps.supervisor ?? runtimeSupervisor;

  router.use((_req, _res, next) => {
    try {
      applyBuiltInProjects();
    } catch (error) {
      // A store that cannot be written must not turn every project read into a 500: the routes
      // below already answer for a store they cannot reach, and the built-ins are a guarantee that
      // is retried on the next request rather than a precondition for this one. Logged rather than
      // swallowed, because a persistent failure here is why a scope picker would look empty.
      log.warn(`Could not ensure the built-in projects: ${error instanceof Error ? error.message : String(error)}`);
    }
    next();
  });

  createCrudRoutes<Project>('/', 'projects');

  // Per-project summary (counts + recent activity)
  router.get('/:projectId/summary', async (req, res) => {
    try {
      const project = projectRepository.list().find((p) => p.id === req.params.projectId);
      if (!project) return fail(res, 'Project not found', 404);
      const workflows = workflowRepository.list().filter((w) => w.project === project.id);
      const agents = agentRepository.list().filter((a) => a.project === project.id);
      const activity = activityRepository.list().filter((a) => a.projectId === project.id);
      const summary = {
        project,
        workflows: workflows.length,
        agents: agents.length,
        activity: activity.slice(0, 20),
      };
      respond(res, summary);
    } catch (error) {
      fail(res, error);
    }
  });

  /**
   * The canvas's live state: `GET /api/projects/:projectId/status`.
   *
   * Every figure comes from a local measurement, and a node nothing measures says `declared`. That is the
   * whole point of the route: the canvas is a plan until something here can prove otherwise, and a panel
   * that painted a calm green over an unmeasured box would be lying about the one thing it exists to show.
   */
  router.get('/:projectId/status', async (req, res) => {
    try {
      const project = projectRepository.list().find((candidate) => candidate.id === req.params.projectId);
      if (!project) return fail(res, 'Project not found', 404);
      respond(res, await projectStatus({ id: project.id, nodes: project.nodes }));
    } catch (error) {
      fail(res, error);
    }
  });

  /**
   * The checkout behind a project: `GET /api/projects/:projectId/git`.
   *
   * Read-only by construction — there is no `pull`, `fetch` or checkout endpoint, because Studio is not the
   * tool that owns the repository. A project with no local checkout answers `null` rather than 404: the
   * absence of a checkout is not a missing project.
   */
  router.get('/:projectId/git', async (req, res) => {
    try {
      const project = projectRepository.list().find((candidate) => candidate.id === req.params.projectId);
      if (!project) return fail(res, 'Project not found', 404);
      respond(res, await gitStatus());
    } catch (error) {
      fail(res, error);
    }
  });

  /**
   * Start the stack an environment declares: `POST /api/projects/:projectId/stack/run`.
   *
   * The plan names only nodes that declare a supervised runtime (`config.service`), and a stack with none is
   * a **400 with the reason** rather than an empty success — the `no control that cannot act` rule, applied
   * to the one button that could most easily lie. The supervisor's own refusals (crash loop, service not
   * installed, supervision disabled) are mapped through, not swallowed.
   */
  router.post('/:projectId/stack/run', async (req, res) => {
    try {
      const project = projectRepository.list().find((candidate) => candidate.id === req.params.projectId);
      if (!project) return fail(res, 'Project not found', 404);

      const body = (req.body ?? {}) as { environment?: unknown };
      const environment = typeof body.environment === 'string' ? body.environment.trim() : '';
      if (!environment) return fail(res, 'environment is required', 400);

      const plan = stackPlan(project, environment);
      if (!plan) return fail(res, `This project has no ${environment} environment in its graph.`, 400);
      if (plan.startable.length === 0) {
        return fail(
          res,
          `Nothing in the ${environment} environment names a runtime Studio can start. Set a node's config.service to one of the supervised runtimes.`,
          400,
        );
      }

      const started = plan.startable.map((service) => {
        try {
          return { service, status: supervisor.start(service) as unknown as Record<string, unknown> };
        } catch (error) {
          // One service refusing must not hide the others' outcome.
          if (isSupervisorError(error)) return { service, error: error.message };
          throw error;
        }
      });

      respond(res, { environment, started, skipped: plan.skipped });
    } catch (error) {
      if (isSupervisorError(error)) return fail(res, error.message, 409);
      fail(res, error);
    }
  });

  return router;
}
