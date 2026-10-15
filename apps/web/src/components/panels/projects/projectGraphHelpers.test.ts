import { describe, expect, it } from 'vitest';
import type { Project, ProjectNode } from '@lofiaistudio/shared';
import type { Node } from '@xyflow/react';
import {
  filterProjects,
  flowToProjectNode,
  generateId,
  isNodeDimmed,
  nodeEnvironment,
  projectCardStats,
  projectNodeToFlow,
  projectPreviewLayout,
  projectStatusCounts,
} from './projectGraphHelpers';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    name: 'Test',
    description: '',
    status: 'active',
    environment: 'local',
    members: [],
    retentionDays: 90,
    nodes: [],
    edges: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeNode(overrides: Partial<ProjectNode> & { id: string }): ProjectNode {
  return { type: 'service', label: 'svc', x: 0, y: 0, config: {}, ...overrides };
}

function flowNode(id: string, nodeType: string, parentId?: string): Node {
  return { id, type: 'projectNode', position: { x: 10, y: 20 }, data: { nodeType, parentId } };
}

describe('generateId', () => {
  it('returns a v4-shaped, unique id', () => {
    const id = generateId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(generateId()).not.toBe(generateId());
  });
});

describe('flow conversions', () => {
  it('round-trips a saved node through the canvas', () => {
    const saved = makeNode({ id: 'n1', type: 'database', label: 'SQLite', x: 40, y: 60, config: { dbType: 'sqlite' } });
    expect(flowToProjectNode(projectNodeToFlow(saved))).toEqual(saved);
  });

  it('keeps a parentId when one is set and drops it when absent', () => {
    const child = flowToProjectNode(flowNode('n2', 'service', 'env-1'));
    expect(child.parentId).toBe('env-1');

    const orphan = flowToProjectNode(flowNode('n3', 'service'));
    expect('parentId' in orphan).toBe(false);
  });

  it('does not set a style override, so the card owns its own appearance', () => {
    expect(projectNodeToFlow(makeNode({ id: 'n1' })).style).toBeUndefined();
  });
});

describe('nodeEnvironment', () => {
  const env = flowNode('env-1', 'environment.prod');

  it('reads the node own environment type', () => {
    expect(nodeEnvironment(flowNode('n1', 'environment.dev'), [])).toBe('dev');
  });

  it('reads the environment of the node it is parented to', () => {
    expect(nodeEnvironment(flowNode('n2', 'service', 'env-1'), [env])).toBe('prod');
  });

  it('returns null with no parent, or a parent that is not an environment', () => {
    expect(nodeEnvironment(flowNode('n3', 'service'), [env])).toBeNull();
    expect(nodeEnvironment(flowNode('n4', 'service', 'svc-1'), [flowNode('svc-1', 'service')])).toBeNull();
  });
});

describe('isNodeDimmed', () => {
  const nodes = [flowNode('env-1', 'environment.dev'), flowNode('env-2', 'environment.prod')];

  it('never dims when the filter is off', () => {
    expect(isNodeDimmed(flowNode('n1', 'environment.prod'), nodes, 'all')).toBe(false);
  });

  it('dims a node whose environment is not the filtered one', () => {
    expect(isNodeDimmed(flowNode('n1', 'environment.prod'), nodes, 'dev')).toBe(true);
    expect(isNodeDimmed(flowNode('n2', 'environment.dev'), nodes, 'dev')).toBe(false);
  });

  it('never dims a node that belongs to no environment', () => {
    expect(isNodeDimmed(flowNode('n3', 'service'), nodes, 'dev')).toBe(false);
  });
});

describe('projectCardStats', () => {
  it('counts nodes, environments, containers, resources and members', () => {
    const project = makeProject({
      environment: 'local',
      members: [{ userId: 'u1', role: 'viewer', addedAt: '2026-01-01T00:00:00.000Z' }],
      nodes: [
        makeNode({ id: 'n1', type: 'environment.dev' }),
        makeNode({ id: 'n2', type: 'environment.prod' }),
        makeNode({ id: 'n3', type: 'container.compute' }),
        makeNode({ id: 'n4', type: 'database' }),
        makeNode({ id: 'n5', type: 'service' }),
      ],
    });

    expect(projectCardStats(project)).toEqual({
      nodeCount: 5,
      envCount: 2,
      containerCount: 1,
      resourceCount: 1,
      memberCount: 1,
      isLocal: true,
    });
  });

  it('marks a non-local project as not local', () => {
    expect(projectCardStats(makeProject({ environment: 'production' })).isLocal).toBe(false);
  });
});

