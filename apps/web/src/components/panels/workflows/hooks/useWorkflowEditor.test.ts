import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { editorSnapshot, useWorkflowEditor } from './useWorkflowEditor';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The workflow editor's state machine.
 *
 * This is the largest untested surface left in the panel, and every rule here is one somebody would
 * notice breaking: adding a node cascades it beside the selection, a trigger never takes an inbound
 * edge, deleting a node takes its edges with it, Execute saves **first** (the server runs the stored
 * graph, so an unsaved canvas would run something else), and a failed run says so instead of going
 * quiet.
 */
const runWorkflow = vi.hoisted(() => vi.fn());
vi.mock('@/lib/queries/collections', () => ({ runWorkflow }));

function workflow(overrides: Partial<Workflow> = {}): Workflow {
  return {
    id: 'wf-1',
    name: 'Nightly export',
    description: '',
    project: 'default',
    category: 'media',
    enabled: true,
    nodes: [
      { id: 'n1', type: 'trigger.manual', label: 'Start', x: 0, y: 0, config: {} },
      { id: 'n2', type: 'image.generate', label: 'Render', x: 220, y: 0, config: { prompt: 'a fox' } },
    ],
    edges: [{ id: 'e1', from: 'n1', to: 'n2' }],
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  } as Workflow;
}

function run(overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: 'run-1',
    workflowId: 'wf-1',
    workflowName: 'Nightly export',
    status: 'completed',
    trigger: 'manual',
    startedAt: '2026-10-15T09:00:00.000Z',
    output: { n1: { at: '09:00' }, n2: { images: 1 } },
    ...overrides,
  } as WorkflowRun;
}

function setup(options: { workflow?: Workflow; latestRun?: WorkflowRun | null } = {}) {
  const onSave = vi.fn(async () => {});
  const view = renderHook(() =>
    useWorkflowEditor({
      workflow: options.workflow ?? workflow(),
      latestRun: options.latestRun ?? null,
      onSave,
    }),
  );
  return { api: view.result, onSave, view };
}

beforeEach(() => {
  runWorkflow.mockReset();
  useOrchestrationStore.setState({ pushToast: vi.fn() });
});

describe('useWorkflowEditor — the canvas', () => {
  it('builds the graph from the stored workflow and starts clean', () => {
    const { api } = setup();

    expect(api.current.nodes.map((node) => node.id)).toEqual(['n1', 'n2']);
    expect(api.current.edges.map((edge) => edge.id)).toEqual(['e1']);
    expect(api.current.dirty).toBe(false);
  });

  it('adds a node beside the selection, selects it, and marks the canvas dirty', () => {
    const { api } = setup();

    act(() => api.current.selectNode('n2'));
    let id = '';
    act(() => {
      id = api.current.addNode('image.upscale', 'Upscale');
    });

    const added = api.current.nodes.find((node) => node.id === id);
    // One cascade step to the right of the node it was added from.
    expect(added?.position).toEqual({ x: 220 + 220, y: 0 });
    expect(added?.data).toMatchObject({ label: 'Upscale', nodeType: 'image.upscale', config: {} });
    expect(api.current.selection).toEqual({ kind: 'node', id });
    expect(api.current.dirty).toBe(true);
  });

  it('cascades from the last node when nothing is selected', () => {
    const { api } = setup();

    let id = '';
    act(() => {
      id = api.current.addNode('image.generate', 'Another');
    });

    expect(api.current.nodes.find((node) => node.id === id)?.position).toEqual({ x: 220 + 220, y: 0 });
  });

  it('wires a new node to the handle it was added from — unless it is a trigger', () => {
    const { api } = setup();

    act(() => {
      api.current.addNode('image.generate', 'From handle', { connectFrom: 'n2' });
    });
    expect(api.current.edges).toHaveLength(2);
    expect(api.current.edges[1]).toMatchObject({ source: 'n2', target: api.current.selection?.id });

    const before = api.current.edges.length;
    act(() => {
      api.current.addNode('trigger.schedule', 'Schedule', { connectFrom: 'n2' });
    });
    // A trigger is a source, never a target.
    expect(api.current.edges).toHaveLength(before);
  });

  it('writes and clears an edge arm label, and marks the canvas dirty', () => {
    const { api } = setup();

    act(() => api.current.setEdgeLabel('e1', 'false'));
    expect(api.current.edges[0]).toMatchObject({ id: 'e1', label: 'false' });
    expect(api.current.dirty).toBe(true);

    act(() => api.current.setEdgeLabel('e1', null));
    expect(api.current.edges[0].label).toBeUndefined();
  });

  it('exposes the selected edge so the inspector can describe it', () => {
    const { api } = setup();

    act(() => api.current.selectEdge('e1'));

    expect(api.current.selection).toEqual({ kind: 'edge', id: 'e1' });
    expect(api.current.selectedEdge?.id).toBe('e1');
    // A node is not selected at the same time, which is what the inspector keys on.
    expect(api.current.selectedNode).toBeNull();
  });

  it('removes a node with its edges, and an edge on its own', () => {
    const { api } = setup();

    act(() => api.current.selectNode('n2'));
    act(() => api.current.deleteSelection());
    expect(api.current.nodes.map((node) => node.id)).toEqual(['n1']);
    // The edge that touched it went with it.
    expect(api.current.edges).toEqual([]);
    expect(api.current.selection).toBeNull();

    act(() => api.current.selectEdge('missing'));
    act(() => api.current.deleteSelection());
    expect(api.current.nodes.map((node) => node.id)).toEqual(['n1']);
  });

  it('deletes nothing when nothing is selected', () => {
    const { api } = setup();

    act(() => api.current.deleteSelection());

    expect(api.current.nodes).toHaveLength(2);
    expect(api.current.edges).toHaveLength(1);
  });
});

