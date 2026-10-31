import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { CatalogFile, CatalogModel, Model, ModelDownloadJob, RuntimeStatus } from '@lofiaistudio/shared';
import { ModelsPanel } from './ModelsPanel';
import { useModelsStore } from '@/stores/modelsStore';
import { axeViolations, describeViolations } from '@/test/axe';

/**
 * Harness for the Models panel.
 *
 * The panel's server state all arrives through query hooks, so they are mocked
 * here and the wiring is what gets asserted. The panel's own UI store
 * (`modelsStore`) is the real one — the filter chips, the selects and the layout
 * toggle are its consumers, so a fake would test nothing.
 */
const storeState = vi.hoisted(() => ({
  models: {
    text: [] as Model[],
    image: [] as Model[],
    audio: [] as Model[],
    video: [] as Model[],
    '3d': [] as Model[],
  },
  selectedModel: { text: null, image: null, audio: null, video: null, '3d': null } as Record<string, string | null>,
  setSelectedModel: vi.fn(),
  selectModelForProvider: vi.fn(),
  catalog: [] as CatalogModel[],
  catalogLoading: false,
  catalogError: null as string | null,
  repoFiles: {} as Record<string, CatalogFile[]>,
  repoFilesLoading: null as string | null,
  searchCatalog: vi.fn(),
  fetchRepoFiles: vi.fn(async () => [] as CatalogFile[]),
}));

const downloadState = vi.hoisted(() => ({ downloads: [] as ModelDownloadJob[] }));

const downloadActions = vi.hoisted(() => ({
  startDownload: { mutate: vi.fn(), mutateAsync: vi.fn(async () => ({})) },
  pauseDownload: { mutate: vi.fn() },
  resumeDownload: { mutate: vi.fn() },
  cancelDownload: { mutate: vi.fn() },
  deleteLocalModel: { mutate: vi.fn(), mutateAsync: vi.fn(async () => undefined), isPending: false },
  deleteJob: { mutate: vi.fn() },
  deleteOutput: { mutate: vi.fn() },
  initDownloadEvents: vi.fn(),
}));

const modelActions = vi.hoisted(() => ({
  load: { mutateAsync: vi.fn(async () => true) },
  unload: { mutateAsync: vi.fn(async () => true) },
}));

const runtimeState = vi.hoisted(() => ({ runtimes: [] as RuntimeStatus[] }));
const dialogHarness = vi.hoisted(() => ({ confirm: vi.fn(async () => true) }));
const toastHarness = vi.hoisted(() => ({ pushToast: vi.fn() }));

vi.mock('@/lib/queries/models', () => ({
  useAllModels: () => storeState.models,
  useModels: () => ({ data: [] }),
  useChatModels: () => ({ data: [] }),
  useLoadModel: () => modelActions.load,
  useUnloadModel: () => modelActions.unload,
  applyModelStatusEvent: vi.fn(),
  modelKeys: { forModality: (modality: string) => ['models', modality], all: ['models'] },
}));

vi.mock('@/lib/queries/downloads', () => ({
  useDownloads: () => ({ data: downloadState.downloads }),
  initDownloadEvents: downloadActions.initDownloadEvents,
  useStartDownload: () => downloadActions.startDownload,
  usePauseDownload: () => downloadActions.pauseDownload,
  useResumeDownload: () => downloadActions.resumeDownload,
  useCancelDownload: () => downloadActions.cancelDownload,
  useDeleteLocalModel: () => downloadActions.deleteLocalModel,
  useDeleteDownloadJob: () => downloadActions.deleteJob,
  useDeleteJobOutput: () => downloadActions.deleteOutput,
}));

vi.mock('@/lib/queries/runtimes', () => ({
  useRuntimes: () => ({ data: runtimeState.runtimes }),
  useConnectRuntimes: () => ({ isPending: false, mutate: vi.fn() }),
}));

vi.mock('@/components/ui/dialog', () => ({
  useAppDialog: () => ({ dialog: null, info: vi.fn(), prompt: vi.fn(), confirm: dialogHarness.confirm }),
}));

