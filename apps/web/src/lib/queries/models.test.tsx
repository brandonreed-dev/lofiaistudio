import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Model, ModelStatusServerEvent } from '@lofiaistudio/shared';
import { applyModelStatusEvent, modelKeys, useLoadModel, useModels, useUnloadModel } from './models';
import { queryClient, queryDefaults } from '@/lib/queryClient';
import { useModelStore } from '@/stores/modelStore';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

beforeEach(() => {
  mockApi.mockReset();
  queryClient.clear();
  useModelStore.setState({
    selectedModel: { text: null, image: null, audio: null, video: null, '3d': null },
    selectedProvider: { text: null, image: null, audio: null, video: null, '3d': null },
  });
});

function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  return {
    Wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  };
}

function model(id: string, status: Model['status'] = 'available', runtime = 'llama-cpp'): Model {
  return { id, name: id, runtime, status, modality: 'text' } as Model;
}

describe('useModels — the auto-select that five panels relied on', () => {
  it('selects the first model when nothing is selected', async () => {
    mockApi.mockResolvedValue([model('a.gguf'), model('b.gguf')]);
    const { Wrapper } = makeWrapper();

    renderHook(() => useModels('text'), { wrapper: Wrapper });

    await waitFor(() => expect(useModelStore.getState().selectedModel.text).toBe('a.gguf'));
    // Adopts the runtime as the provider when none was chosen.
    expect(useModelStore.getState().selectedProvider.text).toBe('llama-cpp');
  });

  it('prefers an already-loaded model', async () => {
    mockApi.mockResolvedValue([model('tiny.gguf'), model('big.gguf', 'loaded')]);
    const { Wrapper } = makeWrapper();

    renderHook(() => useModels('text'), { wrapper: Wrapper });

    await waitFor(() => expect(useModelStore.getState().selectedModel.text).toBe('big.gguf'));
  });

  it('moves to a runtime that still has models when the selected one offers none', async () => {
    // The reported failure: `openai-compatible` was chosen while its server was up, the server went away,
    // and every picker scoped to a provider with no models — the app looked like it had lost them.
    mockApi.mockResolvedValue([model('a.gguf', 'available', 'llama-cpp'), model('b.gguf', 'available', 'ollama')]);
    useModelStore.setState({
      selectedModel: { text: 'was-on-the-offline-server', image: null, audio: null, video: null, '3d': null },
      selectedProvider: { text: 'openai-compatible', image: null, audio: null, video: null, '3d': null },
    });
    const { Wrapper } = makeWrapper();

    renderHook(() => useModels('text'), { wrapper: Wrapper });

    await waitFor(() => expect(useModelStore.getState().selectedProvider.text).toBe('llama-cpp'));
    // The stale id is replaced: it belonged to the runtime that no longer offers models.
    expect(useModelStore.getState().selectedModel.text).toBe('a.gguf');
  });

  it('never repairs a cloud provider out of the selection', async () => {
    // Cloud models arrive from `/api/models/cloud`, not from this list, so their absence here is expected.
    mockApi.mockResolvedValue([model('a.gguf', 'available', 'llama-cpp')]);
    useModelStore.setState({
      selectedModel: { text: 'gpt-4o-mini', image: null, audio: null, video: null, '3d': null },
      selectedProvider: { text: 'openai', image: null, audio: null, video: null, '3d': null },
    });
    const { Wrapper } = makeWrapper();

    renderHook(() => useModels('text'), { wrapper: Wrapper });

    await waitFor(() => expect(mockApi).toHaveBeenCalled());
    expect(useModelStore.getState().selectedProvider.text).toBe('openai');
    expect(useModelStore.getState().selectedModel.text).toBe('gpt-4o-mini');
  });

  it('leaves a healthy selection exactly where it is', async () => {
    // Absent means "nothing to select"; present means the provider is answering.
    mockApi.mockResolvedValue([model('a.gguf', 'available', 'llama-cpp')]);
    useModelStore.setState({
      selectedModel: { text: 'a.gguf', image: null, audio: null, video: null, '3d': null },
      selectedProvider: { text: 'llama-cpp', image: null, audio: null, video: null, '3d': null },
    });
    const { Wrapper } = makeWrapper();

    renderHook(() => useModels('text'), { wrapper: Wrapper });

    await waitFor(() => expect(useModelStore.getState().selectedModel.text).toBe('a.gguf'));
    expect(useModelStore.getState().selectedProvider.text).toBe('llama-cpp');
  });

  it('prefers a model from the selected provider', async () => {
    mockApi.mockResolvedValue([model('a.gguf'), model('b.gguf', 'available', 'ollama')]);
    useModelStore.setState({ selectedProvider: { text: 'ollama', image: null, audio: null, video: null, '3d': null } });
    const { Wrapper } = makeWrapper();

    renderHook(() => useModels('text'), { wrapper: Wrapper });

    await waitFor(() => expect(useModelStore.getState().selectedModel.text).toBe('b.gguf'));
  });

  it('keeps an existing selection', async () => {
    mockApi.mockResolvedValue([model('a.gguf'), model('b.gguf')]);
    useModelStore.setState({ selectedModel: { text: 'b.gguf', image: null, audio: null, video: null, '3d': null } });
    const { Wrapper } = makeWrapper();

    renderHook(() => useModels('text'), { wrapper: Wrapper });

    await waitFor(() => expect(mockApi).toHaveBeenCalled());
    expect(useModelStore.getState().selectedModel.text).toBe('b.gguf');
  });
});

describe('useUnloadModel / useLoadModel', () => {
  it('posts to the unload endpoint', async () => {
    mockApi.mockResolvedValue(undefined);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useUnloadModel(), { wrapper: Wrapper });
    result.current.mutate(model('Qwen2.5-0.5B-Instruct-Q4_K_M.gguf'));

    await waitFor(() => expect(mockApi).toHaveBeenCalled());
    expect(mockApi.mock.calls[0]).toEqual([
      '/api/models/llama-cpp/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf/unload',
      { method: 'POST' },
    ]);
  });

  it('posts to the load endpoint', async () => {
    mockApi.mockResolvedValue(undefined);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useLoadModel(), { wrapper: Wrapper });
    result.current.mutate(model('m.gguf'));

    await waitFor(() => expect(mockApi).toHaveBeenCalled());
    expect(mockApi.mock.calls[0][0]).toBe('/api/models/llama-cpp/m.gguf/load');
  });
});

describe('applyModelStatusEvent', () => {
  it('patches the matching model in place and leaves others alone', () => {
    queryClient.setQueryData(modelKeys.forModality('text'), [model('a'), model('b')]);
    queryClient.setQueryData(modelKeys.forModality('audio'), [model('x', 'available', 'transformers')]);

    applyModelStatusEvent({ runtime: 'llama-cpp', modelId: 'b', state: 'loaded' } as ModelStatusServerEvent['payload']);

    const text = queryClient.getQueryData<Model[]>(modelKeys.forModality('text')) ?? [];
    expect(text[0].status).toBe('available');
    expect(text[1].status).toBe('loaded');
  });
});
