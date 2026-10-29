import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Node } from '@xyflow/react';
import type { Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { axeViolations, describeViolations } from '@/test/axe';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { InspectorPanel } from './InspectorPanel';
import type { WorkflowEditorApi } from '../../hooks/useWorkflowEditor';

installMemoryStorage();

installMsw(
  http.get('/api/skills', () => apiOk([])),
  http.get('/api/workflows', () => apiOk([])),
);

const WORKFLOW: Workflow = {
  id: 'wf-1',
  name: 'Runtime Health Check',
  description: '',
  project: 'General',
  category: 'General',
  enabled: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  nodes: [],
  edges: [],
};

function node(id: string, nodeType: string, label: string, config: Record<string, unknown> = {}): Node {
  return { id, type: 'workflowNode', position: { x: 40, y: 150 }, data: { label, nodeType, config } };
}

function makeRun(overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: 'run-1',
    workflowId: 'wf-1',
    workflowName: 'Runtime Health Check',
    status: 'completed',
    trigger: 'manual',
    startedAt: '2026-01-05T10:00:00.000Z',
    completedAt: '2026-01-05T10:00:01.800Z',
    output: {},
    ...overrides,
  };
}

function makeEditor(
  selectedNode: Node | null,
  activeRun: WorkflowRun | null,
  extra: Partial<WorkflowEditorApi> = {},
): WorkflowEditorApi {
  return {
    nodes: selectedNode ? [selectedNode] : [],
    edges: [],
    onNodesChange: vi.fn(),
    onEdgesChange: vi.fn(),
    setNodes: vi.fn(),
    setEdges: vi.fn(),
    onConnect: vi.fn(),
    selection: selectedNode ? { kind: 'node', id: selectedNode.id } : null,
    selectedNode,
    selectedEdge: null,
    selectNode: vi.fn(),
    selectEdge: vi.fn(),
    clearSelection: vi.fn(),
    setEdgeLabel: vi.fn(),
    addNode: vi.fn(),
    deleteSelection: vi.fn(),
    renameNode: vi.fn(),
    updateNodeConfig: vi.fn(),
    removeNodeConfigKey: vi.fn(),
    dirty: false,
    saving: false,
    running: false,
    save: vi.fn(),
    run: vi.fn(),
    activeRun,
    nodeStatuses: new Map(),
    logLines: [],
    ...extra,
  };
}

function renderInspector(editor: WorkflowEditorApi) {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<InspectorPanel workflow={WORKFLOW} editor={editor} onClose={vi.fn()} />, { wrapper: Wrapper });
}

beforeEach(() => {
  localStorage.clear();
});

