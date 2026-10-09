import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useModelStore } from './modelStore';
import { api } from '@/lib/api';
import type { Model } from '@lofiaistudio/shared';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));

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
      cloudModels: {},
      cloudModelsDegraded: {},
      cloudModelsLoading: null,
      isLoading: false,
      repoFiles: {},
      repoFilesLoading: null,
    });
  });

  it('setSelectedModel updates the app-wide (chat) text model selection', () => {
    useModelStore.getState().setSelectedModel('text', 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf');
    expect(useModelStore.getState().selectedModel.text).toBe('Qwen2.5-0.5B-Instruct-Q4_K_M.gguf');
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

});
