import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { WorkflowEditorApi } from '../../hooks/useWorkflowEditor';
import { WorkflowCanvas } from './WorkflowCanvas';

/**
 * The canvas stage.
 *
 * ReactFlow is replaced by a stand-in that keeps the two things the stage actually decides: which
 * handlers it hands ReactFlow (node/edge/pane clicks, which become the tab's selection) and where the
 * picker opens. The rest is the stage's own furniture — zoom readout, fit, delete, execute, logs — so
 * the *viewport* is a fixed `useViewport`, not a real one.
 */
const flow = vi.hoisted(() => ({
  fitView: vi.fn(),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  flowToScreenPosition: vi.fn((point: { x: number; y: number }) => point),
}));

vi.mock('@xyflow/react', () => ({
  ReactFlow: ({
    nodes,
    edges,
    onPaneClick,
    onNodeClick,
    onEdgeClick,
    children,
  }: {
    nodes: { id: string }[];
    edges: { id: string }[];
    onPaneClick: () => void;
    onNodeClick: (event: unknown, node: { id: string }) => void;
    onEdgeClick: (event: unknown, edge: { id: string }) => void;
    children?: ReactNode;
  }) => (
    <div data-testid="react-flow" data-nodes={nodes.length} data-edges={edges.length}>
      <button type="button" aria-label="pane" data-testid="pane" onClick={() => onPaneClick()} />
      {nodes[0] && (
        <button type="button" aria-label="node 0" data-testid="node-0" onClick={() => onNodeClick({}, nodes[0]!)} />
      )}
      {edges[0] && (
        <button type="button" aria-label="edge 0" data-testid="edge-0" onClick={() => onEdgeClick({}, edges[0]!)} />
      )}
      {children}
    </div>
  ),
  Background: () => null,
  BackgroundVariant: { Dots: 'dots' },
  useReactFlow: () => flow,
  useViewport: () => ({ zoom: 1.253 }),
}));

vi.mock('../../nodeCard', () => ({ nodeTypes: {}, nodeIcon: () => null }));
vi.mock('../../nodeCatalog', async () => ({
  ...(await vi.importActual<typeof import('../../nodeCatalog')>('../../nodeCatalog')),
}));

// The picker is its own component with its own suite; here it only has to report a choice.
vi.mock('./NodePicker', () => ({
  NodePicker: ({ onPick, onClose }: { onPick: (choice: unknown) => void; onClose: () => void }) => (
    <div data-testid="node-picker">
      <button
        type="button"
        onClick={() => onPick({ type: 'image.generate', label: 'Generate image', config: { model: 'flux' } })}
      >
        pick generate
      </button>
      <button type="button" onClick={onClose}>
        close picker
      </button>
    </div>
  ),
}));

const useCollection = vi.hoisted(() => vi.fn());
vi.mock('@/lib/queries/collections', () => ({ useCollection }));

function editor(overrides: Partial<WorkflowEditorApi> = {}): WorkflowEditorApi {
  return {
    nodes: [
      { id: 'n1', type: 'workflowNode', position: { x: 0, y: 0 }, data: { label: 'Start' } },
      { id: 'n2', type: 'workflowNode', position: { x: 220, y: 0 }, data: { label: 'Render' } },
    ],
    edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
    onNodesChange: vi.fn(),
    onEdgesChange: vi.fn(),
    setNodes: vi.fn(),
    setEdges: vi.fn(),
    onConnect: vi.fn(),
    selection: null,
    selectedNode: null,
    selectNode: vi.fn(),
    selectEdge: vi.fn(),
    clearSelection: vi.fn(),
    addNode: vi.fn(() => 'new-id'),
    deleteSelection: vi.fn(),
    renameNode: vi.fn(),
    updateNodeConfig: vi.fn(),
    removeNodeConfigKey: vi.fn(),
    dirty: false,
    saving: false,
    running: false,
    save: vi.fn(async () => {}),
    run: vi.fn(async () => {}),
    activeRun: null,
    nodeStatuses: new Map(),
    logLines: [],
    ...overrides,
  } as WorkflowEditorApi;
}

function setup(overrides: Partial<WorkflowEditorApi> = {}, props: { logsOpen?: boolean } = {}) {
  useCollection.mockReturnValue({ data: [] });
  const onSelectionChange = vi.fn();
  const onToggleLogs = vi.fn();
  const api = editor(overrides);
  const view = render(
    <WorkflowCanvas
      editor={api}
      onSelectionChange={onSelectionChange}
      logsOpen={props.logsOpen ?? false}
      onToggleLogs={onToggleLogs}
    />,
  );
  return { api, onSelectionChange, onToggleLogs, ...view };
}

