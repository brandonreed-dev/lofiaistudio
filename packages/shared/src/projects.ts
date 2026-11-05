/**
 * Project scoping — the one rule every panel and every record reads.
 *
 * The Studio used to treat its resources as global: an agent, a skill, a workflow or a job was
 * simply "in the Studio", and the only thing resembling a workspace was a free-text `project`
 * field on `Agent` and `Workflow` that nothing filtered by. The Projects panel is the operational
 * hub now, so a project is a **scope**:
 *
 * - a record belongs to exactly one project (`projectId`), or
 * - it is explicitly `global` (available everywhere), which is the only way out of isolation.
 *
 * Three rules make that workable across a codebase with rows written before the field existed:
 *
 * 1. **`projectId` is the record; `project` is legacy display text.** Seeded agents and workflows
 *    carry `project: 'Internal'` — a *name* — and the quick-create drawer writes the same. The
 *    resolver reads the id first, then matches the name against a real project row, so neither
 *    kind of row needs rewriting to be correctly scoped.
 * 2. **An unknown or absent attribution is `Internal`, not "everything".** Strict isolation is the
 *    chosen default (`docs/refactor/15-projects-sprint.md`): a resource nobody assigned is a
 *    studio-wide resource, and studio-wide resources live in Internal. The alternative — treating
 *    unattributed rows as global — would make the filter look broken for exactly the rows it
 *    cannot see, and would let a forgotten record leak into every project.
 * 3. **`global` is explicit and never inferred.** A universal skill says so; nothing else does.
 *
 * The functions here are pure and take the project list as an argument, so the same rule serves a
 * panel (which has the collection in hand), a route (which reads the repository) and a test.
 */

import type { Project } from './types/projects.js';

/** The project that owns studio-wide resources — the seeded `Internal` row. */
export const INTERNAL_PROJECT_ID = 'project-internal';
export const INTERNAL_PROJECT_NAME = 'Internal';

/** The reference project that models this repository. */
export const LOFIAISTUDIO_PROJECT_ID = 'project-lofiaistudio';
export const LOFIAISTUDIO_PROJECT_NAME = 'LoFi AI Studio';

/** The seeded content project, named here so the seed and the scope rules cannot disagree. */
export const AI_CLIPS_PROJECT_ID = 'project-ai-clips';

/**
 * The projects the feature depends on, in the order a picker would prefer them.
 *
 * `AI Clips` is deliberately absent: it is seed *content* rather than a built-in the Studio
 * guarantees, and a name that resolves to a project row nobody has is already handled (it falls
 * back to Internal). Only the two ids the rest of this module names as constants are ensured.
 */
export const BUILT_IN_PROJECTS = [
  {
    id: INTERNAL_PROJECT_ID,
    name: INTERNAL_PROJECT_NAME,
    description: 'Studio-wide resources: outputs, vector indices, and anything not assigned to a project.',
  },
  {
    id: LOFIAISTUDIO_PROJECT_ID,
    name: LOFIAISTUDIO_PROJECT_NAME,
    description: "Reference project modelling LoFi AI Studio's own architecture and repository.",
  },
] as const;

/** Whether a record is available in every project or bound to one. Absent means bound. */
export type ProjectScope = 'global' | 'project';

/**
 * What a record has to say about its project.
 *
 * `project` is the legacy display text (a name on seeded rows, an id on newer ones) and stays for
 * as long as rows carry it; `projectId` is what every writer stamps from now on.
 */
export interface ProjectAttribution {
  projectId?: string;
  project?: string;
  scope?: ProjectScope;
}

/** The minimum a project row must say to be used for resolution (id + a name to match). */
export interface ProjectScopeRow {
  id: string;
  name: string;
}

/**
 * The project a record belongs to, always a concrete id.
 *
 * Precedence: `projectId` → legacy `project` (matched by id, then by name, case-insensitively) →
 * `INTERNAL_PROJECT_ID`.
 *
 * A non-empty `projects` list is what makes the "unknown id" rule possible: an id no project has is
 * not trusted, because the row it names was deleted or never existed and rendering it in a project
 * nobody can select would be a ghost. When the list is **empty** (not read yet) an explicit id is
 * returned as-is rather than pinning every row to Internal for the duration of the load — the
 * picker treats "no projects" as "nothing to narrow by".
 */
