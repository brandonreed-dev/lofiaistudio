import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkflowCard } from './WorkflowCard';
import { useModel3DStore } from '@/stores/model3dStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The 3D panel's ComfyUI workflow selector — the same component as Image's and Video's, with its own
 * store and its own `3d` workflow scope. Pinned separately so the three cannot drift: the Image card
 * carries the full matrix, and these two prove the copies still import, delete and fail the same way.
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
  useModel3DStore.setState({
    workflows: [{ id: 'm1', name: 'Hunyuan graph', nodeCount: 5, format: 'ui', source: 'comfyui' }],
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

describe('WorkflowCard (3D)', () => {
  it('lists 3D workflows and marks a ComfyUI-sourced graph', () => {
    setup();

    expect(screen.getByText('Hunyuan graph · 5 nodes (ComfyUI)')).toBeTruthy();
  });

  it('imports into the 3d workflow set and selects the result', async () => {
    importWorkflow.mockResolvedValue({ id: 'm2', name: 'hunyuan', nodeCount: 7 });
    const setSelectedWorkflowId = vi.fn();
    const pushToast = vi.fn();
    useOrchestrationStore.setState({ pushToast });
    setup({ setSelectedWorkflowId });

    fireEvent.change(fileInput(), {
      target: { files: [new File(['{}'], 'hunyuan.json', { type: 'application/json' })] },
    });

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Imported workflow "hunyuan" (7 nodes)'));
    expect(scope).toHaveBeenCalledWith('3d');
    expect(importWorkflow).toHaveBeenCalledWith('hunyuan', {});
    expect(setSelectedWorkflowId).toHaveBeenCalledWith('m2');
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
  });

  it('offers no delete for a ComfyUI-owned graph', () => {
    setup({ selectedWorkflowId: 'm1' });

    expect(screen.queryByTitle('Delete this Studio-managed workflow')).toBeNull();
  });
});