describe('useWorkflowEditor — editing a node', () => {
  it('renames a node and patches one config key at a time', () => {
    const { api } = setup();

    act(() => api.current.renameNode('n2', 'Render (hi-res)'));
    act(() => api.current.updateNodeConfig('n2', 'steps', 30));

    const node = api.current.nodes.find((entry) => entry.id === 'n2');
    expect(node?.data.label).toBe('Render (hi-res)');
    // The existing keys survive a patch.
    expect(node?.data.config).toEqual({ prompt: 'a fox', steps: 30 });
  });

  it('removes one config key without disturbing the others', () => {
    const { api } = setup();

    act(() => api.current.updateNodeConfig('n2', 'steps', 30));
    act(() => api.current.removeNodeConfigKey('n2', 'steps'));

    expect(api.current.nodes.find((entry) => entry.id === 'n2')?.data.config).toEqual({ prompt: 'a fox' });
  });

  it('leaves other nodes alone when one is edited', () => {
    const { api } = setup();

    act(() => api.current.renameNode('n2', 'Renamed'));

    expect(api.current.nodes.find((entry) => entry.id === 'n1')?.data.label).toBe('Start');
  });

  it('exposes the selected node, and nothing for a selection that is an edge', () => {
    const { api } = setup();

    act(() => api.current.selectNode('n2'));
    expect(api.current.selectedNode?.id).toBe('n2');

    act(() => api.current.selectEdge('e1'));
    expect(api.current.selectedNode).toBeNull();

    act(() => api.current.clearSelection());
    expect(api.current.selection).toBeNull();
  });

  it('connects two nodes with a styled edge', () => {
    const { api } = setup();

    act(() => api.current.onConnect({ source: 'n2', target: 'n1' } as never));

    const added = api.current.edges.at(-1)!;
    expect(added).toMatchObject({ source: 'n2', target: 'n1', type: 'smoothstep' });
    expect(added.id).toBeTruthy();
  });

  it('replaces the canvas when the same editor is pointed at another workflow', () => {
    const first = workflow();
    const second = workflow({
      id: 'wf-2',
      nodes: [{ id: 'x1', type: 'trigger.manual', label: 'Only', x: 0, y: 0, config: {} }],
      edges: [],
    });
    const onSave = vi.fn(async () => {});
    const view = renderHook(
      ({ current }: { current: Workflow }) => useWorkflowEditor({ workflow: current, latestRun: null, onSave }),
      {
        initialProps: { current: first },
      },
    );

    act(() => view.result.current.addNode('image.generate', 'Unsaved'));
    expect(view.result.current.nodes).toHaveLength(3);

    // The reset effect keys on the workflow *id*, so a different workflow rebuilds the canvas.
    view.rerender({ current: second });

    expect(view.result.current.nodes.map((node) => node.id)).toEqual(['x1']);
    expect(view.result.current.dirty).toBe(false);
  });
});

describe('useWorkflowEditor — save and run', () => {
  it('saves the canvas through the callback, with saving on while it runs', async () => {
    const { api, onSave } = setup();

    await act(async () => {
      await api.current.save();
    });

    expect(onSave).toHaveBeenCalledTimes(1);
    const [savedWorkflow, nodes, edges] = onSave.mock.calls[0] as unknown as [Workflow, unknown[], unknown[]];
    expect(savedWorkflow.id).toBe('wf-1');
    expect(nodes).toHaveLength(2);
    expect(edges).toHaveLength(1);
    expect(api.current.saving).toBe(false);
  });

  it('saves before running, then paints the run it triggered', async () => {
    const { api, onSave } = setup();
    runWorkflow.mockResolvedValue(run());

    await act(async () => {
      await api.current.run();
    });

    // The server executes the stored graph, so an unsaved canvas would run something else.
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(runWorkflow).toHaveBeenCalledWith('wf-1');
    expect(api.current.activeRun?.id).toBe('run-1');
    expect(api.current.running).toBe(false);
  });

  it('reports a failed run instead of going quiet', async () => {
    // The hook selects `pushToast` at render, so the spy has to exist before it mounts.
    const pushToast = vi.fn();
    useOrchestrationStore.setState({ pushToast });
    const { api } = setup();
    runWorkflow.mockRejectedValue(new Error('server down'));

    await act(async () => {
      await api.current.run();
    });

    expect(pushToast).toHaveBeenCalledWith('Failed to run workflow');
    expect(api.current.running).toBe(false);
    // The save still happened: the canvas it would have run is stored.
    expect(api.current.activeRun).toBeNull();
  });

  it('describes the latest run when the editor has not run one itself', () => {
    const { api } = setup({ latestRun: run({ id: 'run-old' }) });

    expect(api.current.activeRun?.id).toBe('run-old');
    expect(api.current.nodeStatuses.get('n1')).toBe('ok');
    expect(api.current.nodeStatuses.get('n2')).toBe('ok');
    expect(api.current.logLines[0]).toContain('Nightly export');
  });

  it('reports no statuses and no log when nothing has run', () => {
    const { api } = setup();

    expect(api.current.nodeStatuses.size).toBe(0);
    expect(api.current.logLines).toEqual([]);
  });
});