describe('InspectorPanel', () => {
  it('offers the arm control for an edge that leaves a branch', () => {
    // The label is what the runner routes on, so it has to be editable somewhere; the edge is the
    // thing that carries it, so the edge is what you select.
    const branch = {
      id: 'b1',
      type: 'workflowNode',
      position: { x: 0, y: 0 },
      data: { label: 'Choice', nodeType: 'logic.branch', config: {} },
    } as Node;
    const sink = {
      id: 'n2',
      type: 'workflowNode',
      position: { x: 1, y: 1 },
      data: { label: 'Then', nodeType: 'output.note', config: {} },
    } as Node;
    const editor = makeEditor(null, null, {
      nodes: [branch, sink],
      selection: { kind: 'edge', id: 'e1' },
      selectedEdge: { id: 'e1', source: 'b1', target: 'n2' } as never,
    });
    renderInspector(editor);

    expect(screen.getByText('Choice → Then')).toBeTruthy();
    fireEvent.click(screen.getByText('if false'));

    expect(editor.setEdgeLabel).toHaveBeenCalledWith('e1', 'false');
  });

  it('says an ordinary edge always carries', () => {
    const note = {
      id: 'n1',
      type: 'workflowNode',
      position: { x: 0, y: 0 },
      data: { label: 'Note', nodeType: 'output.note', config: {} },
    } as Node;
    const editor = makeEditor(null, null, {
      nodes: [note],
      selection: { kind: 'edge', id: 'e9' },
      selectedEdge: { id: 'e9', source: 'n1', target: 'gone' } as never,
    });
    renderInspector(editor);

    expect(screen.getByText(/Labels only route a/)).toBeTruthy();
    expect(screen.queryByText('if true')).toBeNull();
  });

  it('asks for a selection and names the open workflow when there is none', () => {
    renderInspector(makeEditor(null, null));

    expect(screen.getByText('Select a node to inspect its properties.')).toBeTruthy();
    expect(screen.getByText('Runtime Health Check')).toBeTruthy();
  });

  it('shows the node label and the typed fields for its type', () => {
    renderInspector(makeEditor(node('n1', 'model.text', 'Summarise', { modelId: 'llama3.2' }), null));

    expect((screen.getByLabelText('Node label') as HTMLInputElement).value).toBe('Summarise');
    expect((screen.getByLabelText('Model ID') as HTMLInputElement).value).toBe('llama3.2');
  });

  it('renames the node as it is typed', () => {
    const editor = makeEditor(node('n1', 'skill', 'Check Ollama health'), null);
    renderInspector(editor);

    fireEvent.change(screen.getByLabelText('Node label'), { target: { value: 'Health probe' } });

    expect(editor.renameNode).toHaveBeenCalledWith('n1', 'Health probe');
  });

  it('keeps the raw config editable and rejects invalid JSON', () => {
    const editor = makeEditor(node('n1', 'skill', 'Check', { skillId: 's1' }), null);
    renderInspector(editor);

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const json = screen.getByLabelText('Configuration (JSON)');

    fireEvent.change(json, { target: { value: '{"skillId":"s2"}' } });
    expect(editor.setNodes).toHaveBeenCalledTimes(1);

    fireEvent.change(json, { target: { value: '{ not json' } });
    expect(editor.setNodes).toHaveBeenCalledTimes(1);
    expect((json as HTMLTextAreaElement).value).toBe('{ not json');
  });

  it('warns that agent nodes are not executed yet', () => {
    renderInspector(makeEditor(node('n1', 'agent.ref', 'JAYNE', { agentId: 'a1' }), null));

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    expect(screen.getByText(/runner does not execute them yet/)).toBeTruthy();
  });

  it('tells the truth about a node with no recorded output', () => {
    renderInspector(makeEditor(node('n1', 'trigger.manual', 'Manual trigger'), makeRun()));

    fireEvent.click(screen.getByRole('button', { name: 'Output' }));

    expect(screen.getByText(/recorded no output for this node/)).toBeTruthy();
    expect(screen.getByText(/the runner emits none for trigger nodes/)).toBeTruthy();
  });

  it('shows the output the last run recorded', () => {
    const run = makeRun({ output: { n1: { ok: true, models: 12 } } });
    renderInspector(makeEditor(node('n1', 'skill', 'Check Ollama health'), run));

    fireEvent.click(screen.getByRole('button', { name: 'Output' }));

    expect(screen.getByText(/"models": 12/)).toBeTruthy();
  });

  it('says to run the workflow when nothing has run yet', () => {
    renderInspector(makeEditor(node('n1', 'skill', 'Check'), null));

    fireEvent.click(screen.getByRole('button', { name: 'Output' }));

    expect(screen.getByText(/Execute the workflow to see what this node produces/)).toBeTruthy();
  });

  it('executes the workflow from the footer, because a single node cannot be run', async () => {
    const editor = makeEditor(node('n1', 'skill', 'Check'), null);
    renderInspector(editor);

    const button = screen.getByRole('button', { name: /Execute workflow/ });
    expect(button.getAttribute('title')).toMatch(/no single-node endpoint/);

    fireEvent.click(button);
    await waitFor(() => expect(editor.run).toHaveBeenCalledTimes(1));
  });

  it('has no accessibility violations', async () => {
    renderInspector(makeEditor(node('n1', 'model.text', 'Summarise'), makeRun()));

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
