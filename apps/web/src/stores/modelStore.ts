import { create } from 'zustand';
import type { Modality, Model, CatalogModel, CatalogFile, ModelDownloadJob, StartDownloadRequest } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

interface ModelState {
  models: Record<Modality, Model[]>;
  setModels: (modality: Modality, models: Model[]) => void;
  selectedModel: Record<Modality, string | null>;
  setSelectedModel: (modality: Modality, modelId: string | null) => void;
  isLoading: boolean;
  setIsLoading: (loading: boolean) => void;

  fetchModels: (modality: Modality) => Promise<void>;

  // Model catalog (HuggingFace) + downloads
  catalog: CatalogModel[];
  catalogLoading: boolean;
  catalogError: string | null;
  repoFiles: Record<string, CatalogFile[]>;
  repoFilesLoading: string | null;
  downloads: ModelDownloadJob[];
  downloadsLoading: boolean;

  searchCatalog: (query: string, modality?: Modality | 'all') => Promise<void>;
  fetchRepoFiles: (repoId: string) => Promise<void>;
  fetchDownloads: () => Promise<void>;
  startDownload: (request: StartDownloadRequest) => Promise<void>;
  pauseDownload: (id: string) => Promise<void>;
  resumeDownload: (id: string) => Promise<void>;
  cancelDownload: (id: string) => Promise<void>;
  deleteLocalModel: (modality: Modality, fileName: string) => Promise<void>;
  loadModel: (model: Model) => Promise<void>;
  unloadModel: (model: Model) => Promise<void>;
}

function upsertDownload(jobs: ModelDownloadJob[], job: ModelDownloadJob): ModelDownloadJob[] {
  const index = jobs.findIndex((entry) => entry.id === job.id);
  if (index === -1) return [job, ...jobs];
  const next = [...jobs];
  next[index] = job;
  return next;
}

// ============================================
// Download event socket (live progress via /ws)
// ============================================

let downloadSocket: WebSocket | null = null;
let downloadSocketRetry = 0;

/** Opens (once) a WebSocket to /ws and keeps the downloads list in sync. */
export function initDownloadEvents(): void {
  if (typeof window === 'undefined' || downloadSocket) return;
  const connect = () => {
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    downloadSocket = new WebSocket(`${protocol}://${window.location.host}/ws`);
    downloadSocket.onopen = () => {
      downloadSocketRetry = 0;
    };
    downloadSocket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data) as { type?: string; payload?: ModelDownloadJob };
        if (
          (message.type === 'download_progress' || message.type === 'download_complete' || message.type === 'download_error')
          && message.payload
        ) {
          const job = message.payload;
          useModelStore.setState((state) => ({ downloads: upsertDownload(state.downloads, job) }));
        }
      } catch {
        // Ignore non-JSON / unrelated WS traffic.
      }
    };
    downloadSocket.onclose = () => {
      downloadSocket = null;
      downloadSocketRetry = Math.min(downloadSocketRetry + 1, 5);
      setTimeout(connect, 1000 * 2 ** downloadSocketRetry);
    };
  };
  connect();
}

export const useModelStore = create<ModelState>((set, get) => ({
  models: { text: [], image: [], audio: [], video: [], '3d': [] },
  setModels: (modality, models) => set((state) => ({
    models: { ...state.models, [modality]: models },
  })),
  selectedModel: { text: null, image: null, audio: null, video: null, '3d': null },
  setSelectedModel: (modality, modelId) => set((state) => ({
    selectedModel: { ...state.selectedModel, [modality]: modelId },
  })),
  isLoading: false,
  setIsLoading: (loading) => set({ isLoading: loading }),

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
        set((state) => ({
          selectedModel: { ...state.selectedModel, [modality]: models[0].id },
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
  downloads: [],
  downloadsLoading: false,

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

  fetchRepoFiles: async (repoId) => {
    set({ repoFilesLoading: repoId });
    try {
      const files = await api<CatalogFile[]>(`/api/models/repo-files?repoId=${encodeURIComponent(repoId)}`);
      set((state) => ({
        repoFiles: { ...state.repoFiles, [repoId]: files },
        repoFilesLoading: null,
      }));
    } catch {
      set((state) => ({
        repoFiles: { ...state.repoFiles, [repoId]: [] },
        repoFilesLoading: null,
      }));
    }
  },

  fetchDownloads: async () => {
    set({ downloadsLoading: true });
    try {
      const downloads = await api<ModelDownloadJob[]>('/api/models/downloads');
      set({ downloads, downloadsLoading: false });
    } catch {
      set({ downloadsLoading: false });
    }
  },

  startDownload: async (request) => {
    const job = await api<ModelDownloadJob>('/api/models/downloads', {
      method: 'POST',
      body: JSON.stringify(request),
    });
    set((state) => ({ downloads: upsertDownload(state.downloads, job) }));
  },

  pauseDownload: async (id) => {
    await api(`/api/models/downloads/${id}/pause`, { method: 'POST' });
  },

  resumeDownload: async (id) => {
    await api(`/api/models/downloads/${id}/resume`, { method: 'POST' });
  },

  cancelDownload: async (id) => {
    await api(`/api/models/downloads/${id}/cancel`, { method: 'POST' });
  },

  deleteLocalModel: async (modality, fileName) => {
    await api(`/api/models/local/${modality}/${encodeURIComponent(fileName)}`, { method: 'DELETE' });
    await get().fetchDownloads();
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
