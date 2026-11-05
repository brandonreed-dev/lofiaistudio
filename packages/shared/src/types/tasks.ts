// ============================================
// Task Types
// ============================================

import type { JobStatus } from './jobs.js';
import type { JobEventType } from '../jobEvents.js';
import type { TaskScheduleTrigger } from '../jobTriggers.js';

export interface TaskSchedule {
  id: string;
  name: string;
  workflowId?: string;
  agentId?: string;
  /**
   * The cron expression, for a scheduled job.
   *
   * **Optional**, because a manual or event-triggered job has no schedule — and because
   * the server has always accepted a cron-less row (`taskSchedules.test.ts`,
   * "allows a task with no cron at all"). The type said `string` while the validator
   * allowed `undefined`, which is the kind of mismatch that makes a reader guard the
   * wrong way.
   */
  cron?: string;
  /**
   * How this job is started. Absent means `'schedule'`, so every row written before this
   * field existed keeps its meaning without a migration (the same choice
   * `ActivityEvent`'s later fields made).
   */
  trigger?: TaskScheduleTrigger;
  /** The event this job listens for; only meaningful when `trigger === 'event'`. */
  event?: JobEventType;
  /**
   * The `projects` row this job belongs to.
   *
   * A job usually runs something that already has one (a workflow or an agent), but the job is its
   * own record: the same workflow can be scheduled from two projects, and a job whose target is
   * later re-scoped must not silently move with it.
   */
  projectId?: string;
  enabled: boolean;
  nextRunAt?: string;
  lastRunAt?: string;
  lastStatus?: JobStatus;
  createdAt: string;
  updatedAt: string;
}

// ============================================
// Board tasks (the Tasks panel)
// ============================================

/**
 * A card on the Kanban board — the `tasks` collection.
 *
 * Deliberately *not* a `TaskSchedule`: a schedule is a cron expression that wakes a
 * workflow up (the Jobs panel, `taskSchedules`), a card is a piece of work someone
 * moves across a board. The two used to share the name `tasks`; migration 0001 gave
 * the schedules their own collection so this one could take the name over.
 */
export type TaskStatus = 'backlog' | 'todo' | 'in_progress' | 'review' | 'done';

export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low';

/**
 * The board's columns and priorities, in display order.
 *
 * Shared so the server's validator and the panel's column/priority tables cannot
 * drift: a status the validator accepts but the board cannot render (or the reverse)
 * is a card that silently disappears. Labels and colours are a presentation concern
 * and stay in the panel's `taskCatalog.ts`.
 */
export const TASK_STATUSES: readonly TaskStatus[] = ['backlog', 'todo', 'in_progress', 'review', 'done'];

export const TASK_PRIORITIES: readonly TaskPriority[] = ['urgent', 'high', 'medium', 'low'];

export interface TaskSubtask {
  id: string;
  title: string;
  done: boolean;
}

export interface TaskComment {
  id: string;
  /** The agent or user id that wrote it, when there is one. */
  authorId?: string;
  authorName: string;
  /** Derived from which collection `authorId` came from, so a reader can tell them apart. */
  kind: 'user' | 'agent';
  body: string;
  createdAt: string;
}

export interface Task {
  id: string;
  /**
   * The card's title. Stored as `name` because every collection rides the same
   * generic CRUD surface, which requires `name` on create and uses it in the activity
   * message — the same convention `calendarEvents` follows. The board labels it
   * "Title".
   */
  name: string;
  /** Human-facing key, e.g. `LFS-104`. Display only; `id` is the identity. */
  key?: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** An `Agent` id or a `User` id — which one is derived, never stored twice. */
  assigneeId?: string;
  labels: string[];
  /** `YYYY-MM-DD`, a local calendar day (the same representation the calendar uses). */
  dueDate?: string;
  subtasks: TaskSubtask[];
  comments: TaskComment[];
  /** The `projects` row this card belongs to. */
  projectId?: string;
  /** The integration that imported it (Linear, Jira…), when it came from one. */
  source?: string;
  externalUrl?: string;
  /**
   * A workflow this card is about. A real link, not a decoration: the drawer offers
   * *Run* against it through the existing workflow-run endpoint.
   */
  linkedWorkflowId?: string;
  /** Position inside its column; a drop re-numbers by midpoint between neighbours. */
  order: number;
  createdAt: string;
  updatedAt: string;
}
