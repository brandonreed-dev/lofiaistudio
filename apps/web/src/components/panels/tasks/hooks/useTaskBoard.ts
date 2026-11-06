import { newId } from '@lofiaistudio/shared';
import { useCallback, useMemo } from 'react';
import type { Task, TaskStatus } from '@lofiaistudio/shared';
import { createEntity, deleteEntity, updateEntity } from '@/lib/queries/collections';
import { useAuthStore } from '@/stores/authStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useTasksStore } from '@/stores/tasksStore';
import { useProjectScope } from '../../shared/useProjectScope';
import { TASK_COLUMNS } from '../taskCatalog';
import { nextTaskKey, planDrop, tasksByColumn } from '../taskBoardHelpers';

/**
 * Everything the board writes, in one place.
 *
 * Called once at the panel root and handed down as a single typed object, so the
 * quick-add input, the cards, the drawer and the subtask/comment fields share one
 * create/update/delete path rather than four near-copies (the `useImageActions` /
 * `useAudioActions` precedent).
 *
 * The cards come in as an argument rather than from a second `useCollection`
 * subscription: the panel already has them, and a drop has to plan against the list
 * that is on screen.
 */
export interface TaskBoardActions {
  /** Create a card at the end of a column. */
  createTask: (status: TaskStatus, title: string) => Promise<void>;
  /** Patch one card. */
  updateTask: (id: string, patch: Partial<Task>) => Promise<void>;
  /** Move a card to a column, optionally above `beforeId`. */
  moveTask: (id: string, status: TaskStatus, beforeId?: string | null) => Promise<void>;
  /** Remove a card. */
  deleteTask: (id: string) => Promise<void>;
  /** Append a subtask. */
  addSubtask: (id: string, title: string) => Promise<void>;
  /** Tick a subtask off (or back on). */
  toggleSubtask: (id: string, subtaskId: string) => Promise<void>;
  /** Append a comment, attributed to whoever is signed in. */
  addComment: (id: string, body: string) => Promise<void>;
}

export function useTaskBoard(tasks: Task[]): TaskBoardActions {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const selectedTaskId = useTasksStore((state) => state.selectedTaskId);
  const selectTask = useTasksStore((state) => state.selectTask);
  const user = useAuthStore((state) => state.user);
  // The scope's stamp for a newly created card: under All projects that is Internal, so there is no
  // "no project" state (see `useProjectScope`).
  const { createProjectId } = useProjectScope();

  const byId = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);

  const updateTask = useCallback(async (id: string, patch: Partial<Task>) => {
    await updateEntity('tasks', id, patch);
  }, []);

  const createTask = useCallback(
    async (status: TaskStatus, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      // `order` puts the new card at the end of its column: the board reads top-down.
      const column = tasksByColumn(tasks)[status];
      const order = column.length ? column[column.length - 1]!.order + 1 : 0;
      const task: Partial<Task> = {
        name: trimmed,
        key: nextTaskKey(tasks),
        status,
        priority: 'medium',
        labels: [],
        subtasks: [],
        comments: [],
        order,
        projectId: createProjectId,
      };
      const created = await createEntity('tasks', task);
      selectTask(created.id);
    },
    [createProjectId, selectTask, tasks],
  );

  const moveTask = useCallback(
    async (id: string, status: TaskStatus, beforeId: string | null = null) => {
      const card = byId.get(id);
      if (!card) return;
      const plan = planDrop(tasks, status, beforeId, id);
      // One write in the common case; a column with no room between its neighbours
      // reports the cards that have to be renumbered in the same pass.
      await Promise.all([
        updateEntity('tasks', id, { status, order: plan.order }),
        ...plan.renumber.map((entry) => updateEntity('tasks', entry.id, { order: entry.order })),
      ]);
      const label = TASK_COLUMNS.find((column) => column.id === status)?.label ?? status;
      pushToast(`Moved to ${label}`);
    },
    [byId, pushToast, tasks],
  );

  const deleteTask = useCallback(
    async (id: string) => {
      await deleteEntity('tasks', id);
      if (selectedTaskId === id) selectTask(null);
    },
    [selectTask, selectedTaskId],
  );

  const addSubtask = useCallback(
    async (id: string, title: string) => {
      const card = byId.get(id);
      const trimmed = title.trim();
      if (!card || !trimmed) return;
      await updateEntity('tasks', id, {
        subtasks: [...card.subtasks, { id: newId(), title: trimmed, done: false }],
      });
    },
    [byId],
  );

  const toggleSubtask = useCallback(
    async (id: string, subtaskId: string) => {
      const card = byId.get(id);
      if (!card) return;
      await updateEntity('tasks', id, {
        subtasks: card.subtasks.map((subtask) =>
          subtask.id === subtaskId ? { ...subtask, done: !subtask.done } : subtask,
        ),
      });
    },
    [byId],
  );

  const addComment = useCallback(
    async (id: string, body: string) => {
      const trimmed = body.trim();
      if (!trimmed) return;
      const card = byId.get(id);
      if (!card) return;
      const authorName = user?.name ?? 'You';
      await updateEntity('tasks', id, {
        comments: [
          ...card.comments,
          {
            id: newId(),
            ...(user ? { authorId: user.id } : {}),
            authorName,
            kind: 'user',
            body: trimmed,
            createdAt: new Date().toISOString(),
          },
        ],
      });
    },
    [byId, user],
  );

  return useMemo(
    () => ({ createTask, updateTask, moveTask, deleteTask, addSubtask, toggleSubtask, addComment }),
    [addComment, addSubtask, createTask, deleteTask, moveTask, toggleSubtask, updateTask],
  );
}
