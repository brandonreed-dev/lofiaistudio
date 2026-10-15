import { describe, expect, it } from 'vitest';
import type { Project, ProjectNode } from '@lofiaistudio/shared';
import type { Edge, Node } from '@xyflow/react';
import { isFlowDirty, projectExportPayload, stableStringify } from './projectEditorHelpers';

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

function savedNode(id: string, type: ProjectNode['type'], x = 0, y = 0): ProjectNode {
  return { id, type, label: `Node ${id}`, x, y, config: {} };
}

function flowNode(id: string, type: string, x = 0, y = 0, parentId?: string): Node {
  return {
    id,
    type: 'projectNode',
    position: { x, y },
    data: { label: `Node ${id}`, nodeType: type, config: {}, parentId },
  };
}

const edge = (id: string, source: string, target: string): Edge => ({ id, source, target });

describe('stableStringify', () => {
  it('ignores object key order', () => {
    expect(stableStringify({ a: 1, b: 2 })).toBe(stableStringify({ b: 2, a: 1 }));
  });

  it('keeps array order significant', () => {
    expect(stableStringify([1, 2])).not.toBe(stableStringify([2, 1]));
  });
});

describe('isFlowDirty', () => {
  const project = makeProject({
    nodes: [savedNode('n1', 'service', 40, 60), savedNode('n2', 'database', 300, 60)],
    edges: [{ id: 'e1', from: 'n1', to: 'n2' }],
  });

  const cleanNodes = [flowNode('n1', 'service', 40, 60), flowNode('n2', 'database', 300, 60)];
  const cleanEdges = [edge('e1', 'n1', 'n2')];

  it('is clean when the canvas matches the saved graph', () => {
    expect(isFlowDirty(project, cleanNodes, cleanEdges)).toBe(false);
  });

  it('ignores ReactFlow re-ordering the arrays', () => {
    expect(isFlowDirty(project, [...cleanNodes].reverse(), cleanEdges)).toBe(false);
  });

  it('is dirty when a node is dragged', () => {
    const moved = [flowNode('n1', 'service', 41, 60), cleanNodes[1]!];
    expect(isFlowDirty(project, moved, cleanEdges)).toBe(true);
  });

  it('is dirty when a node is renamed', () => {
    const renamed: Node[] = [{ ...cleanNodes[0]!, data: { ...cleanNodes[0]!.data, label: 'Renamed' } }, cleanNodes[1]!];
    expect(isFlowDirty(project, renamed, cleanEdges)).toBe(true);
  });

  it('is dirty when a config value changes', () => {
    const configured: Node[] = [
      { ...cleanNodes[0]!, data: { ...cleanNodes[0]!.data, config: { port: 3001 } } },
      cleanNodes[1]!,
    ];
    expect(isFlowDirty(project, configured, cleanEdges)).toBe(true);
  });

  it('is dirty when a parentId is assigned', () => {
    const parented = [flowNode('n1', 'service', 40, 60, 'env-1'), cleanNodes[1]!];
    expect(isFlowDirty(project, parented, cleanEdges)).toBe(true);
  });

  it('is dirty when an edge is added', () => {
    expect(isFlowDirty(project, cleanNodes, [...cleanEdges, edge('e2', 'n2', 'n1')])).toBe(true);
  });
});

describe('projectExportPayload', () => {
  it('exports the canvas graph rather than the saved one', () => {
    const project = makeProject({ nodes: [savedNode('n1', 'service', 0, 0)], edges: [] });
    const payload = projectExportPayload(project, [flowNode('n1', 'service', 120, 240)], [edge('e9', 'n1', 'n1')]);

    expect(payload.nodes).toEqual([{ id: 'n1', type: 'service', label: 'Node n1', x: 120, y: 240, config: {} }]);
    expect(payload.edges).toEqual([{ id: 'e9', from: 'n1', to: 'n1' }]);
    expect(payload.id).toBe('p1');
  });
});
