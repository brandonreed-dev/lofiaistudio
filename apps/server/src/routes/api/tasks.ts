import { Router } from 'express';
import type { Task } from '@lofiaistudio/shared';
import { TASK_PRIORITIES, TASK_STATUSES, projectAttributionProblem } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import { agentRepository } from '../../services/repositories/index.js';
import { emitJobEvent } from '../../services/jobs/jobEvents.js';
import { currentEventOrigin } from '../../services/jobs/eventLedger.js';

/**
 * Kanban board cards.
 *
 * Mounted at `/tasks`, so the public paths are `GET/POST /tasks`,
 * `GET/PUT/DELETE /tasks/:id` — the generic CRUD surface plus a validator.
 *
 * The validator exists because a card the board cannot place is a card that
 * silently disappears: a `status` outside `TASK_STATUSES` matches no column, and a
 * non-integer `order` makes the sort arbitrary. On update the stored row is merged
 * in first, so a partial patch is judged against the record it would produce (the
 * same rule the calendar and roles validators follow).
 *
 * Not to be confused with `/taskSchedules`, which is the Jobs panel.
 */

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateTask(body: Record<string, unknown>, existing?: Task): string | undefined {
  // The project attribution is judged like any other field: a non-string id or a scope outside
  // `'global' | 'project'` would silently isolate the card in Internal with no way to see why.
  const attribution = projectAttributionProblem(body);
  if (attribution) return attribution;

  const status = body.status ?? existing?.status;
  if (status !== undefined && !TASK_STATUSES.includes(status as Task['status'])) {
    return `status must be one of: ${TASK_STATUSES.join(', ')}`;
  }

  const priority = body.priority ?? existing?.priority;
  if (priority !== undefined && !TASK_PRIORITIES.includes(priority as Task['priority'])) {
    return `priority must be one of: ${TASK_PRIORITIES.join(', ')}`;
  }

  const labels = body.labels ?? existing?.labels;
  if (labels !== undefined && (!Array.isArray(labels) || labels.some((label) => typeof label !== 'string'))) {
    return 'labels must be an array of strings';
  }

  const order = body.order ?? existing?.order;
  if (order !== undefined && (typeof order !== 'number' || !Number.isFinite(order) || order < 0)) {
    return 'order must be a non-negative number';
  }

  const dueDate = body.dueDate ?? existing?.dueDate;
  if (dueDate !== undefined && dueDate !== null && (typeof dueDate !== 'string' || !DATE_PATTERN.test(dueDate))) {
    return 'dueDate must be a YYYY-MM-DD string';
  }

  const subtasks = body.subtasks ?? existing?.subtasks;
  if (
    subtasks !== undefined &&
    (!Array.isArray(subtasks) ||
      subtasks.some(
        (subtask) =>
          !isRecord(subtask) ||
          typeof subtask.id !== 'string' ||
          typeof subtask.title !== 'string' ||
          typeof subtask.done !== 'boolean',
      ))
  ) {
    return 'subtasks must be an array of { id, title, done }';
  }

  const comments = body.comments ?? existing?.comments;
  if (
    comments !== undefined &&
    (!Array.isArray(comments) ||
      comments.some(
        (comment) =>
          !isRecord(comment) ||
          typeof comment.id !== 'string' ||
          typeof comment.authorName !== 'string' ||
          typeof comment.body !== 'string' ||
          (comment.kind !== 'user' && comment.kind !== 'agent'),
      ))
  ) {
    return 'comments must be an array of { id, authorName, kind, body }';
  }

  return undefined;
}

export function createTasksRouter(): Router {
  const router = Router();
  const { createCrudRoutes } = createApiRouteHelpers(router);

  createCrudRoutes<Task>('/', 'tasks', validateTask, (change) => {
    /**
     * "A Board task is assigned to an agent."
     *
     * A *transition*, not a state. A card re-saved with the same assignee must not fire it again —
     * dragging a card to another column is an update like any other — so the hook compares the
     * stored row with the one it replaced, which is the only reason `onAfterWrite` carries
     * `previous`.
     */
    if (change.action === 'deleted') return;
    const assignedTo = change.entity.assigneeId;
    if (!assignedTo || assignedTo === change.previous?.assigneeId) return;

    // An assignee is a person or an agent, and only the agent case is this event: a job that runs
    // "when a card is assigned to me" is a job an agent can act on.
    const agent = agentRepository.list().find((entry) => entry.id === assignedTo);
    if (!agent) return;

    void emitJobEvent({
      type: 'task.assigned',
      payload: {
        taskId: change.entity.id,
        taskName: change.entity.name,
        assigneeId: assignedTo,
        agentName: agent.name,
        status: change.entity.status,
        priority: change.entity.priority,
        ...(change.previous?.assigneeId ? { previousAssigneeId: change.previous.assigneeId } : {}),
      },
      origin: currentEventOrigin(),
    });
  });

  return router;
}