describe('projectStatusCounts', () => {
  it('counts each status plus the total', () => {
    const counts = projectStatusCounts([
      makeProject({ id: 'a', status: 'active' }),
      makeProject({ id: 'b', status: 'active' }),
      makeProject({ id: 'c', status: 'paused' }),
      makeProject({ id: 'd', status: 'archived' }),
    ]);
    expect(counts).toEqual({ all: 4, active: 2, paused: 1, archived: 1 });
  });
});

describe('filterProjects', () => {
  const projects = [
    makeProject({
      id: 'a',
      name: 'AI Clips',
      description: 'Short-form content',
      status: 'active',
      environment: 'local',
    }),
    makeProject({
      id: 'b',
      name: 'Internal',
      description: 'Workspace automation',
      status: 'paused',
      environment: 'staging',
    }),
    makeProject({ id: 'c', name: 'Test', description: 'Test Project', status: 'active', environment: 'production' }),
    makeProject({ id: 'd', name: 'Archive me', description: 'Old work', status: 'archived', environment: 'local' }),
  ];

  it('returns everything when nothing is filtered', () => {
    expect(filterProjects(projects, { status: 'all', environment: 'all', query: '' })).toHaveLength(4);
  });

  it('filters by status', () => {
    expect(filterProjects(projects, { status: 'active', environment: 'all', query: '' }).map((p) => p.id)).toEqual([
      'a',
      'c',
    ]);
  });

  it('filters by environment', () => {
    expect(filterProjects(projects, { status: 'all', environment: 'local', query: '' }).map((p) => p.id)).toEqual([
      'a',
      'd',
    ]);
  });

  it('searches name and description, case-insensitively, trimming the query', () => {
    expect(filterProjects(projects, { status: 'all', environment: 'all', query: '  clips ' }).map((p) => p.id)).toEqual(
      ['a'],
    );
    expect(
      filterProjects(projects, { status: 'all', environment: 'all', query: 'automation' }).map((p) => p.id),
    ).toEqual(['b']);
  });

  it('combines the three filters', () => {
    expect(
      filterProjects(projects, { status: 'active', environment: 'local', query: 'clips' }).map((p) => p.id),
    ).toEqual(['a']);
    expect(filterProjects(projects, { status: 'archived', environment: 'production', query: '' })).toEqual([]);
  });
});

describe('projectPreviewLayout', () => {
  it('reports an empty canvas for a project with no nodes', () => {
    expect(projectPreviewLayout(makeProject())).toEqual({ points: [], segments: [], empty: true });
  });

  it('places every node inside the viewBox', () => {
    const project = makeProject({
      nodes: [
        makeNode({ id: 'n1', x: 0, y: 0 }),
        makeNode({ id: 'n2', x: 900, y: 400 }),
        makeNode({ id: 'n3', x: 400, y: 200 }),
      ],
      edges: [
        { id: 'e1', from: 'n1', to: 'n2' },
        { id: 'e2', from: 'n2', to: 'n3' },
      ],
    });

    const layout = projectPreviewLayout(project);
    expect(layout.empty).toBe(false);
    expect(layout.points).toHaveLength(3);
    expect(layout.segments).toHaveLength(2);
    for (const point of layout.points) {
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(310);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(78);
    }
  });

  it('drops edges whose endpoints are missing', () => {
    const project = makeProject({
      nodes: [makeNode({ id: 'n1' })],
      edges: [{ id: 'e1', from: 'n1', to: 'ghost' }],
    });
    expect(projectPreviewLayout(project).segments).toEqual([]);
  });

  it('gives a single node a centred point and no segments', () => {
    const layout = projectPreviewLayout(makeProject({ nodes: [makeNode({ id: 'only' })] }));
    expect(layout.points).toHaveLength(1);
    expect(layout.segments).toEqual([]);
    expect(layout.points[0]?.x).toBeCloseTo(155);
    expect(layout.points[0]?.y).toBeCloseTo(39);
  });
});
