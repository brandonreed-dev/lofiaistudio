import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ModelsPanel } from './ModelsPanel';
import { axeViolations, describeViolations } from '@/test/axe';
import type { CatalogFile, CatalogModel, Model } from '@lofiaistudio/shared';

/**
 * Harness for the `@/stores` barrel: the panel + its sub-tabs read the whole
 * store via `useModelStore()` and `useModelStore(selector)`.
 */
const storeState = vi.hoisted(() => ({
  models: {
    text: [
      {
        id: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
        name: 'Qwen2.5-0.5B-Instruct-Q4_K_M',
        modality: 'text',
        status: 'unloaded',
        runtime: 'llama-cpp',
        supportsStreaming: true,
        source: 'huggingface',
      },
      {
        id: 'llama3.2-1b',
        name: 'llama3.2:1b',
        modality: 'text',
        status: 'unloaded',
        runtime: 'ollama',
        supportsStreaming: true,
      },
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
  catalog: [] as CatalogModel[],
  catalogLoading: false,
  catalogError: null,
  repoFiles: {} as Record<string, CatalogFile[]>,
  repoFilesLoading: null,
  searchCatalog: vi.fn(),
  fetchRepoFiles: vi.fn(),
}));

/** Download list + actions, now hooks: the panel calls `mutate`/`mutateAsync`. */
const downloadActions = vi.hoisted(() => ({
  startDownload: { mutate: vi.fn(), mutateAsync: vi.fn(async () => ({})) },
  pauseDownload: { mutate: vi.fn() },
  resumeDownload: { mutate: vi.fn() },
  cancelDownload: { mutate: vi.fn() },
  deleteLocalModel: { mutate: vi.fn(), mutateAsync: vi.fn(async () => undefined) },
  initDownloadEvents: vi.fn(),
}));

vi.mock('@/lib/queries/models', () => ({
  useAllModels: () => storeState.models,
  useModels: () => ({ data: [] }),
  useUnloadModel: () => ({ mutateAsync: vi.fn(async () => undefined) }),
  applyModelStatusEvent: vi.fn(),
  modelKeys: { forModality: (m: string) => ['models', m] },
}));

vi.mock('@/lib/queries/downloads', () => ({
  useDownloads: () => ({ data: [] }),
  initDownloadEvents: downloadActions.initDownloadEvents,
  useStartDownload: () => downloadActions.startDownload,
  usePauseDownload: () => downloadActions.pauseDownload,
  useResumeDownload: () => downloadActions.resumeDownload,
  useCancelDownload: () => downloadActions.cancelDownload,
  useDeleteLocalModel: () => downloadActions.deleteLocalModel,
}));

vi.mock('@/stores', () => ({
  useModelStore: (selector: ((state: unknown) => unknown) | undefined) =>
    selector ? selector(storeState) : storeState,
  // Mirrors `repoFilesKey` in the store: file lists are cached per modality +
  // repo, because audio repos hold ONNX assets while text repos hold GGUF ones.
  // The socket's model-status half stays in the store; the panel hands it to the
  // query layer's event wiring.
  applyModelStatusEvent: vi.fn(),
  repoFilesKey: (modality: string | undefined, repoId: string) => `${modality ?? 'all'}:${repoId}`,
}));

/** In-app dialog harness — `useAppDialog().confirm` gates destructive actions. */
const dialogHarness = vi.hoisted(() => ({ confirm: vi.fn(async () => true) }));

vi.mock('@/components/ui/dialog', () => ({
  useAppDialog: () => ({ dialog: null, confirm: dialogHarness.confirm }),
}));

/** Toast harness — bulk actions report their outcome through `pushToast`. */
const toastHarness = vi.hoisted(() => ({ pushToast: vi.fn() }));

vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector?: (state: { pushToast: typeof toastHarness.pushToast }) => unknown) =>
    selector ? selector({ pushToast: toastHarness.pushToast }) : { pushToast: toastHarness.pushToast },
}));

const setSelectedModel = vi.mocked(storeState.setSelectedModel);
const deleteLocalModel = downloadActions.deleteLocalModel;
const fetchRepoFiles = vi.mocked(storeState.fetchRepoFiles);
const startDownload = downloadActions.startDownload;
const confirmDialog = vi.mocked(dialogHarness.confirm);
const pushToast = vi.mocked(toastHarness.pushToast);

beforeEach(() => {
  vi.clearAllMocks();
  storeState.selectedModel = {
    text: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
    image: null,
    audio: null,
    video: null,
    '3d': null,
  };
  storeState.models.text = [
    {
      id: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
      name: 'Qwen2.5-0.5B-Instruct-Q4_K_M',
      modality: 'text',
      status: 'unloaded',
      runtime: 'llama-cpp',
      supportsStreaming: true,
      source: 'huggingface',
    },
    {
      id: 'llama3.2-1b',
      name: 'llama3.2:1b',
      modality: 'text',
      status: 'loaded',
      runtime: 'ollama',
      supportsStreaming: true,
    },
  ] as unknown as Model[];
  storeState.catalog = [];
  storeState.repoFiles = {};
  confirmDialog.mockResolvedValue(true);
});