vi.mock('@/stores', () => ({
  useModelStore: (selector: ((state: unknown) => unknown) | undefined) =>
    selector ? selector(storeState) : storeState,
  useOrchestrationStore: (selector: ((state: { pushToast: typeof toastHarness.pushToast }) => unknown) | undefined) =>
    selector ? selector({ pushToast: toastHarness.pushToast }) : { pushToast: toastHarness.pushToast },
  // Mirrors `repoFilesKey` in the store: file lists are cached per modality +
  // repo, because audio repos hold ONNX assets while text repos hold GGUF ones.
  repoFilesKey: (modality: string | undefined, repoId: string) => `${modality ?? 'all'}:${repoId}`,
  applyModelStatusEvent: vi.fn(),
}));

/** A llama.cpp GGUF and a loaded Ollama model — the two shapes that matter. */
function textModels(): Model[] {
  return [
    {
      id: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
      name: 'Qwen2.5-0.5B-Instruct-Q4_K_M',
      modality: 'text',
      status: 'unloaded',
      runtime: 'llama-cpp',
      supportsStreaming: true,
      source: 'huggingface',
      localPath: 'C:/models/text/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
      metadata: { fileSize: 2_600_000_000, quantization: 'Q4_K_M' },
    },
    {
      id: 'llama3.2:1b',
      name: 'llama3.2:1b',
      modality: 'text',
      status: 'loaded',
      runtime: 'ollama',
      supportsStreaming: true,
      metadata: { size: 1_300_000_000, details: { family: 'llama', quantization_level: 'Q4_K_M' } },
    },
  ] as Model[];
}

const COMFY_MODEL: Model = {
  id: 'sd15.safetensors',
  name: 'sd15',
  modality: 'image',
  status: 'unloaded',
  runtime: 'comfyui',
  metadata: { filename: 'sd15.safetensors' },
};

const THREE_D_MODEL: Model = {
  id: 'hunyuan3d-v2.safetensors',
  name: 'hunyuan3d-v2',
  modality: '3d',
  status: 'unloaded',
  runtime: 'comfyui',
};

/** The built-in audio runtime: no size or quantization metadata at all. */
const AUDIO_MODEL: Model = {
  id: 'whisper-base',
  name: 'whisper-base',
  modality: 'audio',
  status: 'unloaded',
  runtime: 'transformers',
  type: 'stt',
} as Model;

/** An Ollama model that is not loaded — "load" for it means "pull". */
const OLLAMA_UNLOADED: Model = {
  id: 'llama3.2:1b',
  name: 'llama3.2:1b',
  modality: 'text',
  status: 'unloaded',
  runtime: 'ollama',
} as Model;

