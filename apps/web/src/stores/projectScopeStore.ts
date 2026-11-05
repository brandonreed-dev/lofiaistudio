import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { INTERNAL_PROJECT_ID, isVisibleInScope } from '@lofiaistudio/shared';
import type { ProjectAttribution } from '@lofiaistudio/shared';
import { STORAGE_KEYS } from './shared';

/**
 * The Studio-wide project scope.
 *
 * One value, read by every panel's scope picker and by every create path that stamps a `projectId`.
 * It is a *global* filter rather than a per-panel one (`docs/refactor/15-projects-sprint.md`): the
 * Projects page is the operational hub, so choosing `LoFi AI Studio` in Dashboard and then opening
 * Agents must show the same project's agents, not a second independent filter.
 *
 * `''` means **All projects** and is the default. Everything else is a `projects` row id.
 *
 * Three rules:
 *
 * 1. **Persisted, because a workspace you chose should survive a reload** — the same choice
 *    `tasksStore` and `projectsStore` make for their layouts.
 * 2. **Re-validated on read, not trusted blindly.** A scope naming a deleted project is ignored by
 *    `useProjectScope` (it resolves to All projects) rather than rendering an empty panel with no
 *    explanation — the `isWorkflowTab` rule from the conventions.
 * 3. **It absorbs the Tasks board's old per-panel key exactly once.** `localai-tasks-project` was
 *    the app's only project filter; reading it here means an existing board reopens on the project
 *    it was showing instead of silently resetting to All projects.
 */
export const ALL_PROJECTS = '';

interface ProjectScopeState {
  /** `''` for All projects, otherwise a `projects` row id. */
  scopeId: string;
  setScopeId: (scopeId: string) => void;
}

/** The persisted scope, falling back to the Tasks board's retired key exactly once. */
function readPersistedScope(): string {
  const stored = readJsonStorage<unknown>(STORAGE_KEYS.projectScope, null);
  if (typeof stored === 'string') return stored;

  const legacy = readJsonStorage<unknown>(STORAGE_KEYS.tasks.projectId, null);
  return typeof legacy === 'string' ? legacy : ALL_PROJECTS;
}

export const useProjectScopeStore = create<ProjectScopeState>((set) => ({
  scopeId: readPersistedScope(),

  setScopeId: (scopeId) => {
    const next = scopeId.trim();
    set({ scopeId: next });
    writeJsonStorage(STORAGE_KEYS.projectScope, next);
  },
}));

/**
 * The id a record created **right now** should carry.
 *
 * Under All projects that is `Internal`, because there is no "no project" state and a resource
 * created with nothing selected is a studio-wide resource. Exposed as a function so a non-React
 * create path (a store action, a service call site) stamps the same value as a panel's
 * `useProjectScope().createProjectId` — one rule, not a literal at every creator.
 *
 * A store action cannot re-validate the id against the project list (that is the hook's job, and it
 * has the collection); an id naming a project that was just deleted resolves to `Internal` at read
 * time anyway, so the worst case is one save landing in Internal rather than failing.
 */
export function projectIdForCreate(): string {
  return useProjectScopeStore.getState().scopeId.trim() || INTERNAL_PROJECT_ID;
}

/**
 * Whether a record is inside the scope right now — for **non-React** call sites only (a store action, a
 * service, an auto-select after a fetch).
 *
 * A component reads `useProjectScope().isVisible` instead: it already holds the project list and
 * re-renders when the scope changes, which a plain function cannot. Without that list a legacy project
 * *name* resolves to `Internal`, which is the same read-time rule the resolver applies everywhere else.
 */
export function isInCurrentScope(record: ProjectAttribution | null | undefined): boolean {
  return isVisibleInScope(record, useProjectScopeStore.getState().scopeId.trim(), []);
}
