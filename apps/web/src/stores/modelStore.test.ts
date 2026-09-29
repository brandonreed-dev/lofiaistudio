import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useModelStore } from './modelStore';
import { api } from '@/lib/api';
import type { Model } from '@lofiaistudio/shared';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
vi.mock('@/lib/services/downloadEvents', () => ({ initDownloadEvents: vi.fn() }));

const mockApi = vi.mocked(api, true);

function textModel(overrides: Partial<Model> = {}): Model {
  return {
    id: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
    name: 'Qwen2.5-0.5B-Instruct-Q4_K_M',
    modality: 'text',
    status: 'unloaded',
    runtime: 'llama-cpp',
    supportsStreaming: true,
    source: 'huggingface',
    ...overrides,
  };
}

describe('modelStore (models used by chat and other panels)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useModelStore.setState({
      models: { text: [], image: [], audio: [], video: [], '3d': [] },
      selectedModel: { text: null, image: null, audio: null, video: null, '3d': null },
      selectedProvider: { text: null, image: null, audio: null, video: null, '3d': null },
      providers: [],
      providersLoading: false,
      cloudModels: {},
      cloudModelsDegraded: {},
      cloudModelsLoading: null,
      isLoading: false,
      repoFiles: {},
      repoFilesLoading: null,
    });
  });

  it('fetchModels lists models and auto-selects the first when nothing is selected', async () => {
    mockApi.mockResolvedValue([textModel({ id: 'a.gguf' }), textModel({ id: 'b.gguf' })]);

    await useModelStore.getState().fetchModels('text');

    expect(mockApi).toHaveBeenCalledWith('/api/models/text');
    expect(useModelStore.getState().models.text).toHaveLength(2);
    // Chat reads selectedModel.text — it must point at a real model id.
    expect(useModelStore.getState().selectedModel.text).toBe('a.gguf');
  });

  it('fetchModels prefers an already-loaded model when auto-selecting', async () => {
    mockApi.mockResolvedValue([
      textModel({ id: 'tiny.gguf' }),
      textModel({ id: 'big.gguf', status: 'loaded' }),
    ]);

    await useModelStore.getState().fetchModels('text');

    expect(useModelStore.getState().selectedModel.text).toBe('big.gguf');
  });

  it('fetchModels keeps an existing selection', async () => {
    useModelStore.setState({ selectedModel: { text: 'keep.gguf', image: null, audio: null, video: null, '3d': null } });
    mockApi.mockResolvedValue([textModel({ id: 'other.gguf' })]);

    await useModelStore.getState().fetchModels('text');

    expect(useModelStore.getState().selectedModel.text).toBe('keep.gguf');
  });

  it('setSelectedModel updates the app-wide (chat) text model selection', () => {
    useModelStore.getState().setSelectedModel('text', 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf');
    expect(useModelStore.getState().selectedModel.text).toBe('Qwen2.5-0.5B-Instruct-Q4_K_M.gguf');
  });

  it('loadModel posts to the runtime load endpoint and refetches the list', async () => {
    const model = textModel({ id: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf' });
    const loadedModel = { ...model, status: 'loaded' as const };
    mockApi
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce([loadedModel]);

    await useModelStore.getState().loadModel(model);

    expect(mockApi).toHaveBeenNthCalledWith(
      1,
      '/api/models/llama-cpp/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf/load',
      { method: 'POST' }
    );
    expect(mockApi).toHaveBeenNthCalledWith(2, '/api/models/text');
  });

  it('unloadModel posts to the unload endpoint and refetches the list', async () => {
    mockApi
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce([textModel()]);

    await useModelStore.getState().unloadModel(textModel());

    expect(mockApi).toHaveBeenNthCalledWith(
      1,
      '/api/models/llama-cpp/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf/unload',
      { method: 'POST' }
    );
  });

  it('loadModel propagates failures to the caller so the panel can surface them', async () => {
    mockApi.mockRejectedValueOnce(new Error('node-llama-cpp failed'));

    await expect(useModelStore.getState().loadModel(textModel())).rejects.toThrow('node-llama-cpp failed');
    expect(useModelStore.getState().isLoading).toBe(false);
  });

  it('fetchRepoFiles sends the modality so audio repos list ONNX assets', async () => {
    mockApi.mockResolvedValue([
      { path: 'onnx/encoder_model.onnx', fileName: 'encoder_model.onnx', size: 30_000_000 },
    ]);

    const files = await useModelStore.getState().fetchRepoFiles('Xenova/whisper-tiny', 'audio');

    // Without `modality` the API filters for GGUF and audio repos come back empty.
    expect(mockApi).toHaveBeenCalledWith(
      '/api/models/repo-files?repoId=Xenova%2Fwhisper-tiny&modality=audio'
    );
    // Resolving with the list lets the catalog's "Download all" queue it without
    // having to re-read state.
    expect(files).toHaveLength(1);
    // Cached under a modality-scoped key so a repo's GGUF and ONNX lists cannot
    // overwrite each other.
    expect(useModelStore.getState().repoFiles['audio:Xenova/whisper-tiny']).toHaveLength(1);
    expect(useModelStore.getState().repoFilesLoading).toBeNull();
  });

  it('fetchRepoFiles resolves with an empty list when the repo cannot be listed', async () => {
    mockApi.mockRejectedValueOnce(new Error('HTTP 404'));

    const files = await useModelStore.getState().fetchRepoFiles('missing/repo', 'audio');

    expect(files).toEqual([]);
    expect(useModelStore.getState().repoFiles['audio:missing/repo']).toEqual([]);
    expect(useModelStore.getState().repoFilesLoading).toBeNull();
  });

  it('deleteLocalModel deletes the weights from disk and refreshes the downloads list', async () => {
    mockApi.mockResolvedValueOnce(true).mockResolvedValueOnce([]);

    await useModelStore.getState().deleteLocalModel('audio', 'Xenova_whisper-tiny');

    // Audio models are repo directories under ~/.lofiaistudio/models/audio/.
    expect(mockApi).toHaveBeenNthCalledWith(
      1,
      '/api/models/local/audio/Xenova_whisper-tiny',
      { method: 'DELETE' }
    );
    expect(mockApi).toHaveBeenNthCalledWith(2, '/api/models/downloads');
  });
});