function renderPanel() {
  return render(
    <MemoryRouter initialEntries={['/models']}>
      <Routes>
        <Route path="/models" element={<ModelsPanel />} />
        <Route path="/text" element={<div>CHAT PANEL</div>} />
        <Route path="/audio" element={<div>AUDIO PANEL</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

const drawer = () => within(screen.getByRole('complementary', { name: 'Model details' }));

beforeEach(() => {
  vi.clearAllMocks();
  useModelsStore.setState({ search: '', modality: 'all', runtime: 'all', status: 'all', view: 'list' });
  storeState.models = { text: textModels(), image: [], audio: [], video: [], '3d': [] };
  storeState.catalog = [];
  storeState.repoFiles = {};
  storeState.repoFilesLoading = null;
  storeState.fetchRepoFiles.mockResolvedValue([]);
  downloadState.downloads = [];
  runtimeState.runtimes = [];
  dialogHarness.confirm.mockResolvedValue(true);
  modelActions.load.mutateAsync.mockResolvedValue(true);
  modelActions.unload.mutateAsync.mockResolvedValue(true);
});

describe('ModelsPanel — the installed list', () => {
  it('renders every modality, including 3D models', () => {
    storeState.models['3d'] = [THREE_D_MODEL];
    renderPanel();

    expect(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M')).toBeTruthy();
    expect(screen.getByText('llama3.2:1b')).toBeTruthy();
    // `useAllModels` covers five modalities; the panel used to drop `3d` entirely.
    expect(screen.getByText('hunyuan3d-v2')).toBeTruthy();
    expect(screen.getByText('3 of 3')).toBeTruthy();
  });

  it('shows the real metadata each runtime reported', () => {
    storeState.models.image = [COMFY_MODEL];
    renderPanel();

    expect(screen.getByText('2.4 GB')).toBeTruthy();
    expect(screen.getAllByText('Q4_K_M').length).toBeGreaterThan(0);
    // transformers.js and ComfyUI report no size, so those rows say so.
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('offers no load control in the list — load state is read-only there', () => {
    renderPanel();

    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Load into memory|Pull model/ })).toBeNull();
  });

  it('selecting a model propagates to the app-wide selection and opens its details', () => {
    renderPanel();

    fireEvent.click(screen.getByText('llama3.2:1b'));

    // Propagation uses the model id (what the APIs / chat read), not the display name.
    expect(storeState.setSelectedModel).toHaveBeenCalledWith('text', 'llama3.2:1b');
    expect(drawer().getByText('Model details')).toBeTruthy();
    expect(drawer().getByRole('heading', { name: 'llama3.2:1b' })).toBeTruthy();
  });

  it('clicking the same model again keeps one selection and the drawer open', () => {
    renderPanel();

    // Scope to the table: once the drawer is open the same name appears twice.
    const table = within(screen.getByRole('table'));
    const row = () => table.getByRole('button', { name: /Qwen2\.5-0\.5B-Instruct-Q4_K_M/ });

    fireEvent.click(row());
    fireEvent.click(row());

    // A drawer is not a toggle: it closes from its own control or Escape.
    expect(storeState.setSelectedModel).toHaveBeenCalledTimes(2);
    expect(drawer().getByText('Model details')).toBeTruthy();
  });

  it('closes the details drawer from its own control', () => {
    renderPanel();

    fireEvent.click(screen.getByText('llama3.2:1b'));
    fireEvent.click(screen.getByRole('button', { name: 'Close model details' }));

    expect(screen.queryByRole('complementary', { name: 'Model details' })).toBeNull();
  });

  it('filters by search, modality, runtime and status', () => {
    storeState.models.audio = [AUDIO_MODEL];
    renderPanel();

    fireEvent.change(screen.getByRole('textbox', { name: 'Search models' }), { target: { value: 'llama3.2' } });
    expect(screen.queryByText('Qwen2.5-0.5B-Instruct-Q4_K_M')).toBeNull();
    expect(screen.getByText('llama3.2:1b')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'audio' }));
    expect(screen.getByText('whisper-base')).toBeTruthy();
    expect(screen.queryByText('llama3.2:1b')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by status' }), { target: { value: 'loaded' } });
    expect(screen.getByText('llama3.2:1b')).toBeTruthy();
    expect(screen.queryByText('Qwen2.5-0.5B-Instruct-Q4_K_M')).toBeNull();

    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by runtime' }), { target: { value: 'llama-cpp' } });
    expect(screen.getByText('No models match these filters.')).toBeTruthy();
  });

  it('switches between the list and the grid, and remembers the choice', () => {
    renderPanel();

    expect(screen.getByRole('table')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Grid view' }));

    expect(screen.queryByRole('table')).toBeNull();
    expect(useModelsStore.getState().view).toBe('grid');
  });

  it('counts the stat cards from the real list', () => {
    renderPanel();

    expect(screen.getByText('Installed models').parentElement?.textContent).toContain('2');
    expect(screen.getByText('Loaded in memory').parentElement?.textContent).toContain('1');
    expect(screen.getByText('On disk').parentElement?.textContent).toContain('3.6 GB');
    // No runtime advertises memory, so the card says so instead of inventing a bar.
    expect(screen.getByText('Not reported')).toBeTruthy();
  });

  it('shows the runtime’s own memory figure when one reports it', () => {
    runtimeState.runtimes = [
      {
        type: 'comfyui',
        connected: true,
        endpoint: 'http://localhost:8188',
        models: [],
        vramUsage: 6_000_000_000,
        vramTotal: 24_000_000_000,
      },
    ];
    renderPanel();

    expect(screen.getByText('5.6 GB / 22.4 GB')).toBeTruthy();
    expect(screen.getByText('ComfyUI reports this')).toBeTruthy();
  });
});

describe('ModelsPanel — load/unload lives in the drawer', () => {
  it('loads a built-in model through the real endpoint', async () => {
    renderPanel();

    fireEvent.click(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M'));
    fireEvent.click(drawer().getByRole('button', { name: 'Load into memory' }));

    await waitFor(() =>
      expect(modelActions.load.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf', runtime: 'llama-cpp' }),
      ),
    );
    expect(drawer().getByText(/Loads the weights now/)).toBeTruthy();
  });

  it('unloads a loaded model', async () => {
    renderPanel();

    fireEvent.click(screen.getByText('llama3.2:1b'));
    fireEvent.click(drawer().getByRole('button', { name: 'Unload from memory' }));

    await waitFor(() =>
      expect(modelActions.unload.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ id: 'llama3.2:1b' })),
    );
  });

  it("calls Ollama's load a pull, because that is what the endpoint does", () => {
    storeState.models.text = [OLLAMA_UNLOADED];
    renderPanel();

    fireEvent.click(screen.getByText('llama3.2:1b'));

    expect(drawer().getByRole('button', { name: 'Pull model' })).toBeTruthy();
    expect(drawer().queryByRole('button', { name: 'Load into memory' })).toBeNull();
    expect(drawer().getByText(/pulling fetches the weights/)).toBeTruthy();
  });

  it('offers no load action for a runtime that only flips a flag, and says why', () => {
    storeState.models.image = [COMFY_MODEL];
    renderPanel();

    fireEvent.click(screen.getByText('sd15'));

    expect(drawer().queryByRole('button', { name: /Load into memory|Pull model|Unload from memory/ })).toBeNull();
    expect(drawer().getByText(/does not report a memory state/)).toBeTruthy();
  });

  it('reports a refusal instead of pretending the load worked', async () => {
    modelActions.load.mutateAsync.mockResolvedValueOnce(false);
    renderPanel();

    fireEvent.click(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M'));
    fireEvent.click(drawer().getByRole('button', { name: 'Load into memory' }));

    expect(await drawer().findByText(/refused to load/)).toBeTruthy();
  });

  it('points the modality panel at the model and navigates there', () => {
    renderPanel();

    fireEvent.click(screen.getByText('llama3.2:1b'));
    fireEvent.click(drawer().getByRole('button', { name: 'Use in Chat' }));

    // Provider and model are set together, so the two can never disagree.
    expect(storeState.selectModelForProvider).toHaveBeenCalledWith('text', 'ollama', 'llama3.2:1b');
    expect(screen.getByText('CHAT PANEL')).toBeTruthy();
  });
});

describe('ModelsPanel — deleting installed models from local storage', () => {
  const openGguf = () => {
    renderPanel();
    fireEvent.click(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M'));
  };

  it('deletes a Studio-managed model after confirmation', async () => {
    openGguf();

    fireEvent.click(drawer().getByRole('button', { name: /Delete model/ }));

    await waitFor(() => {
      // The GGUF lives at ~/.lofiaistudio/models/text/<fileName>, so the file
      // name (the model id) is what the delete endpoint takes.
      expect(downloadActions.deleteLocalModel.mutateAsync).toHaveBeenCalledWith({
        modality: 'text',
        fileName: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
      });
    });
    expect(dialogHarness.confirm).toHaveBeenCalled();
    expect(toastHarness.pushToast).toHaveBeenCalledWith('Deleted Qwen2.5-0.5B-Instruct-Q4_K_M');
    // The app-wide selection is cleared so the refetch can auto-select a live model.
    expect(storeState.setSelectedModel).toHaveBeenCalledWith('text', null);
    // The drawer closes with the model it was describing.
    expect(screen.queryByRole('complementary', { name: 'Model details' })).toBeNull();
  });

  it('withholds Delete for a model that ships with the Studio', async () => {
    // `bundled` comes from the adapter's scan of the second root. The server would answer 409; a button
    // that can only fail is worse than a disabled one with the reason.
    storeState.models.text = textModels().map((model) =>
      model.id.endsWith('.gguf') ? ({ ...model, bundled: true } as Model) : model,
    );
    renderPanel();
    fireEvent.click(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M'));

    const button = drawer().getByRole('button', { name: /Delete model/ }) as HTMLButtonElement;

    expect(button.disabled).toBe(true);
    expect(button.title).toContain('ships with the Studio');
    expect(screen.getByText('Bundled with Studio')).toBeTruthy();
  });

  it('aborts the delete when the confirmation is dismissed', async () => {
    dialogHarness.confirm.mockResolvedValueOnce(false);
    openGguf();

    fireEvent.click(drawer().getByRole('button', { name: /Delete model/ }));

    await waitFor(() => expect(dialogHarness.confirm).toHaveBeenCalled());
    expect(downloadActions.deleteLocalModel.mutateAsync).not.toHaveBeenCalled();
  });

  it('surfaces delete failures so the user knows the file is still on disk', async () => {
    downloadActions.deleteLocalModel.mutateAsync.mockRejectedValueOnce(new Error('EBUSY: resource busy or locked'));
    openGguf();

    fireEvent.click(drawer().getByRole('button', { name: /Delete model/ }));

    await waitFor(() => expect(toastHarness.pushToast).toHaveBeenCalledWith('EBUSY: resource busy or locked'));
  });

  it('never offers Delete for a third-party runtime model (Ollama)', () => {
    renderPanel();

    fireEvent.click(screen.getByText('llama3.2:1b'));

    // Ollama owns its own model store — Studio only lists it.
    expect(drawer().queryByRole('button', { name: /Delete model/ })).toBeNull();
    expect(drawer().getByText(/owns this model's files/)).toBeTruthy();
  });

  it('keeps Delete disabled while the model is loaded (the runtime holds the file open)', () => {
    storeState.models.text = [{ ...textModels()[0], status: 'loaded' } as Model];
    renderPanel();

    fireEvent.click(screen.getByText('Qwen2.5-0.5B-Instruct-Q4_K_M'));

    expect((drawer().getByRole('button', { name: /Delete model/ }) as HTMLButtonElement).disabled).toBe(true);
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

  const openCatalog = () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /Catalog/ }));
  };

  it('browses an audio repo with its modality so ONNX assets are listed', () => {
    storeState.catalog = [audioRepo];
    openCatalog();

    fireEvent.click(screen.getByRole('button', { name: 'Browse files' }));

    // Without the modality the API filters for GGUF and answers "No GGUF files found".
    expect(storeState.fetchRepoFiles).toHaveBeenCalledWith('Xenova/whisper-tiny', 'audio');
  });

  it('renders the ONNX files of an audio repo instead of the GGUF empty state', () => {
    storeState.catalog = [audioRepo];
    storeState.repoFiles = {
      'audio:Xenova/whisper-tiny': [
        { path: 'config.json', fileName: 'config.json', size: 800 },
        { path: 'onnx/encoder_model.onnx', fileName: 'encoder_model.onnx', size: 30_000_000 },
      ],
    };
    openCatalog();

    fireEvent.click(screen.getByRole('button', { name: 'Browse files' }));

    expect(screen.getByText('encoder_model.onnx')).toBeTruthy();
    expect(screen.queryByText('No GGUF files found.')).toBeNull();
    expect(screen.queryByText('No ONNX files found.')).toBeNull();
  });

  it('warns when an audio repo ships no ONNX weights', () => {
    storeState.catalog = [audioRepo];
    storeState.repoFiles = {
      'audio:Xenova/whisper-tiny': [
        { path: 'config.json', fileName: 'config.json', size: 800 },
        { path: 'tokenizer.json', fileName: 'tokenizer.json', size: 2_000 },
      ],
    };
    openCatalog();

    fireEvent.click(screen.getByRole('button', { name: 'Browse files' }));

    // Downloading these would leave a directory the built-in engine cannot run, so
    // the card says so instead of letting the user find out from an empty picker.
    expect(screen.getByText(/ships no ONNX weights/)).toBeTruthy();
  });

  it('repeats the no-ONNX warning in the Download all confirmation', async () => {
    storeState.catalog = [audioRepo];
    storeState.repoFiles = {
      'audio:Xenova/whisper-tiny': [{ path: 'config.json', fileName: 'config.json', size: 800 }],
    };
    openCatalog();

    fireEvent.click(screen.getByRole('button', { name: /Download all/ }));

    await waitFor(() =>
      expect(dialogHarness.confirm).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('no ONNX weights') }),
      ),
    );
  });

  it('queues every file of a repo with Download all', async () => {
    storeState.catalog = [audioRepo];
    storeState.repoFiles = {
      'audio:Xenova/whisper-tiny': [
        { path: 'config.json', fileName: 'config.json', size: 800 },
        { path: 'onnx/encoder_model.onnx', fileName: 'encoder_model.onnx', size: 30_000_000 },
      ],
    };
    openCatalog();

    fireEvent.click(screen.getByRole('button', { name: /Download all/ }));

    await waitFor(() => expect(downloadActions.startDownload.mutate).toHaveBeenCalledTimes(2));
    expect(dialogHarness.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Download all files' }));
    expect(downloadActions.startDownload.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ repoId: 'Xenova/whisper-tiny', fileId: 'onnx/encoder_model.onnx', modality: 'audio' }),
    );
    expect(toastHarness.pushToast).toHaveBeenCalledWith('Queued 2 file(s) from Xenova/whisper-tiny');
  });

  it('fetches the file list first when Download all is used before browsing', async () => {
    storeState.catalog = [audioRepo];
    storeState.fetchRepoFiles.mockResolvedValueOnce([{ path: 'onnx/model.onnx', fileName: 'model.onnx', size: 10 }]);
    openCatalog();

    fireEvent.click(screen.getByRole('button', { name: /Download all/ }));

    await waitFor(() => expect(storeState.fetchRepoFiles).toHaveBeenCalledWith('Xenova/whisper-tiny', 'audio'));
    await waitFor(() => {
      expect(downloadActions.startDownload.mutate).toHaveBeenCalledWith(
        expect.objectContaining({ fileId: 'onnx/model.onnx' }),
      );
    });
  });

  it('aborts Download all when the confirmation is dismissed', async () => {
    storeState.catalog = [audioRepo];
    storeState.repoFiles = {
      'audio:Xenova/whisper-tiny': [{ path: 'config.json', fileName: 'config.json', size: 800 }],
    };
    dialogHarness.confirm.mockResolvedValueOnce(false);
    openCatalog();

    fireEvent.click(screen.getByRole('button', { name: /Download all/ }));

    await waitFor(() => expect(dialogHarness.confirm).toHaveBeenCalled());
    expect(downloadActions.startDownload.mutate).not.toHaveBeenCalled();
    expect(downloadActions.startDownload.mutateAsync).not.toHaveBeenCalled();
  });

  it('reports a repo with nothing to download instead of queueing', async () => {
    storeState.catalog = [audioRepo];
    storeState.fetchRepoFiles.mockResolvedValueOnce([]);
    openCatalog();

    fireEvent.click(screen.getByRole('button', { name: /Download all/ }));

    await waitFor(() =>
      expect(toastHarness.pushToast).toHaveBeenCalledWith('No downloadable files found in Xenova/whisper-tiny'),
    );
    expect(downloadActions.startDownload.mutate).not.toHaveBeenCalled();
  });
});

describe('ModelsPanel — downloads', () => {
  const openDownloads = () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /Downloads/ }));
  };

  const job = (overrides: Partial<ModelDownloadJob> = {}): ModelDownloadJob =>
    ({
      id: 'job-1',
      source: 'huggingface',
      repoId: 'Qwen/Qwen2.5-0.5B',
      fileId: 'model.gguf',
      fileName: 'model.gguf',
      modality: 'text',
      targetRuntime: 'llama-cpp',
      bytesTotal: 1000,
      bytesDone: 250,
      speedBps: 50,
      status: 'downloading',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      ...overrides,
    }) as ModelDownloadJob;

  it('shows a live transfer with its real speed and ETA', () => {
    downloadState.downloads = [job()];
    openDownloads();

    expect(screen.getByText('1 active')).toBeTruthy();
    expect(screen.getByText(/15s left/)).toBeTruthy();
    expect(screen.getByText(/50 B\/s/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Pause/ }));
    expect(downloadActions.pauseDownload.mutate).toHaveBeenCalledWith('job-1');
  });

  it('resumes a paused job and cancels an active one', () => {
    downloadState.downloads = [job({ status: 'paused' })];
    openDownloads();

    fireEvent.click(screen.getByRole('button', { name: /Resume/ }));
    expect(downloadActions.resumeDownload.mutate).toHaveBeenCalledWith('job-1');

    fireEvent.click(screen.getByRole('button', { name: /Cancel/ }));
    expect(downloadActions.cancelDownload.mutate).toHaveBeenCalledWith('job-1');
  });

  it('marks an Ollama registry pull as Ollama-managed', () => {
    downloadState.downloads = [job({ source: 'ollama-registry', repoId: 'llama3.2:1b' })];
    openDownloads();

    expect(screen.getByText('ollama')).toBeTruthy();
  });

  it('offers a file delete only for weights Studio owns', () => {
    downloadState.downloads = [job({ status: 'completed' })];
    openDownloads();

    fireEvent.click(screen.getByRole('button', { name: 'Delete file' }));

    // The server resolves the target, so a single-file job deletes its file and an
    // audio job deletes its repo directory.
    expect(downloadActions.deleteOutput.mutate).toHaveBeenCalledWith('job-1');
  });

  it('deletes an audio download as a model, because it owns a repo directory', () => {
    downloadState.downloads = [
      job({
        status: 'completed',
        modality: 'audio',
        repoId: 'onnx-community/Kokoro-82M-ONNX',
        fileName: 'config.json',
      }),
    ];
    openDownloads();

    fireEvent.click(screen.getByRole('button', { name: 'Delete model' }));

    expect(downloadActions.deleteOutput.mutate).toHaveBeenCalledWith('job-1');
    // Deleting the tracked `config.json` would leave the model on disk.
    expect(screen.queryByRole('button', { name: 'Delete file' })).toBeNull();
  });

  it('never offers a file delete for a completed Ollama pull', () => {
    downloadState.downloads = [job({ status: 'completed', source: 'ollama-registry', repoId: 'llama3.2:1b' })];
    openDownloads();

    // Ollama keeps its blobs in its own store, so deleting "the downloaded file"
    // would 404 against ~/.lofiaistudio/models/.
    expect(screen.queryByRole('button', { name: /Delete file|Delete model/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy();
  });

  it('clears completed rows without touching the files', async () => {
    downloadState.downloads = [job({ id: 'done-1', status: 'completed' }), job({ id: 'done-2', status: 'completed' })];
    openDownloads();

    fireEvent.click(screen.getByRole('button', { name: 'Clear completed' }));

    await waitFor(() => expect(downloadActions.deleteJob.mutate).toHaveBeenCalledTimes(2));
    expect(dialogHarness.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Clear completed downloads' }));
    expect(downloadActions.deleteJob.mutate).toHaveBeenCalledWith('done-1');
    expect(toastHarness.pushToast).toHaveBeenCalledWith('Cleared 2 completed download(s)');
    // Deleting the weights is a different action, and it was not taken.
    expect(downloadActions.deleteLocalModel.mutate).not.toHaveBeenCalled();
  });

  it('says so when there is nothing to show', () => {
    openDownloads();

    expect(screen.getByText('No downloads yet.')).toBeTruthy();
  });
});

describe('ModelsPanel — accessibility', () => {
  it('has no accessibility violations', async () => {
    renderPanel();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });

  it('has no accessibility violations with the details drawer open', async () => {
    renderPanel();

    fireEvent.click(screen.getByText('llama3.2:1b'));

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
