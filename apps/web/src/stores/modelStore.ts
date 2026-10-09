import { create } from 'zustand';
import type {
  Modality,
  Model,
  CatalogModel,
  CatalogFile,
  CloudCatalogModel,
  CloudModelCatalogResponse,
  ProviderId,
  ModelStatusServerEvent,
} from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { STORAGE_KEYS } from './shared/storageKeys';

const EMPTY_SELECTION: Record<Modality, string | null> = {
  text: null,
  image: null,
  audio: null,
  video: null,
  '3d': null,
};

const EMPTY_PROVIDER_SELECTION: Record<Modality, ProviderId | null> = {
  text: null,
  image: null,
  audio: null,
  video: null,
  '3d': null,
};

interface ModelState {
  models: Record<Modality, Model[]>;
  setModels: (modality: Modality, models: Model[]) => void;
  selectedModel: Record<Modality, string | null>;
  setSelectedModel: (modality: Modality, modelId: string | null) => void;
  isLoading: boolean;
  setIsLoading: (loading: boolean) => void;

  fetchModels: (modality: Modality) => Promise<void>;

  // ── Providers (local runtime adapters + cloud providers) ──────────────
  // The provider directory is server state: see `lib/queries/providers.ts`, which keys
  // it per modality. One shared array let the audio and chat panels clobber each other.
  /** The provider chosen *before* the model, per modality. */
  selectedProvider: Record<Modality, ProviderId | null>;
  setSelectedProvider: (modality: Modality, provider: ProviderId | null) => void;
  /** Sets provider + model together so the two can never disagree. */
  selectModelForProvider: (
    modality: Modality,
    provider: ProviderId | null,
    modelId: string | null
  ) => void;

  /** Cloud catalogs, keyed by provider id. */
  cloudModels: Partial<Record<string, CloudCatalogModel[]>>;
  /** True when the last catalog fetch fell back to a curated list. */
  cloudModelsDegraded: Partial<Record<string, boolean>>;
  cloudModelsLoading: ProviderId | null;
  fetchCloudModels: (provider: ProviderId, modality: Modality) => Promise<void>;

  // Model catalog (HuggingFace). The download list is server state — see
  // `lib/queries/downloads.ts`.
  catalog: CatalogModel[];
  catalogLoading: boolean;
  catalogError: string | null;
  repoFiles: Record<string, CatalogFile[]>;
  repoFilesLoading: string | null;
  searchCatalog: (query: string, modality?: Modality | 'all') => Promise<void>;
  /** Lists a repo's downloadable files and resolves with them (audio repos ship ONNX, not GGUF). */
  fetchRepoFiles: (repoId: string, modality?: Modality) => Promise<CatalogFile[]>;
  loadModel: (model: Model) => Promise<void>;
  unloadModel: (model: Model) => Promise<void>;
}

/**
 * Cache key for one repo's file list. The downloadable assets depend on the
 * modality being browsed (text → GGUF weights, audio → ONNX/transformers.js
 * assets), so the same repo id can legitimately hold two different lists.
 */
export function repoFilesKey(modality: Modality | undefined, repoId: string): string {
  return `${modality ?? 'all'}:${repoId}`;
}

// ============================================
// Download event socket (live progress via /ws)
// ============================================
// Connection/retry logic lives in `lib/services/downloadEvents.ts`; this store
// only knows how to merge incoming job updates into its state.

/**
 * Opens (once) a WebSocket to /ws and keeps the downloads list and model load
 * status in sync.
 *
 * `model_status` frames patch the matching model's `status` in place so the
 * Models panel shows live load progress; on `loaded`/`unloaded`/`error` a
 * refetch reconciles with the server's listing (which carries richer status
 * metadata than the event frame).
 */
/**
 * Apply a `/ws` model-status frame to the model lists.
 *
 * The socket is wired in `lib/queries/downloads.ts`; this half stays here because the
 * model lists are store state.
 */
export function applyModelStatusEvent(event: ModelStatusServerEvent['payload']): void {
  const { runtime, modelId, state: stateName } = event;
  useModelStore.setState((state) => ({
    models: {
      ...state.models,
      // Patch every modality that may contain this runtime/model pair (the event
      // carries no modality).
      ...Object.fromEntries(
        (Object.keys(state.models) as Modality[]).map((modality) => [
          modality,
          state.models[modality].map((model) =>
            model.runtime === runtime && model.id === modelId
              ? { ...model, status: stateName }
              : model,
          ),
        ]),
      ),
    },
  }));

  if (stateName !== 'loading') {
    // Reconcile with the server listing: it carries richer metadata than the event
    // frame (e.g. resolved file sizes). Loads complete once, so no debounce is needed.
    const { fetchModels } = useModelStore.getState();
    void fetchModels('audio');
    void fetchModels('text');
  }
}

