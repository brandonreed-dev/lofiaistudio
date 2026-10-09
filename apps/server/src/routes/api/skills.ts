import { Router } from 'express';
import type { Skill } from '@lofiaistudio/shared';
import { executeHttpSkillRequest } from '../../httpSkillExecutor.js';
import { createApiRouteHelpers } from './context.js';
import { skillRepository } from '../../services/repositories/index.js';

/**
 * Skill CRUD + HTTP skill execution.
 *
 * Mounted at `/skills`, so the public paths are `GET/POST /skills`,
 * `GET/PUT/DELETE /skills/:id`, and `POST /skills/:id/execute`.
 */

export function createSkillsRouter(): Router {
  const router = Router();
  const { respond, fail, createCrudRoutes } = createApiRouteHelpers(router);

  createCrudRoutes<Skill>('/', 'skills');

  // Execute an HTTP skill
  router.post('/:id/execute', async (req, res) => {
    try {
      const skill = skillRepository.list().find((s) => s.id === req.params.id);
      if (!skill || !skill.enabled) {
        return fail(res, 'Skill not found or disabled', 404);
      }
      if (skill.executionType !== 'http' || !skill.endpoint?.trim()) {
        return fail(res, 'Not an HTTP skill or missing endpoint', 400);
      }
      const bodyInput = (req.body?.input ?? {}) as Record<string, unknown>;
      const { status, result } = await executeHttpSkillRequest(skill, bodyInput, undefined);
      respond(res, { status, result });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : error, 400);
    }
  });

  return router;
}
