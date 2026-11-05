import { describe, expect, it } from 'vitest';
import type { Project, ProjectScopeRow } from './index.js';
import {
  AI_CLIPS_PROJECT_ID,
  BUILT_IN_PROJECTS,
  INTERNAL_PROJECT_ID,
  LOFIAISTUDIO_PROJECT_ID,
  builtInProjectRow,
  ensureBuiltInProjects,
  isVisibleInScope,
  needsBuiltInFlag,
  projectAttributionProblem,
  resolveProjectId,
  scopeLabel,
} from './projects.js';

const projects: ProjectScopeRow[] = [
  { id: INTERNAL_PROJECT_ID, name: 'Internal' },
  { id: LOFIAISTUDIO_PROJECT_ID, name: 'LoFi AI Studio' },
  { id: AI_CLIPS_PROJECT_ID, name: 'AI Clips' },
];

/** A complete project row, so the built-in tests do not restate eight fields each time. */
function project(overrides: Partial<Project> = {}): Project {
  return {
    id: 'project-custom',
    name: 'Custom',
    description: '',
    status: 'active',
    environment: 'local',
    members: [],
    retentionDays: 30,
    nodes: [],
    edges: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('resolveProjectId', () => {
  it('reads the id first', () => {
    expect(resolveProjectId({ projectId: AI_CLIPS_PROJECT_ID }, projects)).toBe(AI_CLIPS_PROJECT_ID);
  });

  it('never lets the legacy name override a valid id', () => {
    // A row re-scoped from the drawer says both; the record is the id.
    expect(resolveProjectId({ projectId: AI_CLIPS_PROJECT_ID, project: 'Internal' }, projects)).toBe(
      AI_CLIPS_PROJECT_ID,
    );
  });

  it('resolves the legacy name the seed writes', () => {
    // Seeded agents and workflows carry `project: 'Internal'` — a name, not an id.
    expect(resolveProjectId({ project: 'Internal' }, projects)).toBe(INTERNAL_PROJECT_ID);
    expect(resolveProjectId({ project: 'AI Clips' }, projects)).toBe(AI_CLIPS_PROJECT_ID);
  });

  it('matches the legacy name case-insensitively', () => {
    expect(resolveProjectId({ project: 'lofi ai studio' }, projects)).toBe(LOFIAISTUDIO_PROJECT_ID);
  });

  it('accepts a legacy value that is already an id', () => {
    expect(resolveProjectId({ project: AI_CLIPS_PROJECT_ID }, projects)).toBe(AI_CLIPS_PROJECT_ID);
  });

  it('falls back to Internal for an unknown name, an unknown id, or nothing at all', () => {
    // Strict isolation: an unattributed row is studio-wide, and studio-wide lives in Internal.
    expect(resolveProjectId({ project: 'Some Deleted Project' }, projects)).toBe(INTERNAL_PROJECT_ID);
    expect(resolveProjectId({ projectId: 'project-gone' }, projects)).toBe(INTERNAL_PROJECT_ID);
    expect(resolveProjectId({}, projects)).toBe(INTERNAL_PROJECT_ID);
    expect(resolveProjectId(null, projects)).toBe(INTERNAL_PROJECT_ID);
    expect(resolveProjectId({ projectId: '   ', project: '  ' }, projects)).toBe(INTERNAL_PROJECT_ID);
  });

  it('trusts an explicit id while the project list has not loaded', () => {
    // Pinning every row to Internal during the first render would flash the wrong scope.
    expect(resolveProjectId({ projectId: 'project-gone' }, [])).toBe('project-gone');
  });

  it('still falls back to Internal with no list and no attribution', () => {
    expect(resolveProjectId({}, [])).toBe(INTERNAL_PROJECT_ID);
  });
});

describe('isVisibleInScope', () => {
  it('shows everything under All projects', () => {
    expect(isVisibleInScope({}, '', projects)).toBe(true);
    expect(isVisibleInScope({ projectId: AI_CLIPS_PROJECT_ID }, '', projects)).toBe(true);
  });

  it('shows only the selected project', () => {
    expect(isVisibleInScope({ projectId: AI_CLIPS_PROJECT_ID }, AI_CLIPS_PROJECT_ID, projects)).toBe(true);
    expect(isVisibleInScope({ projectId: AI_CLIPS_PROJECT_ID }, LOFIAISTUDIO_PROJECT_ID, projects)).toBe(false);
  });

  it('shows a global record in every project, and only explicitly', () => {
    const global = { projectId: AI_CLIPS_PROJECT_ID, scope: 'global' as const };
    expect(isVisibleInScope(global, LOFIAISTUDIO_PROJECT_ID, projects)).toBe(true);
    expect(isVisibleInScope({ projectId: AI_CLIPS_PROJECT_ID }, LOFIAISTUDIO_PROJECT_ID, projects)).toBe(false);
  });

  it('treats an unattributed record as Internal', () => {
    expect(isVisibleInScope({}, INTERNAL_PROJECT_ID, projects)).toBe(true);
    expect(isVisibleInScope({}, AI_CLIPS_PROJECT_ID, projects)).toBe(false);
  });
});

describe('scopeLabel', () => {
  it('names the scope, and the raw id when the project is gone', () => {
    expect(scopeLabel(projects, '')).toBe('All projects');
    expect(scopeLabel(projects, AI_CLIPS_PROJECT_ID)).toBe('AI Clips');
    expect(scopeLabel(projects, 'project-gone')).toBe('project-gone');
  });
});

describe('projectAttributionProblem', () => {
  it('accepts the three shapes a write may carry', () => {
    expect(projectAttributionProblem({})).toBeUndefined();
    expect(projectAttributionProblem({ projectId: AI_CLIPS_PROJECT_ID })).toBeUndefined();
    expect(projectAttributionProblem({ scope: 'global' })).toBeUndefined();
    expect(projectAttributionProblem({ project: 'Internal' })).toBeUndefined();
  });

  it('refuses what the panel could not render', () => {
    expect(projectAttributionProblem({ projectId: 7 })).toBe('projectId must be a string');
    expect(projectAttributionProblem({ project: false })).toBe('project must be a string');
    // Anything else is not a scope the filter understands, and a typo would silently isolate a row.
    expect(projectAttributionProblem({ scope: 'everywhere' })).toBe("scope must be 'global' or 'project'");
  });
});

describe('built-in projects', () => {
  it('names Internal and the reference project, and nothing else', () => {
    expect(BUILT_IN_PROJECTS.map((spec) => spec.id)).toEqual([INTERNAL_PROJECT_ID, LOFIAISTUDIO_PROJECT_ID]);
  });

  it('builds a row the gallery and the editor can both read', () => {
    const row = builtInProjectRow(BUILT_IN_PROJECTS[0]!, '2026-02-03T04:05:06.000Z');

    expect(row).toMatchObject({
      id: INTERNAL_PROJECT_ID,
      name: 'Internal',
      status: 'active',
      environment: 'local',
      builtIn: true,
      members: [],
      nodes: [],
      edges: [],
      createdAt: '2026-02-03T04:05:06.000Z',
    });
    expect(row.retentionDays).toBeGreaterThan(0);
  });

  it('adds only what is missing', () => {
    const existing = [project({ id: INTERNAL_PROJECT_ID, name: 'Renamed internal' })];

    const added = ensureBuiltInProjects(existing, '2026-01-01T00:00:00.000Z');

    expect(added.map((row) => row.id)).toEqual([LOFIAISTUDIO_PROJECT_ID]);
    // Add-only: a renamed Internal keeps its name, because the scope rules match the id.
    expect(existing[0]!.name).toBe('Renamed internal');
  });

  it('adds nothing when both are present', () => {
    const existing = [project({ id: INTERNAL_PROJECT_ID }), project({ id: LOFIAISTUDIO_PROJECT_ID })];

    expect(ensureBuiltInProjects(existing, '2026-01-01T00:00:00.000Z')).toEqual([]);
  });

  it('flags a built-in row that predates the flag, and nothing else', () => {
    expect(needsBuiltInFlag(project({ id: INTERNAL_PROJECT_ID }))).toBe(true);
    expect(needsBuiltInFlag(project({ id: INTERNAL_PROJECT_ID, builtIn: true }))).toBe(false);
    expect(needsBuiltInFlag(project({ id: AI_CLIPS_PROJECT_ID }))).toBe(false);
    expect(needsBuiltInFlag(project({ id: 'project-custom' }))).toBe(false);
  });
});
