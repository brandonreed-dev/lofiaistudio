/**
 * Panel-local types for the Tasks panel (the Kanban board).
 *
 * These live here rather than in the helper modules so the pure helpers stay about
 * behaviour and the shared shapes have one home (see
 * `docs/panel-refactor-pattern.md`, "File layout").
 */

import type { TaskPriority, TaskStatus } from '@lofiaistudio/shared';

/** The board's layout toggle. */
export type TaskBoardView = 'board' | 'list';

/**
 * The filter bar's state.
 *
 * `''` / `'all'` means "no filter" on that axis — the board is never unfiltered by
 * default, it is simply showing everything.
 */
export interface TaskFilters {
  query: string;
  /** An `Agent`/`User` id, or `''` for anyone. */
  assigneeId: string;
  priority: TaskPriority | 'all';
  label: string | 'all';
}

/** Which column's quick-add input is open, if any. */
export type QuickAddColumn = TaskStatus | null;
