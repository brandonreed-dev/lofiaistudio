import type { Agent, Task, TaskStatus, User } from '@lofiaistudio/shared';
import { TASK_STATUSES } from '@lofiaistudio/shared';
import { TASK_KEY_PREFIX, TASK_KEY_START, userPaletteColor } from './taskCatalog';
import type { TaskFilters } from './types';

/**
 * Pure board logic.
 *
 * Everything here is a plain function over the cards the panel already has, so the
 * components only wire state into it and the rules can be tested without a DOM — the
 * same split `calendarHelpers.ts` uses for lanes, conflicts and free slots.
 */

/** A local calendar day as `YYYY-MM-DD` (the representation `dueDate` uses). */
export function todayIso(today: Date = new Date()): string {
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function matchesQuery(task: Task, query: string): boolean {
  if (!query) return true;
  const haystack = `${task.name} ${task.key ?? ''} ${task.description ?? ''}`.toLowerCase();
  return haystack.includes(query.toLowerCase());
}

/**
 * The cards a filter bar state leaves visible.
 *
 * `projectId` is optional and lives outside `TaskFilters` because the project is a
 * board scope, not one of the filter bar's axes — but it narrows the same list, so it
 * is applied here rather than by a second pass at the call site.
 */
export function filterTasks(tasks: Task[], filters: TaskFilters & { projectId?: string }): Task[] {
  return tasks.filter(
    (task) =>
      matchesQuery(task, filters.query) &&
      (!filters.assigneeId || task.assigneeId === filters.assigneeId) &&
      (filters.priority === 'all' || task.priority === filters.priority) &&
      (filters.label === 'all' || task.labels.includes(filters.label)) &&
      (!filters.projectId || task.projectId === filters.projectId),
  );
}

/** The visible cards, bucketed per column and ordered the way the column renders them. */
export function tasksByColumn(tasks: Task[]): Record<TaskStatus, Task[]> {
  const buckets = Object.fromEntries(TASK_STATUSES.map((status) => [status, [] as Task[]])) as Record<
    TaskStatus,
    Task[]
  >;
  for (const task of tasks) {
    // A card whose status is not in the union (written by an older build) is not
    // dropped silently: it lands in the first column, where it can be moved.
    const bucket = buckets[task.status] ?? buckets[TASK_STATUSES[0]!];
    bucket.push(task);
  }
  for (const status of TASK_STATUSES) {
    buckets[status].sort(
      (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    );
  }
  return buckets;
}

/** Per-column card counts for the column heads. */
export function columnCounts(tasks: Task[]): Record<TaskStatus, number> {
  const buckets = tasksByColumn(tasks);
  return Object.fromEntries(TASK_STATUSES.map((status) => [status, buckets[status].length])) as Record<
    TaskStatus,
    number
  >;
}

/**
 * The next display key (`LFS-104`).
 *
 * Derived from the highest key already on the board, so deleting a card can reuse its
 * number — the key is a label, not an identity (`id` is). A board with no keys yet
 * starts at `TASK_KEY_START`.
 */
export function nextTaskKey(tasks: Task[]): string {
  const pattern = new RegExp(`^${TASK_KEY_PREFIX}-(\\d+)$`);
  let highest = TASK_KEY_START - 1;
  for (const task of tasks) {
    const match = task.key ? pattern.exec(task.key) : null;
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `${TASK_KEY_PREFIX}-${highest + 1}`;
}

export interface DropPlan {
  /** The order to write the moved card with. */
  order: number;
  /**
   * Cards that must be renumbered in the same pass, when the column had no room
   * between its neighbours. Empty in the common case — a drop writes one card.
   */
  renumber: Array<{ id: string; order: number }>;
}

const MOVING = '__moving__';

/** Assign 0..n-1 to a column with the moved card inserted at `index`. */
function renumberColumn(column: Task[], index: number): DropPlan {
  const plan: DropPlan = { order: 0, renumber: [] };
  const sequence = [
    ...column.slice(0, index).map((task) => task.id),
    MOVING,
    ...column.slice(index).map((task) => task.id),
  ];
  sequence.forEach((id, position) => {
    if (id === MOVING) {
      plan.order = position;
      return;
    }
    const card = column.find((task) => task.id === id);
    if (card && card.order !== position) plan.renumber.push({ id, order: position });
  });
  return plan;
}

/**
 * Where a dropped card lands.
 *
 * The new order is the midpoint between its new neighbours, so a drop is a single
 * write. When there is no room — dropped above a card already at `0`, or between two
 * cards that share an order (an imported board) — the whole column is renumbered
 * instead, which `renumber` reports so the caller can write those cards too.
 */
export function planDrop(tasks: Task[], status: TaskStatus, beforeId: string | null, movingId?: string): DropPlan {
  const column = tasksByColumn(tasks)[status].filter((task) => task.id !== movingId);
  let index = column.length;
  if (beforeId) {
    const found = column.findIndex((task) => task.id === beforeId);
    if (found >= 0) index = found;
  }

  const previous = index > 0 ? column[index - 1] : undefined;
  const next = index < column.length ? column[index] : undefined;

  if (!previous && !next) return { order: 0, renumber: [] };
  if (!previous) {
    const order = next!.order - 1;
    return order >= 0 ? { order, renumber: [] } : renumberColumn(column, index);
  }
  if (!next) return { order: previous.order + 1, renumber: [] };

  const order = (previous.order + next.order) / 2;
  return order > previous.order && order < next.order ? { order, renumber: [] } : renumberColumn(column, index);
}

/** A card past its due date is late until it is done. */
export function isOverdue(task: Task, today: string = todayIso()): boolean {
  return Boolean(task.dueDate) && task.status !== 'done' && task.dueDate! < today;
}

/** A due date as the card shows it (`Oct 24`). */
export function formatDueDate(dueDate: string): string {
  const date = new Date(`${dueDate}T00:00`);
  if (Number.isNaN(date.getTime())) return dueDate;
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** How far through its subtasks a card is. */
export function subtaskProgress(task: Task): { done: number; total: number } {
  return { done: task.subtasks.filter((subtask) => subtask.done).length, total: task.subtasks.length };
}

/** The "N of M tasks" line, which states the filter rather than just the total. */
export function boardSummary(total: number, visible: number): string {
  return visible === total ? `${total} ${total === 1 ? 'task' : 'tasks'}` : `${visible} of ${total} tasks`;
}

export interface AssigneeView {
  id: string;
  name: string;
  /** Which collection the id came from — the mock's round vs rounded-square avatar. */
  kind: 'user' | 'agent';
  color: string;
  initials: string;
  avatarUrl?: string;
}

function initialsFor(name: string): string {
  const first = name.trim().charAt(0);
  return first ? first.toUpperCase() : '?';
}

/**
 * Who a card is assigned to, resolved from the real collections.
 *
 * The card stores only `assigneeId`; whether that is an agent or a person is decided
 * here, from which collection holds the id — never stored twice (the Projects panel's
 * rule for environment membership).
 */
export function resolveAssignee(assigneeId: string | undefined, agents: Agent[], users: User[]): AssigneeView | null {
  if (!assigneeId) return null;

  const agent = agents.find((candidate) => candidate.id === assigneeId);
  if (agent) {
    return {
      id: agent.id,
      name: agent.name,
      kind: 'agent',
      color: agent.colorA,
      initials: initialsFor(agent.name),
      ...(agent.avatarImageUrl ? { avatarUrl: agent.avatarImageUrl } : {}),
    };
  }

  const user = users.find((candidate) => candidate.id === assigneeId);
  if (user) {
    return {
      id: user.id,
      name: user.name,
      kind: 'user',
      color: userPaletteColor(user.id),
      initials: initialsFor(user.name),
      ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    };
  }

  return null;
}

/** Everyone a card can be assigned to: the agents first, then the people. */
export function assigneeOptions(agents: Agent[], users: User[]): AssigneeView[] {
  return [
    ...agents.map((agent) => resolveAssignee(agent.id, agents, users)).filter((view): view is AssigneeView => !!view),
    ...users.map((user) => resolveAssignee(user.id, agents, users)).filter((view): view is AssigneeView => !!view),
  ];
}
