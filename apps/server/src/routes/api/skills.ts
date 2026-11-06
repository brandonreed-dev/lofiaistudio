import { newId } from '@lofiaistudio/shared';
import { Router } from 'express';
import type { Skill, SkillVersion, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import {
  defined,
  nextSkillVersionNumber,
  resolveProjectId,
  skillRestorePatch,
  skillSnapshot,
} from '@lofiaistudio/shared';
import { executeHttpSkillRequest } from '../../httpSkillExecutor.js';
import { createApiRouteHelpers } from './context.js';
import {
  projectRepository,
  skillRepository,
  skillVersionRepository,
  workflowRepository,
} from '../../services/repositories/index.js';
import { measureSkillRun, recordSkillRun } from '../../services/skills/skillRunRecorder.js';
import { executeStudioSkill } from '../../services/skills/studioSkillExecutor.js';
import { validateSkill } from '../../services/skills/skillValidator.js';

export interface SkillRouterDeps {
  /**
   * Run a workflow, for a `workflow` skill.
   *
   * Injected rather than imported so a skill-triggered run goes through the same runner
   * the Workflows panel, the scheduler and the agent tools use — this route must not grow
   * a second execution path.
   */
  runWorkflow: (
    workflow: Workflow,
    trigger: WorkflowRun['trigger'],
    input?: Record<string, unknown>,
  ) => Promise<WorkflowRun>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Skill CRUD and skill execution.
 *
 * Mounted at `/skills`, so the public paths are `GET/POST /skills`,
 * `GET/PUT/DELETE /skills/:id` and `POST /skills/:id/execute`.
 *
 * `POST /:id/execute` is the panel's Test run, and the only execution a client can start.
 * It dispatches on the skill's own `executionType` and records one run in every branch, so
 * the panel's figures come from the same measurement the workflow node and the agent tool
 * call write. A skill that cannot run is refused **before** anything is recorded, so a
 * misconfigured row cannot leave a phantom run in the log.
 */

export function createSkillsRouter(deps: SkillRouterDeps): Router {
  const router = Router();
  const { respond, fail, now, addActivity, createCrudRoutes } = createApiRouteHelpers(router);

  createCrudRoutes<Skill>('/', 'skills', validateSkill);

  router.post('/:id/execute', async (req, res) => {
    try {
      const skill = skillRepository.list().find((s) => s.id === req.params.id);
      if (!skill || !skill.enabled) {
        return fail(res, 'Skill not found or disabled', 404);
      }

      const input = (req.body?.input ?? {}) as Record<string, unknown>;
      const runMeta = {
        skillId: skill.id,
        skillName: skill.name,
        trigger: 'panel' as const,
        // The skill's own project: a Test run from the Skills panel belongs to the project the skill is in.
        projectId: resolveProjectId(skill, projectRepository.list()),
      };

      if (skill.executionType === 'http') {
        if (!skill.endpoint?.trim()) return fail(res, 'Not an HTTP skill or missing endpoint', 400);
        const { status, result } = await measureSkillRun(
          { ...runMeta, httpStatus: (out: { status: number }) => out.status },
          () => executeHttpSkillRequest(skill, input, undefined),
        );
        return respond(res, { kind: 'http', status, result });
      }

      if (skill.executionType === 'workflow') {
        const workflowId = skill.workflowId?.trim();
        if (!workflowId) return fail(res, 'This skill names no workflow to run', 400);
        const workflow = workflowRepository.list().find((w) => w.id === workflowId);
        if (!workflow) return fail(res, `Workflow not found: ${workflowId}`, 400);

        const run = await deps.runWorkflow(workflow, 'manual', input);
        /**
         * The skill's outcome is the nested run's outcome, and it records **no duration**:
         * the nested run carries its own duration in `workflowRuns`, and the trigger's
         * latency is not what a reader means by this skill's latency. The other two
         * execution paths follow the same rule, so one skill's average is never a mix of
         * two different clocks.
         */
        const failed = run.status === 'failed';
        recordSkillRun({
          ...runMeta,
          status: failed ? 'failed' : 'completed',
          ...(failed && run.error ? { error: run.error } : {}),
        });
        return respond(res, { kind: 'workflow', run });
      }

      if (skill.executionType === 'studio') {
        // Timed, unlike the workflow arm above: a studio operation really does the work inside
        // this call, so its duration is this skill's own latency rather than a second clock.
        const outcome = await measureSkillRun(runMeta, () => executeStudioSkill(skill, input));
        return respond(res, {
          kind: 'studio',
          operation: outcome.operation,
          label: outcome.label,
          result: outcome.result,
        });
      }

      // `internal`, or a row with no `executionType` at all: there is no executor for it in
      // this build. Recorded as a **skip** rather than a completion, so the panel's figures
      // never count work that did not happen.
      recordSkillRun({ ...runMeta, status: 'skipped' });
      return respond(res, { kind: 'internal', note: 'Internal skills have no executor in this build.' });
    } catch (error) {
      fail(res, errorMessage(error), 400);
    }
  });

  // ── Versions ────────────────────────────────────────────────────────────────

  /**
   * Publish the skill's current body as a version.
   *
   * Saving edits the skill; publishing snapshots it. That split is deliberate — and the same
   * one the Workflows panel makes — because a version exists only when somebody asks for one,
   * which is why this collection is never pruned.
   */
  router.post('/:id/versions', (req, res) => {
    try {
      const skill = skillRepository.list().find((entry) => entry.id === req.params.id);
      if (!skill) return fail(res, `Skill not found: ${req.params.id}`, 404);

      const existing = skillVersionRepository.list().filter((version) => version.skillId === skill.id);
      const version: SkillVersion = {
        id: newId(),
        skillId: skill.id,
        versionNumber: nextSkillVersionNumber(existing),
        // The whole editable body, projected by one shared rule so a field cannot stop
        // being versioned without that rule changing.
        ...skillSnapshot(skill),
        ...defined('note', (req.body as { note?: string } | undefined)?.note?.trim() || undefined),
        createdAt: now(),
      };
      skillVersionRepository.add(version);
      respond(res, version, 201);
    } catch (error) {
      fail(res, error);
    }
  });

  /** List one skill's versions, newest first. */
  router.get('/:id/versions', (req, res) => {
    try {
      const versions = skillVersionRepository
        .list()
        .filter((version) => version.skillId === req.params.id)
        .sort((a, b) => b.versionNumber - a.versionNumber);
      respond(res, versions);
    } catch (error) {
      fail(res, error);
    }
  });

  /**
   * Restore a version.
   *
   * `as Partial<Skill>` because `Patch<Skill>` is the type that can say "explicitly
   * `undefined`" — which is what *clearing* a field needs, and what `Partial<Skill>` cannot
   * express under `exactOptionalPropertyTypes`. The repository merges the patch over the
   * stored row and re-serialises it, so an explicit `undefined` removes the field: a version
   * that never had an endpoint restores a skill with no endpoint.
   */
  router.post('/:id/versions/:versionId/restore', (req, res) => {
    try {
      const skill = skillRepository.list().find((entry) => entry.id === req.params.id);
      if (!skill) return fail(res, `Skill not found: ${req.params.id}`, 404);

      const version = skillVersionRepository
        .list()
        .find((entry) => entry.id === req.params.versionId && entry.skillId === skill.id);
      if (!version) return fail(res, 'Version not found', 404);

      const restored = skillRepository.update(skill.id, {
        ...(skillRestorePatch(version) as Partial<Skill>),
        updatedAt: now(),
      });
      if (!restored) return fail(res, `Skill not found: ${skill.id}`, 404);

      addActivity({
        type: 'skill.version.restored',
        title: 'Version restored',
        message: `"${restored.name}" restored to v${version.versionNumber}.`,
        tone: 'purple',
        status: 'info',
        entityType: 'skills',
        entityId: restored.id,
      });

      respond(res, restored);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
