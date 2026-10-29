import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkflowCard } from './WorkflowCard';
import { useVideoStore } from '@/stores/videoStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The video panel's ComfyUI workflow selector.
 *
 * The Image card carries the full matrix for this component; what is pinned here is that the video
 * copy behaves the same — it asks for the `video` workflow set, imports through that scope, and
 * reports a bad file with the instruction rather than V8's parse message.
 */
const remove = vi.hoisted(() => vi.fn());
const importWorkflow = vi.hoisted(() => vi.fn());
const scope = vi.hoisted(() => vi.fn(() => ({ remove, importWorkflow })));
vi.mock('@/lib/services/comfyWorkflowService', () => ({ comfyWorkflowService: scope }));

function fileInput(): HTMLInputElement {
  const input = document.querySelector('input[type="file"]');
  if (!input) throw new Error('no file input rendered');
  return input as HTMLInputElement;
}

function setup(state: Record<string, unknown> = {}) {
  useVideoStore.setState({
    workflows: [{ id: 'v1', name: 'Wan graph', nodeCount: 4, format: 'api', source: 'studio' }],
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
  scope.mockClear();
  useOrchestrationStore.setState({ pushToast: vi.fn() });
});

describe('WorkflowCard (video)', () => {
  it('lists video workflows and selects one through the video store', () => {
    const setSelectedWorkflowId = vi.fn();
    setup({ setSelectedWorkflowId });

    expect(screen.getByText('Wan graph · 4 nodes')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'v1' } });

    expect(setSelectedWorkflowId).toHaveBeenCalledWith('v1');
  });

  it('imports into the video workflow set', async () => {
    importWorkflow.mockResolvedValue({ id: 'v2', name: 'mine', nodeCount: 3 });
    const setSelectedWorkflowId = vi.fn();
    useOrchestrationStore.setState({ pushToast: vi.fn() });
    setup({ setSelectedWorkflowId });

    fireEvent.change(fileInput(), {
      target: { files: [new File(['{}'], 'mine.json', { type: 'application/json' })] },
    });

    await waitFor(() => expect(importWorkflow).toHaveBeenCalledWith('mine', {}));
    expect(scope).toHaveBeenCalledWith('video');
    expect(setSelectedWorkflowId).toHaveBeenCalledWith('v2');
  });

  it('names the fix when the file is not a workflow', async () => {
    const pushToast = vi.fn();
    useOrchestrationStore.setState({ pushToast });
    setup();

    fireEvent.change(fileInput(), {
      target: { files: [new File(['nope'], 'nope.json', { type: 'application/json' })] },
    });

    await waitFor(() => expect(pushToast).toHaveBeenCalled());
    expect(pushToast.mock.calls[0][0]).toContain('Export (API)');
    expect(importWorkflow).not.toHaveBeenCalled();
  });

  it('deletes a Studio-managed workflow through the video scope', async () => {
    remove.mockResolvedValue(undefined);
    const setSelectedWorkflowId = vi.fn();
    const pushToast = vi.fn();
    useOrchestrationStore.setState({ pushToast });
    setup({ selectedWorkflowId: 'v1', setSelectedWorkflowId });

    fireEvent.click(screen.getByTitle('Delete this Studio-managed workflow'));

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Deleted workflow "Wan graph"'));
    expect(remove).toHaveBeenCalledWith('v1');
    expect(setSelectedWorkflowId).toHaveBeenCalledWith('');
  });
});