export function resolveProjectId(
  record: ProjectAttribution | null | undefined,
  projects: readonly ProjectScopeRow[],
): string {
  const explicit = record?.projectId?.trim();
  if (explicit) {
    if (projects.length === 0) return explicit;
    if (projects.some((project) => project.id === explicit)) return explicit;
  }

  const legacy = record?.project?.trim();
  if (legacy) {
    const byId = projects.find((project) => project.id === legacy);
    if (byId) return byId.id;
    const needle = legacy.toLowerCase();
    const byName = projects.find((project) => project.name.toLowerCase() === needle);
    if (byName) return byName.id;
  }

  return INTERNAL_PROJECT_ID;
}

/**
 * Whether a record shows under a scope.
 *
 * `scopeId` is `''` for **All projects** — the default, and the only scope that shows everything.
 * Otherwise a record is visible when it is `global` or when it resolves to that project.
 */
export function isVisibleInScope(
  record: ProjectAttribution | null | undefined,
  scopeId: string,
  projects: readonly ProjectScopeRow[],
): boolean {
  if (!scopeId) return true;
  if (record?.scope === 'global') return true;
  return resolveProjectId(record, projects) === scopeId;
}

/** The label a picker or a caption shows for a scope value. */
export function scopeLabel(projects: readonly ProjectScopeRow[], scopeId: string): string {
  if (!scopeId) return 'All projects';
  return projects.find((project) => project.id === scopeId)?.name ?? scopeId;
}

/**
 * Validate the attribution fields of a write body.
 *
 * Returned rather than thrown, because it has the same three readers every other cross-cutting rule
 * in this package has (a route validator, the panel's draft check and a test). Only the fields that
 * are **present** are judged, so a partial patch — which `PUT` merges — is not asked to restate its
 * project.
 */
export function projectAttributionProblem(record: Record<string, unknown>): string | undefined {
  const { projectId, project, scope } = record;
  if (projectId !== undefined && projectId !== null && typeof projectId !== 'string') {
    return 'projectId must be a string';
  }
  if (project !== undefined && project !== null && typeof project !== 'string') {
    return 'project must be a string';
  }
  if (scope !== undefined && scope !== 'global' && scope !== 'project') {
    return "scope must be 'global' or 'project'";
  }
  return undefined;
}

// ── Built-in rows ───────────────────────────────────────────────────────────

/**
 * One built-in project, complete enough for the generic CRUD surface.
 *
 * `nodes`/`edges`/`members` are empty rather than absent: a project row is read by the gallery, the
 * editor and the canvas, all of which already tolerate `?? []`, but an empty array states "there is
 * nothing here yet" where `undefined` reads as "this row is partial".
 */
export function builtInProjectRow(spec: (typeof BUILT_IN_PROJECTS)[number], now: string): Project {
  return {
    id: spec.id,
    name: spec.name,
    description: spec.description,
    status: 'active',
    environment: 'local',
    members: [],
    retentionDays: 90,
    nodes: [],
    edges: [],
    builtIn: true,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * The built-in rows an install is missing.
 *
 * Add-only, exactly like `ensureBuiltInRoles`: an existing row is never replaced, so a user who
 * renamed or archived Internal keeps that decision. What this guarantees is the two ids the scope
 * rules and the storage/code source tables name — without them a fresh-looking install would have a
 * scope picker whose Internal option matches nothing.
 */
export function ensureBuiltInProjects(existing: readonly Project[], now: string): Project[] {
  const byId = new Set(existing.map((project) => project.id));
  return BUILT_IN_PROJECTS.filter((spec) => !byId.has(spec.id)).map((spec) => builtInProjectRow(spec, now));
}

/**
 * True when a built-in row is missing its `builtIn` flag.
 *
 * Separate from {@link ensureBuiltInProjects} because stamping an existing row is an *update* the
 * caller decides to make, not a row to insert — and because the flag is what the gallery uses to
 * keep the two reference projects from being deleted into an inconsistent state.
 */
export function needsBuiltInFlag(project: Project): boolean {
  if (project.builtIn === true) return false;
  return BUILT_IN_PROJECTS.some((spec) => spec.id === project.id);
}
