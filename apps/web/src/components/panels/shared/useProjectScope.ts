import { useMemo } from 'react';
import { INTERNAL_PROJECT_ID, isVisibleInScope, scopeLabel, type ProjectAttribution } from '@lofiaistudio/shared';
import type { Project } from '@lofiaistudio/shared';
import { useCollection } from '@/lib/queries/collections';
import { ALL_PROJECTS, useProjectScopeStore } from '@/stores/projectScopeStore';

export interface ProjectScopeView {
  /** Every project, in collection order — the picker's options. */
  projects: Project[];
  /** The raw stored value (`''` = All projects). */
  scopeId: string;
  /**
   * `scopeId` when it names a project that still exists, otherwise `''`.
   *
   * This is what the panel filters by. A scope pointing at a deleted project falls back to All
   * projects instead of rendering an empty page whose cause is invisible — the `isWorkflowTab`
   * rule, applied to a cross-panel filter.
   */
  effectiveScopeId: string;
  /** The selected project row, when one is selected and still exists. */
  project: Project | undefined;
  /** `All projects` or the selected project's name. */
  label: string;
  setScopeId: (scopeId: string) => void;
  /** Whether a record is visible under this scope (`''` shows everything, `global` always shows). */
  isVisible: (record: ProjectAttribution | null | undefined) => boolean;
  /**
   * The id a **newly created** record should be stamped with.
   *
   * Under All projects that is `Internal`: there is no "no project" state, and a resource created
   * with nothing selected is a studio-wide resource. Writing the literal at each call site is how
   * fifteen creators end up disagreeing about the fallback.
   */
  createProjectId: string;
}

/**
 * The global project scope, resolved against the real project list.
 *
 * Called by each panel's scope picker and by the create paths that stamp a project, so the rule is
 * written once. It is a hook rather than more state because the project list is server state
 * (`useCollection`) and the scope itself is the store's; the two are joined here and nowhere else.
 */
export function useProjectScope(): ProjectScopeView {
  const { data: projects = [] } = useCollection('projects');
  const scopeId = useProjectScopeStore((state) => state.scopeId);
  const setScopeId = useProjectScopeStore((state) => state.setScopeId);

  return useMemo(() => {
    // An empty list means "not read yet": the stored value is kept so the picker does not flash
    // All projects on the first render (the same rule `resolveProjectId` documents).
    const known = projects.some((project) => project.id === scopeId);
    const effectiveScopeId = scopeId && (known || projects.length === 0) ? scopeId : ALL_PROJECTS;

    return {
      projects,
      scopeId,
      effectiveScopeId,
      project: projects.find((project) => project.id === effectiveScopeId),
      label: scopeLabel(projects, effectiveScopeId),
      setScopeId,
      isVisible: (record) => isVisibleInScope(record, effectiveScopeId, projects),
      createProjectId: effectiveScopeId || INTERNAL_PROJECT_ID,
    };
  }, [projects, scopeId, setScopeId]);
}
