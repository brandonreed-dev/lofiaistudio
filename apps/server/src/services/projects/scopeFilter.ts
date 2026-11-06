import { isVisibleInScope, type ProjectAttribution, type ProjectScopeRow } from '@lofiaistudio/shared';
import { projectRepository } from '../repositories/index.js';

/**
 * The project scope, applied to a server-side aggregate.
 *
 * The observability endpoints (`/api/dashboard/*`) compute their figures on the server, so the scope has
 * to travel with the request rather than be applied in the browser: a client-side filter over an
 * aggregate would be filtering a total, which is not the same thing as totalling a subset.
 *
 * The rule itself is `isVisibleInScope` — the same function the panels filter by — so a row that is
 * `global`, or that names its project by the legacy free-text field, resolves here exactly as it does in
 * the UI. A row with **no** attribution resolves to `Internal`, which is why a project-scoped figure can
 * be lower than what the same window shows under All projects.
 */
export function inProjectScope(record: ProjectAttribution | null | undefined, projectId: string | undefined): boolean {
  if (!projectId) return true;
  return isVisibleInScope(record, projectId, projectRepository.list() as readonly ProjectScopeRow[]);
}

/**
 * How much of a window a project scope actually covers.
 *
 * `unattributed` counts the rows with no project at all — the ones written before scoping existed. They
 * are not lost (All projects shows them, and they are `Internal`), but a scoped figure that silently
 * dropped them would read as "less happened", and the caption beside it says so.
 */
export interface ScopeCoverageCounts {
  /** The project the figures were cut to; absent under All projects. */
  project?: string;
  /** Rows in the window, before the scope. */
  total: number;
  /** Rows the scope kept. */
  inScope: number;
  /** Rows in the window carrying no project at all. */
  unattributed: number;
}

/** Measure one window against a scope, from the rows *before* the scope is applied. */
export function scopeCoverage(
  rows: readonly (ProjectAttribution & { projectId?: string })[],
  projectId: string | undefined,
): ScopeCoverageCounts {
  const unattributed = rows.filter((row) => !row.projectId?.trim() && !row.project?.trim()).length;
  const inScope = projectId ? rows.filter((row) => inProjectScope(row, projectId)).length : rows.length;
  return {
    ...(projectId ? { project: projectId } : {}),
    total: rows.length,
    inScope,
    unattributed,
  };
}