describe('ModelsPanel — model selection for the rest of the project', () => {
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

  it('no longer offers a Load button (runtimes load weights on first use)', () => {
    render(<ModelsPanel />);

    fireEvent.click(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M'));

    expect(screen.queryByRole('button', { name: 'Load' })).toBeNull();
  });
});

describe('ModelsPanel — deleting installed models from local storage', () => {
  it('deletes a Studio-managed model after confirmation and refetches the list', async () => {
    render(<ModelsPanel />);

    fireEvent.click(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      // The GGUF lives at ~/.lofiaistudio/models/text/<fileName>, so the file
      // name (the model id) is what the delete endpoint takes.
      expect(deleteLocalModel.mutateAsync).toHaveBeenCalledWith({
        modality: 'text',
        fileName: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
      });
    });
    expect(confirmDialog).toHaveBeenCalled();
  });

  it('aborts the delete when the confirmation is dismissed', async () => {
    confirmDialog.mockResolvedValueOnce(false);
    render(<ModelsPanel />);

    fireEvent.click(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(confirmDialog).toHaveBeenCalled());
    expect(deleteLocalModel.mutateAsync).not.toHaveBeenCalled();
  });

  it('surfaces delete failures so the user knows the file is still on disk', async () => {
    deleteLocalModel.mutateAsync.mockRejectedValueOnce(new Error('EBUSY: resource busy or locked'));
    render(<ModelsPanel />);

    fireEvent.click(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(screen.getByText(/EBUSY: resource busy or locked/)).toBeTruthy();
    });
  });

  it('never offers Delete for a third-party runtime model (Ollama)', () => {
    render(<ModelsPanel />);

    fireEvent.click(screen.getByText('llama3.2:1b'));

    // Ollama owns its own model store — Studio only unloads from memory.
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Unload' })).toBeTruthy();
  });

  it('keeps Delete disabled while the model is loaded (the runtime holds the file open)', () => {
    storeState.models.text[0].status = 'loaded';
    render(<ModelsPanel />);

    fireEvent.click(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M'));

    expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('ModelsPanel — catalog file browsing', () => {
  const audioRepo: CatalogModel = {
    repoId: 'Xenova/whisper-tiny',
    author: 'Xenova',
    name: 'whisper-tiny',
    modality: 'audio',
    source: 'huggingface',
  };

  it('browses an audio repo with its modality so ONNX assets are listed', () => {
    storeState.catalog = [audioRepo];
    render(<ModelsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Catalog' }));
    fireEvent.click(screen.getByRole('button', { name: 'Browse files' }));

    // Without the modality the API filters for GGUF and answers "No GGUF files found".
    expect(fetchRepoFiles).toHaveBeenCalledWith('Xenova/whisper-tiny', 'audio');
  });

  it('renders the ONNX files of an audio repo instead of the GGUF empty state', () => {
    storeState.catalog = [audioRepo];
    storeState.repoFiles = {
      'audio:Xenova/whisper-tiny': [
        { path: 'onnx/encoder_model.onnx', fileName: 'encoder_model.onnx', size: 30_000_000 },
      ],
    };
    render(<ModelsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Catalog' }));
    fireEvent.click(screen.getByRole('button', { name: 'Browse files' }));

    expect(screen.getByText('encoder_model.onnx')).toBeTruthy();
    expect(screen.queryByText('No GGUF files found.')).toBeNull();
    expect(screen.queryByText('No ONNX files found.')).toBeNull();
  });

  it('queues every file of a repo with Download all', async () => {
    storeState.catalog = [audioRepo];
    storeState.repoFiles = {
      'audio:Xenova/whisper-tiny': [
        { path: 'config.json', fileName: 'config.json', size: 800 },
        { path: 'onnx/encoder_model.onnx', fileName: 'encoder_model.onnx', size: 30_000_000 },
      ],
    };
    render(<ModelsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Catalog' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download all' }));

    await waitFor(() => expect(startDownload.mutate).toHaveBeenCalledTimes(2));
    expect(confirmDialog).toHaveBeenCalledWith(expect.objectContaining({ title: 'Download all files' }));
    expect(startDownload.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ repoId: 'Xenova/whisper-tiny', fileId: 'onnx/encoder_model.onnx', modality: 'audio' }),
    );
    expect(pushToast).toHaveBeenCalledWith('Queued 2 file(s) from Xenova/whisper-tiny');
  });

  it('fetches the file list first when Download all is used before browsing', async () => {
    storeState.catalog = [audioRepo];
    fetchRepoFiles.mockResolvedValueOnce([{ path: 'onnx/model.onnx', fileName: 'model.onnx', size: 10 }]);
    render(<ModelsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Catalog' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download all' }));

    await waitFor(() => expect(fetchRepoFiles).toHaveBeenCalledWith('Xenova/whisper-tiny', 'audio'));
    await waitFor(() => {
      expect(startDownload.mutate).toHaveBeenCalledWith(expect.objectContaining({ fileId: 'onnx/model.onnx' }));
    });
  });

  it('aborts Download all when the confirmation is dismissed', async () => {
    storeState.catalog = [audioRepo];
    storeState.repoFiles = {
      'audio:Xenova/whisper-tiny': [{ path: 'config.json', fileName: 'config.json', size: 800 }],
    };
    confirmDialog.mockResolvedValueOnce(false);
    render(<ModelsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Catalog' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download all' }));

    await waitFor(() => expect(confirmDialog).toHaveBeenCalled());
    expect(startDownload.mutate).not.toHaveBeenCalled();
    expect(startDownload.mutateAsync).not.toHaveBeenCalled();
  });

  it('reports a repo with nothing to download instead of queueing', async () => {
    storeState.catalog = [audioRepo];
    fetchRepoFiles.mockResolvedValueOnce([]);
    render(<ModelsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Catalog' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download all' }));

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('No downloadable files found in Xenova/whisper-tiny'));
    expect(startDownload.mutate).not.toHaveBeenCalled();
    expect(startDownload.mutateAsync).not.toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    render(<ModelsPanel />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