describe('useWorkflowEditor — the awkward edges', () => {
  it('clears the selection when handed null', () => {
    const { api } = setup();

    act(() => api.current.selectNode('n1'));
    act(() => api.current.selectNode(null));
    expect(api.current.selection).toBeNull();

    act(() => api.current.selectEdge('e1'));
    act(() => api.current.selectEdge(null));
    expect(api.current.selection).toBeNull();
  });

  it('reports no selected node once the selected one is gone', () => {
    const { api } = setup();

    act(() => api.current.selectNode('n2'));
    // Something outside the hook removed it (a version restore, say).
    act(() => api.current.setNodes((current) => current.filter((node) => node.id !== 'n2')));

    expect(api.current.selection).toEqual({ kind: 'node', id: 'n2' });
    expect(api.current.selectedNode).toBeNull();
  });

  it('places a node where it is told to, when a position is given', () => {
    const { api } = setup();

    let id = '';
    act(() => {
      id = api.current.addNode('image.generate', 'Dropped', { position: { x: 640, y: 480 } });
    });

    expect(api.current.nodes.find((node) => node.id === id)?.position).toEqual({ x: 640, y: 480 });
  });

  it('cascades from the origin on an empty canvas', () => {
    const { api } = setup({ workflow: workflow({ nodes: [], edges: [] }) });

    act(() => {
      api.current.addNode('trigger.manual', 'First');
    });

    // No anchor and no existing nodes: the first node lands at the origin.
    expect(api.current.nodes[0]?.position).toEqual({ x: 80, y: 80 });
  });

  it('adds a config key to a node that has no config yet', () => {
    const { api } = setup();

    act(() =>
      api.current.setNodes((current) =>
        current.map((node) => ({ ...node, data: { ...node.data, config: undefined } })),
      ),
    );
    act(() => api.current.updateNodeConfig('n1', 'delay', 5));
    expect(api.current.nodes[0]?.data.config).toEqual({ delay: 5 });

    act(() => api.current.removeNodeConfigKey('n1', 'delay'));
    expect(api.current.nodes[0]?.data.config).toEqual({});
  });

  it('falls back to the node type when a node carries no label', () => {
    const { api } = setup({ latestRun: run() });

    act(() =>
      api.current.setNodes((current) => current.map((node) => ({ ...node, data: { nodeType: node.data.nodeType } }))),
    );

    // Header, one line per node, and a closing line — each node labelled by its catalogue type
    // rather than an empty string.
    expect(api.current.logLines).toHaveLength(4);
    expect(api.current.logLines[1]).not.toContain('undefined');
    expect(api.current.logLines[1]).toContain('Manual trigger');
  });
});

describe('editorSnapshot', () => {
  it('serializes the canvas back into the stored workflow shape', () => {
    const { api } = setup();
    act(() => api.current.renameNode('n2', 'Render (hi-res)'));

    const saved = editorSnapshot(workflow(), api.current.nodes, api.current.edges);

    expect(saved.id).toBe('wf-1');
    expect(saved.nodes.find((node) => node.id === 'n2')).toMatchObject({
      label: 'Render (hi-res)',
      type: 'image.generate',
      x: 220,
      y: 0,
      config: { prompt: 'a fox' },
    });
    expect(saved.edges).toEqual([{ id: 'e1', from: 'n1', to: 'n2' }]);
  });

  it('rounds fractional drag positions, so a save does not accumulate float noise', () => {
    const { api } = setup();
    act(() => api.current.setNodes((current) => current.map((node) => ({ ...node, position: { x: 10.6, y: 20.2 } }))));

    const saved = editorSnapshot(workflow(), api.current.nodes, api.current.edges);

    expect(saved.nodes.map((node) => [node.x, node.y])).toEqual([
      [11, 20],
      [11, 20],
    ]);
  });
});