beforeEach(() => {
  flow.fitView.mockClear();
  flow.zoomIn.mockClear();
  flow.zoomOut.mockClear();
});

describe('WorkflowCanvas', () => {
  it('hands ReactFlow the graph', () => {
    setup();

    const stage = screen.getByTestId('react-flow');
    expect(stage.getAttribute('data-nodes')).toBe('2');
    expect(stage.getAttribute('data-edges')).toBe('1');
  });

  it('reports a node, an edge and a pane click as the tab\u2019s selection', () => {
    const { onSelectionChange } = setup();

    fireEvent.click(screen.getByTestId('node-0'));
    expect(onSelectionChange).toHaveBeenLastCalledWith({ kind: 'node', id: 'n1' });

    fireEvent.click(screen.getByTestId('edge-0'));
    expect(onSelectionChange).toHaveBeenLastCalledWith({ kind: 'edge', id: 'e1' });

    fireEvent.click(screen.getByTestId('pane'));
    expect(onSelectionChange).toHaveBeenLastCalledWith(null);
  });

  it('reads the zoom from the viewport, rounded', () => {
    setup();

    expect(screen.getByTestId('zoom-readout').textContent).toBe('125%');
  });

  it('drives zoom and fit through the ReactFlow instance', () => {
    setup();

    fireEvent.click(screen.getByLabelText('Zoom in'));
    fireEvent.click(screen.getByLabelText('Zoom out'));
    fireEvent.click(screen.getByLabelText('Fit the graph in view'));

    expect(flow.zoomIn).toHaveBeenCalledWith({ duration: 150 });
    expect(flow.zoomOut).toHaveBeenCalledWith({ duration: 150 });
    expect(flow.fitView).toHaveBeenCalledWith({ padding: 0.2, duration: 200 });
  });

  it('opens the picker from the toolbar and adds the choice, unconnected', () => {
    const { api } = setup();

    expect(screen.queryByTestId('node-picker')).toBeNull();
    fireEvent.click(screen.getByText('Add node'));
    expect(screen.getByTestId('node-picker')).toBeTruthy();

    fireEvent.click(screen.getByText('pick generate'));

    expect(api.addNode).toHaveBeenCalledWith('image.generate', 'Generate image', {
      config: { model: 'flux' },
      connectFrom: null,
    });
    // The picker closes behind the choice.
    expect(screen.queryByTestId('node-picker')).toBeNull();
  });

  it('closes the picker on its own close button, and Escape', () => {
    setup();

    fireEvent.click(screen.getByText('Add node'));
    fireEvent.click(screen.getByText('close picker'));
    expect(screen.queryByTestId('node-picker')).toBeNull();

    fireEvent.click(screen.getByText('Add node'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('node-picker')).toBeNull();
  });

  it('opens the picker on Tab, which is the editor\u2019s add shortcut', () => {
    setup();

    fireEvent.keyDown(document, { key: 'Tab' });

    expect(screen.getByTestId('node-picker')).toBeTruthy();
  });

  it('offers delete only when something is selected, and deletes through the editor', () => {
    const idle = setup();
    expect((screen.getByLabelText('Delete selection') as HTMLButtonElement).disabled).toBe(true);
    idle.unmount();

    const { api } = setup({ selection: { kind: 'node', id: 'n1' } });
    const remove = screen.getByLabelText('Delete selection') as HTMLButtonElement;
    expect(remove.disabled).toBe(false);

    fireEvent.click(remove);
    expect(api.deleteSelection).toHaveBeenCalledTimes(1);
  });

  it('runs the workflow and shows that it is running', () => {
    const { api, unmount } = setup();

    fireEvent.click(screen.getByText('▶ Execute workflow'));
    expect(api.run).toHaveBeenCalledTimes(1);
    unmount();

    setup({ running: true });
    const running = screen.getByText('Running…') as HTMLButtonElement;
    expect(running.disabled).toBe(true);
  });

  it('toggles the log drawer', () => {
    const { onToggleLogs } = setup();

    const logs = screen.getByText('Logs');
    expect(logs.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(logs);

    expect(onToggleLogs).toHaveBeenCalledTimes(1);
  });
});
