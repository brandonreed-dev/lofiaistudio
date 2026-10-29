import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkflowCard } from './WorkflowCard';
import { useImageStore } from '@/stores/imageStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The ComfyUI workflow selector.
 *
 * Three decisions here are worth pinning: only a Studio-managed graph may be deleted from inside the
 * panel (a scanned ComfyUI file belongs to ComfyUI), an import selects what it just imported instead
 * of leaving the dropdown where it was, and a bad file is reported in the words that tell a person
 * what to do about it ("Export (API)"), not a bare JSON parse error.
 */
const remove = vi.hoisted(() => vi.fn());
const importWorkflow = vi.hoisted(() => vi.fn());
vi.mock('@/lib/services/comfyWorkflowService', () => ({
  comfyWorkflowService: () => ({ remove, importWorkflow }),
}));

function graph(overrides: Record<string, unknown> = {}) {
  return {
    id: 'w1',
    name: 'Studio graph',
    nodeCount: 6,
    format: 'api' as const,
    source: 'studio' as const,
    ...overrides,
  };
}

/** The picker's hidden file input — there is exactly one on the card. */
function fileInput(): HTMLInputElement {
  const input = document.querySelector('input[type="file"]');
  if (!input) throw new Error('no file input rendered');
  return input as HTMLInputElement;
}

function setup(state: Record<string, unknown> = {}) {
  useImageStore.setState({
    workflows: [graph(), graph({ id: 'w2', name: 'Comfy graph', source: 'comfyui', format: 'ui' })],
    workflowsLoading: false,
    workflowsError: null,
    selectedWorkflowId: '',
    setSelectedWorkflowId: vi.fn(),
    fetchWorkflows: vi.fn(async () => {}),
    ...state,
  });
  return render(<WorkflowCard />);
}

beforeEach(() => {
  remove.mockReset();
  importWorkflow.mockReset();
  useOrchestrationStore.setState({ pushToast: vi.fn() });
});

describe('WorkflowCard', () => {
  it('offers Auto plus every saved workflow, badged by where it came from', () => {
    setup();

    expect(screen.getByText('Auto (built-in template)')).toBeTruthy();
    expect(screen.getByText('Studio graph · 6 nodes')).toBeTruthy();
    expect(screen.getByText('Comfy graph · 6 nodes (ComfyUI)')).toBeTruthy();
  });

  it('reports the selection back to the store', () => {
    const setSelectedWorkflowId = vi.fn();
    setup({ setSelectedWorkflowId });

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'w2' } });

    expect(setSelectedWorkflowId).toHaveBeenCalledWith('w2');
  });

  it('describes the selected workflow, naming the format a person would see in ComfyUI', () => {
    const ui = setup({ selectedWorkflowId: 'w2' });
    expect(screen.getByText('UI format (converted on load) · 6 nodes')).toBeTruthy();
    ui.unmount();

    setup({ selectedWorkflowId: 'w1' });
    expect(screen.getByText('API format · 6 nodes')).toBeTruthy();
  });

  it('only offers deletion for a Studio-managed workflow', () => {
    const { unmount } = setup({ selectedWorkflowId: 'w2' });
    expect(screen.queryByTitle('Delete this Studio-managed workflow')).toBeNull();
    unmount();

    setup({ selectedWorkflowId: 'w1' });
    expect(screen.getByTitle('Delete this Studio-managed workflow')).toBeTruthy();
  });

  it('deletes, clears the selection, re-syncs the list and says so', async () => {
    remove.mockResolvedValue(undefined);
    const setSelectedWorkflowId = vi.fn();
    const fetchWorkflows = vi.fn(async () => {});
    const pushToast = vi.fn();
    useOrchestrationStore.setState({ pushToast });
    setup({ selectedWorkflowId: 'w1', setSelectedWorkflowId, fetchWorkflows });

    fireEvent.click(screen.getByTitle('Delete this Studio-managed workflow'));

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Deleted workflow "Studio graph"'));
    expect(remove).toHaveBeenCalledWith('w1');
    expect(setSelectedWorkflowId).toHaveBeenCalledWith('');
    expect(fetchWorkflows).toHaveBeenCalled();
  });

  it('reports a failed delete in the server’s own words', async () => {
    remove.mockRejectedValue(new Error('workflow is in use'));
    const pushToast = vi.fn();
    useOrchestrationStore.setState({ pushToast });
    setup({ selectedWorkflowId: 'w1' });

    fireEvent.click(screen.getByTitle('Delete this Studio-managed workflow'));

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('workflow is in use'));
  });

  it('imports a JSON file, names it after the file, and selects what it imported', async () => {
    importWorkflow.mockResolvedValue({ id: 'new-1', name: 'my graph', nodeCount: 9 });
    const setSelectedWorkflowId = vi.fn();
    const fetchWorkflows = vi.fn(async () => {});
    const pushToast = vi.fn();
    useOrchestrationStore.setState({ pushToast });
    setup({ setSelectedWorkflowId, fetchWorkflows });

    const file = new File([JSON.stringify({ '1': { class_type: 'KSampler' } })], 'my graph.json', {
      type: 'application/json',
    });
    fireEvent.change(fileInput(), { target: { files: [file] } });

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Imported workflow "my graph" (9 nodes)'));
    expect(importWorkflow).toHaveBeenCalledWith('my graph', { '1': { class_type: 'KSampler' } });
    expect(setSelectedWorkflowId).toHaveBeenCalledWith('new-1');
    expect(fetchWorkflows).toHaveBeenCalled();
  });

  it('tells a person what to export when the file is not a workflow', async () => {
    const pushToast = vi.fn();
    useOrchestrationStore.setState({ pushToast });
    setup();

    const file = new File(['not json'], 'bad.json', { type: 'application/json' });
    fireEvent.change(fileInput(), { target: { files: [file] } });

    await waitFor(() => expect(pushToast).toHaveBeenCalled());
    // The instruction, not V8's "Unexpected token 'o'" — a parse failure is the common case here.
    expect(pushToast.mock.calls[0][0]).toBe('Workflow import failed — use ComfyUI "Export (API)" or "Save" JSON.');
    expect(importWorkflow).not.toHaveBeenCalled();
  });

  it('keeps the server’s own words when the import itself is refused', async () => {
    importWorkflow.mockRejectedValue(new Error('graph has no sampler'));
    const pushToast = vi.fn();
    useOrchestrationStore.setState({ pushToast });
    setup();

    fireEvent.change(fileInput(), {
      target: { files: [new File(['{}'], 'graph.json', { type: 'application/json' })] },
    });

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('graph has no sampler'));
  });

  it('shows the scan error, and the empty hint only when there is no error', () => {
    const { unmount } = setup({ workflows: [], workflowsError: 'ComfyUI directory missing' });
    expect(screen.getByText('ComfyUI directory missing')).toBeTruthy();
    expect(screen.queryByText(/No saved workflows found/)).toBeNull();
    unmount();

    setup({ workflows: [] });
    expect(screen.getByText(/No saved workflows found/)).toBeTruthy();
  });

  it('re-scans the workflow directories on demand', () => {
    const fetchWorkflows = vi.fn(async () => {});
    setup({ fetchWorkflows });

    fireEvent.click(screen.getByTitle('Rescan workflow directories'));

    expect(fetchWorkflows).toHaveBeenCalledTimes(1);
  });
});
