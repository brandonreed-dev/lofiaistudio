import { beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { createComfyWorkflowSlice, type ComfyWorkflowSlice } from './index';
import { installMemoryStorage } from './testStorage';
import { api } from '@/lib/api';
import type { ComfyWorkflowInfo } from '@/lib/services/comfyWorkflowService';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

installMemoryStorage();

type TestStore = ComfyWorkflowSlice;

const useTestStore = create<TestStore>()((...a) => ({
  ...createComfyWorkflowSlice<TestStore>('image')(...a),
}));

const workflow: ComfyWorkflowInfo = {
  id: 'w1',
  name: 'Flux basic',
  source: 'studio',
  format: 'api',
  nodeCount: 3,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('createComfyWorkflowSlice', () => {
  beforeEach(() => {
    localStorage.clear();
    mockApi.mockReset();
    useTestStore.setState({
      workflows: [],
      workflowsLoading: false,
      workflowsError: null,
      selectedWorkflowId: '',
    });
  });

  it('loads the library through the modality endpoint', async () => {
    mockApi.mockResolvedValue([workflow]);

    await useTestStore.getState().fetchWorkflows();

    expect(mockApi.mock.calls[0][0]).toBe('/api/image/workflows');
    expect(useTestStore.getState().workflows).toEqual([workflow]);
    expect(useTestStore.getState().workflowsLoading).toBe(false);
    expect(useTestStore.getState().workflowsError).toBeNull();
  });

  it('records the failure and clears loading', async () => {
    mockApi.mockRejectedValue(new Error('boom'));

    await useTestStore.getState().fetchWorkflows();

    expect(useTestStore.getState().workflowsError).toBe('boom');
    expect(useTestStore.getState().workflowsLoading).toBe(false);
  });

  it('falls back to a generic message for a non-Error rejection', async () => {
    mockApi.mockRejectedValue('nope');

    await useTestStore.getState().fetchWorkflows();

    expect(useTestStore.getState().workflowsError).toBe('Failed to load workflows');
  });

  it('persists the selection under the key the app already uses', () => {
    useTestStore.getState().setSelectedWorkflowId('w9');

    expect(useTestStore.getState().selectedWorkflowId).toBe('w9');
    expect(localStorage.getItem('lofiaistudio.image.workflowId')).toBe('w9');
  });

  it('reads the persisted selection back when a store is created', () => {
    // A reload has to come back to the same workflow the user picked.
    localStorage.setItem('lofiaistudio.video.workflowId', 'w7');

    const useVideoStore = create<TestStore>()((...a) => ({
      ...createComfyWorkflowSlice<TestStore>('video')(...a),
    }));

    expect(useVideoStore.getState().selectedWorkflowId).toBe('w7');
  });

  it('keeps a separate storage key per modality', () => {
    // These strings are load-bearing for existing users, so they are asserted verbatim.
    const keys: Record<string, string> = {
      image: 'lofiaistudio.image.workflowId',
      video: 'lofiaistudio.video.workflowId',
      '3d': 'lofiaistudio.model3d.workflowId',
    };

    for (const [modality, key] of Object.entries(keys)) {
      const store = create<TestStore>()((...a) => ({
        ...createComfyWorkflowSlice<TestStore>(modality as 'image' | 'video' | '3d')(...a),
      }));
      store.getState().setSelectedWorkflowId(`chosen-${modality}`);
      expect(localStorage.getItem(key)).toBe(`chosen-${modality}`);
    }
  });
});
