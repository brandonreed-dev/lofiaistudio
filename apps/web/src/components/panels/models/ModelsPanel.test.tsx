import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ModelsPanel } from './ModelsPanel';
import type { Model } from '@lofiaistudio/shared';

/**
 * Harness for the `@/stores` barrel: the panel + its sub-tabs read the whole
 * store via `useModelStore()` and `useModelStore(selector)`.
 */
const storeState = vi.hoisted(() => ({
  models: {
    text: [
      { id: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf', name: 'Qwen2.5-0.5B-Instruct-Q4_K_M', modality: 'text', status: 'unloaded', runtime: 'llama-cpp', supportsStreaming: true, source: 'huggingface' },
      { id: 'llama3.2-1b', name: 'llama3.2:1b', modality: 'text', status: 'unloaded', runtime: 'ollama', supportsStreaming: true },
    ] as Model[],
    image: [] as Model[],
    audio: [] as Model[],
    video: [] as Model[],
    '3d': [] as Model[],
  },
  setModels: vi.fn(),
  selectedModel: { text: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf', image: null, audio: null, video: null, '3d': null },
  setSelectedModel: vi.fn(),
  isLoading: false,
  fetchModels: vi.fn(),
  catalog: [],
  catalogLoading: false,
  catalogError: null,
  repoFiles: {},
  repoFilesLoading: null,
  downloads: [],
  downloadsLoading: false,
  searchCatalog: vi.fn(),
  fetchRepoFiles: vi.fn(),
  fetchDownloads: vi.fn(),
  startDownload: vi.fn(),
  pauseDownload: vi.fn(),
  resumeDownload: vi.fn(),
  cancelDownload: vi.fn(),
  deleteLocalModel: vi.fn(),
  loadModel: vi.fn(),
  unloadModel: vi.fn(),
}));

vi.mock('@/stores', () => ({
  useModelStore: (selector: ((state: unknown) => unknown) | undefined) =>
    selector ? selector(storeState) : storeState,
  initDownloadEvents: vi.fn(),
}));

const setSelectedModel = vi.mocked(storeState.setSelectedModel);
const loadModel = vi.mocked(storeState.loadModel);

beforeEach(() => {
  vi.clearAllMocks();
  storeState.selectedModel = { text: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf', image: null, audio: null, video: null, '3d': null };
  storeState.models.text = [
    { id: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf', name: 'Qwen2.5-0.5B-Instruct-Q4_K_M', modality: 'text', status: 'unloaded', runtime: 'llama-cpp', supportsStreaming: true, source: 'huggingface' },
    { id: 'llama3.2-1b', name: 'llama3.2:1b', modality: 'text', status: 'loaded', runtime: 'ollama', supportsStreaming: true },
  ] as unknown as Model[];
  loadModel.mockResolvedValue(undefined);
});

describe('ModelsPanel — model selection & loading for the rest of the project', () => {
  it('renders the installed text models with their statuses', () => {
    render(<ModelsPanel />);
    expect(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M')).toBeTruthy();
    expect(screen.getByText('llama3.2:1b')).toBeTruthy();
  });

  it('selecting a model card propagates to the app-wide selection (what chat reads)', () => {
    render(<ModelsPanel />);

    fireEvent.click(screen.getByText('llama3.2:1b'));

    // Propagation uses the model id (what the APIs / chat read), not the display name.
    expect(setSelectedModel).toHaveBeenCalledWith('text', 'llama3.2-1b');
  });

  it('clicking the selected card again de-selects it (local highlight only)', () => {
    render(<ModelsPanel />);

    // The detail pane duplicates the model name once selected, so always
    // click the first match (the card in the grid).
    fireEvent.click(screen.getAllByText('Qwen2.5-0.5B-Instruct-Q4_K_M')[0]);
    fireEvent.click(screen.getAllByText('Qwen2.5-0.5B-Instruct-Q4_K_M')[0]);

    // Second click deselects — only one propagation happened.
    expect(setSelectedModel).toHaveBeenCalledTimes(1);
  });

  it('Load loads the model and upgrades the app-wide selection', async () => {
    render(<ModelsPanel />);

    // Select the unloaded built-in model first (opens the action bar).
    fireEvent.click(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M'));
    const loadButton = screen.getByRole('button', { name: /Load/ });
    fireEvent.click(loadButton);

    await waitFor(() => {
      expect(loadModel).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf', runtime: 'llama-cpp' })
      );
    });
    // Loading also makes this the model the app uses.
    expect(setSelectedModel).toHaveBeenCalledWith('text', 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf');
  });

  it('surfaces load failures so the user knows the model could not be used', async () => {
    loadModel.mockRejectedValue(new Error('node-llama-cpp failed to load the GGUF'));
    render(<ModelsPanel />);

    fireEvent.click(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M'));
    fireEvent.click(screen.getByRole('button', { name: /Load/ }));

    await waitFor(() => {
      expect(screen.getByText(/node-llama-cpp failed to load the GGUF/)).toBeTruthy();
    });
  });
});