import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Workflow } from '@lofiaistudio/shared';
import type { WorkflowEditorApi } from '../../hooks/useWorkflowEditor';
import { WorkflowEditorTab } from './WorkflowEditorTab';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The Editor tab.
 *
 * It owns only what the canvas and the inspector must agree on — is the inspector open, is the log
 * drawer open — and it writes rename / Active straight through `updateEntity` rather than
 * prop-drilling them from the panel root. Both of those writes report a failure instead of going quiet.
 */
const updateEntity = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/lib/queries/collections', () => ({ updateEntity, useCollection: () => ({ data: [] }) }));
vi.mock('@xyflow/react', () => ({
  ReactFlow: () => null,
  Background: () => null,
  BackgroundVariant: { Dots: 'dots' },
  useReactFlow: () => ({ fitView: vi.fn(), zoomIn: vi.fn(), zoomOut: vi.fn(), flowToScreenPosition: vi.fn() }),
  useViewport: () => ({ zoom: 1 }),
}));
vi.mock('../../nodeCard', () => ({ nodeTypes: {}, nodeIcon: () => null }));

// The canvas is covered by its own suite; here it only has to report selections and render the overlay.
vi.mock('./WorkflowCanvas', () => ({
  WorkflowCanvas: ({
    onSelectionChange,
    children,
  }: {
    onSelectionChange: (s: unknown) => void;
    children?: React.ReactNode;
  }) => (
    <div data-testid="canvas">
      <button type="button" onClick={() => onSelectionChange({ kind: 'node', id: 'n1' })}>
        select node
      </button>
      <button type="button" onClick={() => onSelectionChange({ kind: 'edge', id: 'e1' })}>
        select edge
      </button>
      <button type="button" onClick={() => onSelectionChange(null)}>
        clear
      </button>
      {children}
    </div>
  ),
}));

// The hook's state has to be real, because the tab's inspector visibility is derived from it: a
// static stub would never open the panel and the suite would be asserting a constant.
const editorApi = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }));
const spies = vi.hoisted(() => ({ selectNode: vi.fn(), selectEdge: vi.fn(), clearSelection: vi.fn() }));
vi.mock('../../hooks/useWorkflowEditor', async () => {
  const { useState } = await import('react');
  type Selection = { kind: 'node' | 'edge'; id: string } | null;
  return {
    useWorkflowEditor: () => {
      const [selection, setSelection] = useState<Selection>(null);
      return {
        ...editorApi.current,
        selection,
        selectNode: (id: string | null) => {
          spies.selectNode(id);
          setSelection(id ? { kind: 'node', id } : null);
        },
        selectEdge: (id: string | null) => {
          spies.selectEdge(id);
          setSelection(id ? { kind: 'edge', id } : null);
        },
        clearSelection: () => {
          spies.clearSelection();
          setSelection(null);
        },
      };
    },
  };
});
vi.mock('./InspectorPanel', () => ({
  InspectorPanel: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="inspector">
      <button type="button" onClick={onClose}>
        close inspector
      </button>
    </div>
  ),
}));

function workflow(overrides: Partial<Workflow> = {}): Workflow {
  return {
    id: 'wf-1',
    name: 'Nightly export',
    description: '',
    project: 'default',
    category: 'media',
    enabled: true,
    nodes: [],
    edges: [],
    createdAt: '',
    updatedAt: '',
    ...overrides,
  } as Workflow;
}

function setup(overrides: Record<string, unknown> = {}) {
  editorApi.current = {
    nodes: [],
    edges: [],
    selection: null,
    selectedNode: null,
    selectNode: vi.fn(),
    selectEdge: vi.fn(),
    clearSelection: vi.fn(),
    addNode: vi.fn(),
    deleteSelection: vi.fn(),
    dirty: false,
    saving: false,
    running: false,
    save: vi.fn(async () => {}),
    run: vi.fn(async () => {}),
    activeRun: null,
    nodeStatuses: new Map(),
    logLines: [],
    ...overrides,
  };
  const onSave = vi.fn(async () => {});
  const pushToast = vi.fn();
  useOrchestrationStore.setState({ pushToast });
  render(<WorkflowEditorTab workflow={workflow()} latestRun={null} onSave={onSave} />);
  return {
    onSave,
    pushToast,
    editor: editorApi.current as unknown as WorkflowEditorApi & Record<string, ReturnType<typeof vi.fn>>,
  };
}

beforeEach(() => {
  updateEntity.mockReset().mockResolvedValue(undefined);
});

describe('WorkflowEditorTab', () => {
  it('shows the toolbar, the canvas, and no inspector until something is selected', () => {
    setup();

    expect(screen.getByDisplayValue('Nightly export')).toBeTruthy();
    expect(screen.getByTestId('canvas')).toBeTruthy();
    expect(screen.queryByTestId('inspector')).toBeNull();
  });

  it('selects a node and opens the inspector with it', () => {
    setup();

    fireEvent.click(screen.getByText('select node'));

    expect(spies.selectNode).toHaveBeenCalledWith('n1');
    expect(screen.getByTestId('inspector')).toBeTruthy();
  });

  it('selects an edge without opening the inspector, which only describes nodes', () => {
    setup();

    fireEvent.click(screen.getByText('select edge'));

    expect(spies.selectEdge).toHaveBeenCalledWith('e1');
    expect(screen.queryByTestId('inspector')).toBeNull();
  });

  it('closes the inspector when the selection clears, and when it is dismissed', () => {
    setup();

    fireEvent.click(screen.getByText('select node'));
    fireEvent.click(screen.getByText('close inspector'));

    expect(spies.clearSelection).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('inspector')).toBeNull();

    fireEvent.click(screen.getByText('select node'));
    fireEvent.click(screen.getByText('clear'));
    expect(spies.clearSelection).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('inspector')).toBeNull();
  });

  it('renames through the entity write, not through the panel', async () => {
    setup();

    const input = screen.getByDisplayValue('Nightly export');
    fireEvent.change(input, { target: { value: 'Nightly export (v2)' } });
    fireEvent.blur(input);

    await waitFor(() =>
      expect(updateEntity).toHaveBeenCalledWith('workflows', 'wf-1', { name: 'Nightly export (v2)' }),
    );
  });

  it('reports a failed rename instead of pretending it saved', async () => {
    const { pushToast } = setup();
    updateEntity.mockRejectedValueOnce(new Error('nope'));

    const input = screen.getByDisplayValue('Nightly export');
    fireEvent.change(input, { target: { value: 'Renamed' } });
    fireEvent.blur(input);

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Failed to rename workflow'));
  });

  it('activates and deactivates, saying which way it went', async () => {
    const { pushToast } = setup();

    fireEvent.click(screen.getByRole('switch'));

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Workflow deactivated'));
    expect(updateEntity).toHaveBeenCalledWith('workflows', 'wf-1', { enabled: false });
  });

  it('reports a failed Active toggle', async () => {
    const { pushToast } = setup();
    updateEntity.mockRejectedValueOnce(new Error('nope'));

    fireEvent.click(screen.getByRole('switch'));

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Failed to update workflow'));
  });

  it('saves through the editor hook, which is where the graph lives', () => {
    const { editor } = setup();

    fireEvent.click(screen.getByText('Save'));

    expect(editor.save).toHaveBeenCalledTimes(1);
  });
});