export const useModelStore = create<ModelState>((set, get) => ({
  models: { text: [], image: [], audio: [], video: [], '3d': [] },
  setModels: (modality, models) => set((state) => ({
    models: { ...state.models, [modality]: models },
  })),
  // Selections are persisted so chat reopens on the same provider + model.
  selectedModel: readJsonStorage<Record<Modality, string | null>>(
    STORAGE_KEYS.chat.selectedModel,
    EMPTY_SELECTION
  ),
  setSelectedModel: (modality, modelId) => set((state) => {
    const selectedModel = { ...state.selectedModel, [modality]: modelId };
    writeJsonStorage(STORAGE_KEYS.chat.selectedModel, selectedModel);
    return { selectedModel };
  }),
  isLoading: false,
  setIsLoading: (loading) => set({ isLoading: loading }),

  // ── Providers ────────────────────────────────────────────────────────
  selectedProvider: readJsonStorage<Record<Modality, ProviderId | null>>(
    STORAGE_KEYS.chat.selectedProvider,
    EMPTY_PROVIDER_SELECTION
  ),

  setSelectedProvider: (modality, provider) => set((state) => {
    const selectedProvider = { ...state.selectedProvider, [modality]: provider };
    writeJsonStorage(STORAGE_KEYS.chat.selectedProvider, selectedProvider);
    return { selectedProvider };
  }),

  selectModelForProvider: (modality, provider, modelId) => set((state) => {
    const selectedProvider = { ...state.selectedProvider, [modality]: provider };
    const selectedModel = { ...state.selectedModel, [modality]: modelId };
    writeJsonStorage(STORAGE_KEYS.chat.selectedProvider, selectedProvider);
    writeJsonStorage(STORAGE_KEYS.chat.selectedModel, selectedModel);
    return { selectedProvider, selectedModel };
  }),

  cloudModels: {},
  cloudModelsDegraded: {},
  cloudModelsLoading: null,

  fetchCloudModels: async (provider, modality) => {
    set({ cloudModelsLoading: provider });
    try {
      const result = await api<CloudModelCatalogResponse>(
        `/api/cloud-providers/${encodeURIComponent(provider)}/models?modality=${modality}`
      );
      set((state) => ({
        cloudModels: { ...state.cloudModels, [provider]: result.models },
        cloudModelsDegraded: { ...state.cloudModelsDegraded, [provider]: result.degraded },
        cloudModelsLoading: null,
      }));
    } catch {
      // Not configured / provider unreachable: leave an empty catalog so the
      // panel falls back to the custom model id input.
      set((state) => ({
        cloudModels: { ...state.cloudModels, [provider]: [] },
        cloudModelsLoading: null,
      }));
    }
  },

  fetchModels: async (modality) => {
    set({ isLoading: true });
    try {
      const models = await api<Model[]>(`/api/models/${modality}`);
      set((state) => ({
        models: { ...state.models, [modality]: models },
        isLoading: false,
      }));
      const currentSelected = get().selectedModel[modality];
      if (!currentSelected && models.length > 0) {
        // Prefer a model from the selected provider, then an actively loaded
        // model, else the first listed — otherwise chat/other panels default to
        // an arbitrary (often tiny) first entry while a useful model sits unused.
        const provider = get().selectedProvider[modality];
        const forProvider = provider ? models.filter((m) => m.runtime === provider) : [];
        const pool = forProvider.length > 0 ? forProvider : models;
        const preferred = pool.find((m) => m.status === 'loaded') ?? pool[0];
        set((state) => ({
          selectedModel: { ...state.selectedModel, [modality]: preferred.id },
          // Adopt the auto-selected model's runtime as the provider when the
          // user hasn't chosen one yet, so the selector is never blank.
          selectedProvider: state.selectedProvider[modality]
            ? state.selectedProvider
            : { ...state.selectedProvider, [modality]: preferred.runtime },
        }));
      }
    } catch {
      set({ isLoading: false });
    }
  },

  // ============================================
  // Catalog + downloads
  // ============================================

  catalog: [],
  catalogLoading: false,
  catalogError: null,
  repoFiles: {},
  repoFilesLoading: null,

  searchCatalog: async (query, modality) => {
    set({ catalogLoading: true, catalogError: null });
    try {
      const params = new URLSearchParams({ query });
      if (modality && modality !== 'all') params.set('modality', modality);
      const catalog = await api<CatalogModel[]>(`/api/models/catalog?${params.toString()}`);
      set({ catalog, catalogLoading: false });
    } catch (error) {
      set({
        catalogError: error instanceof Error ? error.message : 'Catalog search failed',
        catalogLoading: false,
      });
    }
  },

  fetchRepoFiles: async (repoId, modality) => {
    const key = repoFilesKey(modality, repoId);
    set({ repoFilesLoading: key });
    try {
      // The modality is what makes the API list ONNX/transformers.js assets
      // instead of GGUF weights (or vice versa).
      const params = new URLSearchParams({ repoId });
      if (modality) params.set('modality', modality);
      const files = await api<CatalogFile[]>(`/api/models/repo-files?${params.toString()}`);
      set((state) => ({
        repoFiles: { ...state.repoFiles, [key]: files },
        repoFilesLoading: null,
      }));
      // Callers that need to act on the list right away (the catalog's
      // "Download all") can use the return value instead of re-reading state.
      return files;
    } catch {
      set((state) => ({
        repoFiles: { ...state.repoFiles, [key]: [] },
        repoFilesLoading: null,
      }));
      return [];
    }
  },

  loadModel: async (model) => {
    await api(`/api/models/${model.runtime}/${encodeURIComponent(model.id)}/load`, { method: 'POST' });
    await get().fetchModels(model.modality);
  },

  unloadModel: async (model) => {
    await api(`/api/models/${model.runtime}/${encodeURIComponent(model.id)}/unload`, { method: 'POST' });
    await get().fetchModels(model.modality);
  },
}));
