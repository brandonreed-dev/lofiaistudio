import { Router } from 'express';
import { createApiRouteHelpers } from './context.js';
import { activityRepository } from '../../services/repositories/index.js';

/**
 * Activity-log routes.
 *
 * Mounted at `/activity`, so the public path is `GET /api/activity`.
 * Supports optional filtering by `q`, `type`, `projectId`, `workspaceId`,
 * `repoId`, `userId`, `environment`, `status`, `modelId`, `minDurationMs`,
 * `from`, `to`, and `limit` query params.
 */

export function createActivityRouter(): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);

  router.get('/', (req, res) => {
    try {
      const {
        q,
        type,
        status,
        modelId,
        minDurationMs,
        projectId,
        workspaceId,
        repoId,
        userId,
        environment,
        from,
        to,
        limit = '200',
      } = req.query as Record<string, string | undefined>;

      let collection = activityRepository.list().slice();

      if (q) {
        const query = q.toLowerCase();
        collection = collection.filter((item) =>
          [item.title, item.message, item.type, item.entityType].some((field) =>
            String(field ?? '')
              .toLowerCase()
              .includes(query),
          ),
        );
      }
      if (type) {
        const types = type.split(',').map((value) => value.trim());
        collection = collection.filter((item) => types.includes(item.type));
      }
      if (status) {
        const statuses = status.split(',').map((value) => value.trim());
        collection = collection.filter((item) => item.status !== undefined && statuses.includes(item.status));
      }
      if (modelId) {
        const needle = modelId.toLowerCase();
        collection = collection.filter((item) => (item.modelId ?? '').toLowerCase().includes(needle));
      }
      if (minDurationMs) {
        const minimum = Number(minDurationMs);
        if (Number.isFinite(minimum)) {
          collection = collection.filter((item) => (item.durationMs ?? 0) >= minimum);
        }
      }
      if (projectId) collection = collection.filter((item) => item.projectId === projectId);
      if (workspaceId) collection = collection.filter((item) => item.workspaceId === workspaceId);
      if (repoId) collection = collection.filter((item) => item.repoId === repoId);
      if (userId) collection = collection.filter((item) => item.userId === userId);
      if (environment) collection = collection.filter((item) => item.environment === environment);
      if (from) collection = collection.filter((item) => (item.createdAt ?? '') >= from);
      if (to) collection = collection.filter((item) => (item.createdAt ?? '') <= to);

      const limitValue = Math.min(Math.max(Number(limit) || 200, 1), 1000);
      const sorted = collection.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      respond(res, sorted.slice(0, limitValue));
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
