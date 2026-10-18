import type { TaskPriority, TaskStatus } from '@lofiaistudio/shared';

/**
 * The board's presentation tables: what each column, priority and label is called and
 * what colour it wears.
 *
 * Colours are literal hex rather than CSS variables because they are *data* colours
 * (a label's identity, a priority's severity) that must stay stable across the light
 * and dark themes, not theme surfaces. The mock's values are kept as-is.
 *
 * The status and priority **order and membership** come from `@lofiaistudio/shared`
 * (`TASK_STATUSES` / `TASK_PRIORITIES`) — the same list the server's validator checks
 * against — and `taskCatalog.test.ts` fails if these tables drift from it.
 */

export interface TaskColumnDef {
  id: TaskStatus;
  label: string;
  color: string;
}

export const TASK_COLUMNS: readonly TaskColumnDef[] = [
  { id: 'backlog', label: 'Backlog', color: '#9aa0ba' },
  { id: 'todo', label: 'Todo', color: '#2f8fe0' },
  { id: 'in_progress', label: 'In progress', color: '#e08a1e' },
  { id: 'review', label: 'In review', color: '#7c5cff' },
  { id: 'done', label: 'Done', color: '#12a36b' },
];

export interface TaskPriorityDef {
  id: TaskPriority;
  label: string;
  /** The card's compact severity mark (`!!!`, `!!`, `!`, `–`). */
  mark: string;
  color: string;
}

export const TASK_PRIORITIES_TABLE: readonly TaskPriorityDef[] = [
  { id: 'urgent', label: 'Urgent', mark: '!!!', color: '#e5484d' },
  { id: 'high', label: 'High', mark: '!!', color: '#e08a1e' },
  { id: 'medium', label: 'Medium', mark: '!', color: '#d9b200' },
  { id: 'low', label: 'Low', mark: '–', color: '#9aa0ba' },
];

/**
 * The labels a card can wear.
 *
 * A fixed catalogue rather than free text: a label is a colour plus a name, and free
 * text would let a typo create a label with no colour. Extending the set is a one-line
 * change here (the server validates shape, not membership, so old cards keep theirs).
 */
export const TASK_LABELS: Readonly<Record<string, string>> = {
  Bug: '#e5484d',
  Feature: '#6d4aff',
  Docs: '#2f8fe0',
  Infra: '#0fa97f',
  Design: '#e0449c',
};

export const TASK_LABEL_NAMES: readonly string[] = Object.keys(TASK_LABELS);

/** The prefix on a card's display key (`LFS-104`). */
export const TASK_KEY_PREFIX = 'LFS';

/** Where the first key starts when the board is empty. */
export const TASK_KEY_START = 101;

/**
 * The issue trackers the Integrations dialog lists.
 *
 * These are the *platforms*, not the connections: whether one is connected is read
 * from the real `integrations` collection (a `status === 'connected'` row whose name
 * matches), never from this table.
 */
export interface TaskIntegrationDef {
  name: string;
  glyph: string;
  color: string;
}

export const TASK_INTEGRATIONS: readonly TaskIntegrationDef[] = [
  { name: 'Linear', glyph: 'L', color: '#5e6ad2' },
  { name: 'Jira', glyph: 'J', color: '#2684ff' },
  { name: 'GitHub Issues', glyph: 'G', color: '#24292f' },
  { name: 'Asana', glyph: 'A', color: '#f06a6a' },
  { name: 'Trello', glyph: 'T', color: '#0079bf' },
  // The mock's near-black would vanish on the dark theme's panel, so Notion wears a
  // mid grey that reads on both.
  { name: 'Notion', glyph: 'N', color: '#6b7190' },
];

/** Palette for a human assignee, who has no colour of their own. */
const USER_PALETTE = ['#6d4aff', '#0ea5e9', '#14b8a6', '#e0449c', '#e08a1e', '#0fa97f'];

/**
 * A stable colour for a human assignee.
 *
 * Agents carry their own `colorA`; a `User` does not, so one is derived from the id
 * — stable across sessions (the same person keeps the same dot), and evenly spread by
 * the string hash rather than by list position, which would change when a user is
 * added.
 */
export function userPaletteColor(id: string): string {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) % 100000;
  }
  return USER_PALETTE[hash % USER_PALETTE.length] ?? USER_PALETTE[0]!;
}
