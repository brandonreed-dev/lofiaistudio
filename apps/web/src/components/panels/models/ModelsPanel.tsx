import { EmptyState, PageHeader } from '@/components/ui/feedback';
import { applyModelStatusEvent, modelKeys, useAllModels, useUnloadModel } from '@/lib/queries/models';
import { queryClient } from '@/lib/queryClient';
import { useAppDialog } from '@/components/ui/dialog';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, DownloadCloud, HardDrive, Pause, Play, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { useModelStore, repoFilesKey } from '@/stores';
import {
  initDownloadEvents,
  useCancelDownload,
  useDeleteLocalModel,
  useDownloads,
  usePauseDownload,
  useResumeDownload,
  useStartDownload,
} from '@/lib/queries/downloads';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { CatalogFile, CatalogModel, Model, ModelDownloadJob, Modality } from '@lofiaistudio/shared';

type PanelTab = 'installed' | 'catalog' | 'downloads';

const TABS: Array<{ id: PanelTab; label: string }> = [
  { id: 'installed', label: 'Installed' },
  { id: 'catalog', label: 'Catalog' },
  { id: 'downloads', label: 'Downloads' },
];

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'kB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatSpeed(bps: number): string {
  return bps > 0 ? `${formatBytes(bps)}/s` : '—';
}

function percentOf(job: ModelDownloadJob): number {
  if (job.bytesTotal > 0) return Math.min(100, (job.bytesDone / job.bytesTotal) * 100);
  return Math.min(100, job.progressPercent ?? 0);
}

const CHIP = 'inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold';
const CHIP_BLUE = `${CHIP} border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]`;
const CHIP_GREEN = `${CHIP} border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]`;
const CHIP_RED = `${CHIP} border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]`;
const CHIP_NEUTRAL = `${CHIP} border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]`;

function statusChipClass(status: string): string {
  if (status === 'completed') return 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]';
  if (status === 'error') return 'border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]';
  if (status === 'downloading' || status === 'queued' || status === 'loading')
    return 'border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]';
  return 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]';
}

/** Runtimes compiled into the app — no external service needed. */
const BUILTIN_RUNTIMES = new Set(['llama-cpp', 'transformers']);

/**
 * True when Studio owns the model's weights on disk
 * (`~/.lofiaistudio/models/<modality>/`), i.e. when this panel may delete them.
 * Third-party runtimes (Ollama, Unsloth, ComfyUI…) manage their own stores, so
 * their models are never deleted from here.
 */
function isStudioManagedModel(model: Model): boolean {
  return BUILTIN_RUNTIMES.has(model.runtime);
}

export function ModelsPanel() {
  const models = useAllModels();

  const allModels = useMemo(() => [...models.text, ...models.image, ...models.audio, ...models.video], [models]);

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <PageHeader title="Models" subtitle="Available AI models across runtimes" />
      <ModelsPanelContent allModels={allModels} />
    </div>
  );
}

function ModelsPanelContent({ allModels }: { allModels: Model[] }) {
  const unloadModel = useUnloadModel();
  const [tab, setTab] = useState<PanelTab>('installed');
  const [search, setSearch] = useState('');
  const [modalityFilter, setModalityFilter] = useState<string>('all');
  const [runtimeFilter, setRuntimeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedModel, setSelectedModel] = useState<Model | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const { setSelectedModel: setAppModel } = useModelStore();
  const { data: downloads = [] } = useDownloads();
  const deleteLocalModel = useDeleteLocalModel();
  const dialog = useAppDialog();

  useEffect(() => {
    // The list itself comes from `useDownloads`; this only wires the live updates.
    initDownloadEvents({ onModelStatus: applyModelStatusEvent });
  }, []);

  const modalities = useMemo(() => ['all', ...new Set(allModels.map((m) => m.modality))], [allModels]);
  const runtimes = useMemo(() => ['all', ...new Set(allModels.map((m) => m.runtime))], [allModels]);

  const filtered = useMemo(() => {
    let list = allModels;
    const q = search.toLowerCase();
    if (q) list = list.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q));
    if (modalityFilter !== 'all') list = list.filter((m) => m.modality === modalityFilter);
    if (runtimeFilter !== 'all') list = list.filter((m) => m.runtime === runtimeFilter);
    if (statusFilter !== 'all') list = list.filter((m) => m.status === statusFilter);
    return list;
  }, [allModels, search, modalityFilter, runtimeFilter, statusFilter]);

  const stats = useMemo(
    () => ({
      total: allModels.length,
      text: allModels.filter((m) => m.modality === 'text').length,
      image: allModels.filter((m) => m.modality === 'image').length,
      audio: allModels.filter((m) => m.modality === 'audio').length,
      video: allModels.filter((m) => m.modality === 'video').length,
      loaded: allModels.filter((m) => m.status === 'loaded').length,
    }),
    [allModels],
  );

  const activeDownloadCount = downloads.filter((job) =>
    ['queued', 'downloading', 'paused'].includes(job.status),
  ).length;

  // Selecting a model in the panel also makes it the active model for the
  // rest of the app (chat's `selectedModel.text` etc.). Without this, the
  // panel had zero effect on what other panels used.
  const handleSelectModel = useCallback(
    (model: Model) => {
      const next = selectedModel?.id === model.id && selectedModel?.runtime === model.runtime ? null : model;
      setSelectedModel(next);
      setPanelError(null);
      if (next) {
        setAppModel(next.modality, next.id);
      }
    },
    [selectedModel, setAppModel],
  );

  /**
   * Deletes a Studio-managed model from disk. There is deliberately no Load
   * button next to it — runtimes load weights on first use — but a loaded model
   * holds its file handle open, so deleting is only offered once it is unloaded.
   */
  const handleDeleteModel = useCallback(
    async (model: Model) => {
      setPanelError(null);
      if (!isStudioManagedModel(model)) return;
      const confirmed = await dialog.confirm({
        title: 'Delete model',
        message: `Delete "${model.name}" from local storage?\n\nThis removes the weights from ~/.lofiaistudio/models/${model.modality}/ and cannot be undone.`,
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await deleteLocalModel.mutateAsync({ modality: model.modality, fileName: model.id });
        // Clear the app-wide selection so the refetch below auto-selects a model
        // that still exists instead of chat pointing at deleted weights.
        setAppModel(model.modality, null);
        setSelectedModel(null);
        await queryClient.invalidateQueries({ queryKey: modelKeys.forModality(model.modality) });
      } catch (error) {
        setPanelError(error instanceof Error ? error.message : 'Failed to delete model');
      }
    },
    [deleteLocalModel, dialog, queryClient, setAppModel],
  );

  const handleUnloadModel = useCallback(
    async (model: Model) => {
      setPanelError(null);
      try {
        await unloadModel.mutateAsync(model);
      } catch (error) {
        setPanelError(error instanceof Error ? error.message : 'Failed to unload model');
      }
    },
    [unloadModel],
  );

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
          Models
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-[var(--text-2)]">
            {stats.total} total · {stats.loaded} loaded
          </span>
          <div className="inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
            {TABS.map((entry) => (
              <button
                key={entry.id}
                className={`cursor-pointer rounded border-0 px-3 py-[5px] text-[12.5px] font-medium transition-colors ${tab === entry.id ? 'bg-[var(--bg-4)] text-[var(--text-0)]' : 'text-[var(--text-2)]'}`}
                onClick={() => setTab(entry.id)}
              >
                {entry.label}
                {entry.id === 'downloads' && activeDownloadCount > 0 && (
                  <span className="ml-1 rounded-[10px] bg-[var(--bg-3)] px-1.5 py-0.5 text-[10px] font-bold">
                    {activeDownloadCount}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
      {tab === 'installed' && (
        <>
          <div className="flex flex-wrap gap-2 border-b border-[var(--border-c)] px-4 py-2">
            <input
              placeholder="Search models..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors min-w-[120px] flex-1"
            />
            <select
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors w-[100px]"
              value={modalityFilter}
              onChange={(e) => setModalityFilter(e.target.value)}
            >
              {modalities.map((m) => (
                <option key={m} value={m}>
                  {m === 'all' ? 'All' : m}
                </option>
              ))}
            </select>
            <select
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors w-[120px]"
              value={runtimeFilter}
              onChange={(e) => setRuntimeFilter(e.target.value)}
            >
              {runtimes.map((r) => (
                <option key={r} value={r}>
                  {r === 'all' ? 'All runtimes' : r}
                </option>
              ))}
            </select>
            <select
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors w-[100px]"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All status</option>
              <option value="loaded">Loaded</option>
              <option value="loading">Loading</option>
              <option value="unloaded">Unloaded</option>
              <option value="error">Error</option>
            </select>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-2.5 p-3">
            {filtered.map((model) => (
              <div
                className={`flex flex-col gap-2.5 rounded-[10px] border bg-[var(--bg-1)] p-3.5 transition-colors hover:border-[var(--accent)] cursor-pointer ${selectedModel?.id === model.id && selectedModel?.runtime === model.runtime ? 'border-[var(--accent)]' : 'border-[var(--border-c)]'}`}
                key={`${model.runtime}:${model.id}`}
                onClick={() => handleSelectModel(model)}
              >
                <div className="flex items-start gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] font-bold text-white">
                    {(model.modality[0] ?? '').toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold">{model.name}</div>
                    <div className="text-[11.5px] text-[var(--text-2)]">
                      {model.runtime}
                      {BUILTIN_RUNTIMES.has(model.runtime) ? ' · Built-in' : ''}
                    </div>
                  </div>
                </div>
                <div className="min-h-9 text-[12.5px] leading-[1.45] text-[var(--text-1)]">
                  {model.modality} model{' '}
                  {model.status === 'loaded' ? 'ready for local inference' : 'available from runtime'}
                </div>
                <div className="flex gap-3 border-t border-[var(--border-c)] pt-2.5 text-[11.5px] text-[var(--text-2)] [&>span]:flex [&>span]:items-center [&>span]:gap-1">
                  <span
                    className={`${CHIP} ${model.status === 'loaded' ? CHIP_GREEN : model.status === 'error' ? CHIP_RED : model.status === 'loading' ? CHIP_BLUE : CHIP_NEUTRAL}`}
                  >
                    {model.status}
                  </span>
                  <span className="text-[11px] text-[var(--text-3)]">{model.id}</span>
                </div>
              </div>
            ))}
            {filtered.length === 0 && (
              <div className="col-span-full">
                <EmptyState title="No models match your filters." />
              </div>
            )}
          </div>
          {selectedModel && (
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors mx-3 mb-3">
              <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                  {selectedModel.name}
                </div>
                <button
                  className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  onClick={() => setSelectedModel(null)}
                >
                  ✕
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 p-4 text-[13px]">
                <div>
                  <strong>ID:</strong> {selectedModel.id}
                </div>
                <div>
                  <strong>Runtime:</strong> {selectedModel.runtime}
                </div>
                <div>
                  <strong>Modality:</strong> {selectedModel.modality}
                </div>
                <div>
                  <strong>Status:</strong>{' '}
                  <span
                    className={`${CHIP} ${selectedModel.status === 'loaded' ? CHIP_GREEN : selectedModel.status === 'error' ? CHIP_RED : selectedModel.status === 'loading' ? CHIP_BLUE : CHIP_NEUTRAL}`}
                  >
                    {selectedModel.status}
                  </span>
                </div>
                {'contextLength' in selectedModel && Boolean(selectedModel.contextLength) && (
                  <div>
                    <strong>Context:</strong> {Number(selectedModel.contextLength).toLocaleString()} tokens
                  </div>
                )}
                {Boolean(selectedModel.metadata?.fileSize) && (
                  <div>
                    <strong>Size:</strong> {String(selectedModel.metadata?.fileSize)}
                  </div>
                )}
                {Boolean(selectedModel.metadata?.quantization) && (
                  <div>
                    <strong>Quantization:</strong> {String(selectedModel.metadata?.quantization)}
                  </div>
                )}
                {Boolean(selectedModel.metadata?.family) && (
                  <div>
                    <strong>Family:</strong> {String(selectedModel.metadata?.family)}
                  </div>
                )}
                {selectedModel.source && (
                  <div>
                    <strong>Source:</strong> {selectedModel.source}
                  </div>
                )}
              </div>
              <div className="flex gap-2 px-4 pb-3.5">
                {selectedModel.status === 'loading' && (
                  <button
                    className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                    disabled
                  >
                    <RefreshCw size={14} className="spin" /> Loading…
                  </button>
                )}
                {selectedModel.status === 'loaded' && (
                  <button
                    className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                    onClick={() => void handleUnloadModel(selectedModel)}
                  >
                    <Pause size={14} /> Unload
                  </button>
                )}
                {/* Only Studio-managed weights live in ~/.lofiaistudio/models/, so
                only those can be deleted from here. Ollama, Unsloth and the
                other third-party runtimes own their own model stores. */}
                {isStudioManagedModel(selectedModel) && (
                  <button
                    className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors text-[var(--red,#e74c3c)]"
                    disabled={selectedModel.status === 'loaded' || selectedModel.status === 'loading'}
                    title={
                      selectedModel.status === 'loaded'
                        ? 'Unload the model before deleting it'
                        : `Delete ${selectedModel.name} from local storage`
                    }
                    onClick={() => void handleDeleteModel(selectedModel)}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                )}
                {panelError && (
                  <span className="min-w-0 flex-1 truncate text-xs text-[var(--red,#e74c3c)]">{panelError}</span>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'catalog' && <CatalogTab />}
      {tab === 'downloads' && <DownloadsTab />}
      {dialog.dialog}
    </div>
  );
}

// ============================================
// Catalog tab — search & download from HuggingFace
// ============================================

function CatalogTab() {
  const { catalog, catalogLoading, catalogError, searchCatalog, repoFiles, repoFilesLoading, fetchRepoFiles } =
    useModelStore();
  const startDownload = useStartDownload();
  const [query, setQuery] = useState('qwen');
  const [modality, setModality] = useState<'all' | Modality>('all');
  /** Cache key of the repo whose file list is expanded (see `repoFilesKey`). */
  const [expanded, setExpanded] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  /** Repo id whose "Download all" is running (list fetch → confirm → queue). */
  const [bulkStarting, setBulkStarting] = useState<string | null>(null);
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const dialog = useAppDialog();
  const [ollamaTag, setOllamaTag] = useState('');
  const [ollamaPulling, setOllamaPulling] = useState(false);

  const handleSearch = () => {
    void searchCatalog(query, modality);
  };

  const filesKey = (repo: CatalogModel) => repoFilesKey(repo.modality, repo.repoId);
  const filesFor = (repo: CatalogModel) => repoFiles[filesKey(repo)] ?? [];

  const toggleRepo = (repo: CatalogModel) => {
    const key = filesKey(repo);
    setExpanded((prev) => (prev === key ? null : key));
    // Audio repos ship ONNX/transformers.js assets, so the modality has to be
    // sent along — without it the API filters for GGUF and lists nothing.
    if (!repoFiles[key]) void fetchRepoFiles(repo.repoId, repo.modality);
  };

  const handleDownload = async (repo: { repoId: string; modality: Modality }, file: CatalogFile) => {
    setStarting(file.path);
    try {
      await startDownload.mutateAsync({
        source: 'huggingface',
        repoId: repo.repoId,
        fileId: file.path,
        fileName: file.fileName,
        size: file.size,
        modality: repo.modality,
      });
    } finally {
      setStarting(null);
    }
  };

  /**
   * Queues every file in a repo. Audio (transformers.js) models only load once
   * their config/tokenizer files *and* the ONNX weights are all on disk, so this
   * saves clicking "Get" on each row of a browsed repo. The confirmation spells
   * out the file count and total size — GGUF repos often hold many quantization
   * variants (hundreds of GB), so it must stay an explicit choice.
   */
  const handleDownloadAll = async (repo: CatalogModel) => {
    const key = filesKey(repo);
    setBulkStarting(repo.repoId);
    try {
      // Reuse the browsed list when there is one, otherwise ask the API (the
      // server decides which assets a modality has: GGUF vs ONNX).
      const files = repoFiles[key] ?? (await fetchRepoFiles(repo.repoId, repo.modality));
      if (files.length === 0) {
        pushToast(`No downloadable files found in ${repo.repoId}`);
        return;
      }
      const totalBytes = files.reduce((sum, file) => sum + (file.size || 0), 0);
      const confirmed = await dialog.confirm({
        title: 'Download all files',
        message:
          `Queue all ${files.length} file(s) from ${repo.repoId}?` +
          (totalBytes > 0 ? `\n\nTotal size: ${formatBytes(totalBytes)}.` : ''),
        confirmLabel: 'Download all',
      });
      if (!confirmed) return;

      // One job per file (the server runs a couple at a time); per-file rows
      // then show up in the Downloads tab with their own progress.
      const results = await Promise.allSettled(
        files.map((file) =>
          startDownload.mutate({
            source: 'huggingface',
            repoId: repo.repoId,
            fileId: file.path,
            fileName: file.fileName,
            size: file.size,
            modality: repo.modality,
          }),
        ),
      );
      const failed = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
      if (failed.length === 0) {
        pushToast(`Queued ${results.length} file(s) from ${repo.repoId}`);
        return;
      }
      // `failed.length === 0` returned above, so the first entry always exists.
      const firstFailure = failed[0]!;
      const reason = firstFailure.reason instanceof Error ? firstFailure.reason.message : String(firstFailure.reason);
      pushToast(
        `Queued ${results.length - failed.length} of ${results.length} files — ${failed.length} failed: ${reason}`,
      );
    } finally {
      setBulkStarting(null);
    }
  };

  const handleOllamaPull = async () => {
    const tag = ollamaTag.trim();
    if (!tag) return;
    setOllamaPulling(true);
    try {
      await startDownload.mutateAsync({
        source: 'ollama-registry',
        repoId: tag,
        fileId: tag,
        fileName: tag,
        modality: 'text',
      });
      setOllamaTag('');
    } finally {
      setOllamaPulling(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap gap-2 border-b border-[var(--border-c)] px-4 py-2">
        <input
          placeholder={modality === 'audio' ? 'Search HuggingFace (ONNX)…' : 'Search HuggingFace (GGUF)…'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors min-w-40 flex-1"
        />
        <select
          className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors w-[110px]"
          value={modality}
          onChange={(e) => setModality(e.target.value as 'all' | Modality)}
        >
          <option value="all">All</option>
          <option value="text">Text</option>
          <option value="image">Image</option>
          <option value="audio">Audio</option>
          <option value="video">Video</option>
        </select>
        <button
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          onClick={handleSearch}
          disabled={catalogLoading}
        >
          <Search size={14} /> {catalogLoading ? 'Searching…' : 'Search'}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-c)] px-4 py-2 text-xs text-[var(--text-3)]">
        <span>Ollama registry:</span>
        <input
          placeholder="e.g. llama3.2:1b"
          value={ollamaTag}
          onChange={(e) => setOllamaTag(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void handleOllamaPull()}
          className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors w-[180px]"
        />
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={() => void handleOllamaPull()}
          disabled={ollamaPulling || !ollamaTag.trim()}
        >
          {ollamaPulling ? 'Pulling…' : 'Pull'}
        </button>
        <span>Models are managed by Ollama and need the Ollama runtime.</span>
      </div>

      {catalogError && <div className="p-4 text-[13px] text-[var(--red)]">{catalogError}</div>}

      {/* 4 cards per row (collapses to 2 / 1 on narrower viewports). */}
      <div className="grid grid-cols-4 gap-2.5 p-3 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1">
        {catalog.map((repo) => (
          <div
            className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-3.5 transition-colors hover:border-[var(--accent)] cursor-default"
            key={repo.repoId}
          >
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] font-bold text-white">
                {(repo.modality[0] ?? '').toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold">{repo.name}</div>
                <div className="text-[11.5px] text-[var(--text-2)]">{repo.author || 'huggingface'}</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 border-t border-[var(--border-c)] pt-2.5 text-[11.5px] text-[var(--text-2)] [&>span]:flex [&>span]:items-center [&>span]:gap-1">
              <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]">
                {repo.modality}
              </span>
              {/* Audio catalogs are searched by pipeline tag, so show which
                  speech direction a repo serves (transcription vs synthesis). */}
              {repo.pipelineTag === 'automatic-speech-recognition' && (
                <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]">
                  speech-to-text
                </span>
              )}
              {repo.pipelineTag === 'text-to-speech' && (
                <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]">
                  text-to-speech
                </span>
              )}
              {repo.license && <span className="text-[11px] text-[var(--text-3)]">{repo.license}</span>}
              {typeof repo.downloads === 'number' && (
                <span className="text-[11px] text-[var(--text-3)]">↓ {repo.downloads.toLocaleString()}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2 px-3 pb-3 pt-2">
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                onClick={() => toggleRepo(repo)}
              >
                <Download size={13} /> {expanded === filesKey(repo) ? 'Hide files' : 'Browse files'}
              </button>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                disabled={bulkStarting === repo.repoId}
                title={`Queue every file in ${repo.repoId}`}
                onClick={() => void handleDownloadAll(repo)}
              >
                <DownloadCloud size={13} /> Download all
              </button>
              <a
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] no-underline"
                href={`http://huggingface.co/${repo.repoId}`}
                target="_blank"
                rel="noreferrer"
              >
                Open on HF
              </a>
            </div>
            {expanded === filesKey(repo) && (
              <div className="max-h-[260px] overflow-y-auto border-t border-[var(--border-c)]">
                {repoFilesLoading === filesKey(repo) && (
                  <div className="p-3 text-xs text-[var(--text-2)]">Loading files…</div>
                )}
                {filesFor(repo).length === 0 && repoFilesLoading !== filesKey(repo) && (
                  <div className="p-3 text-xs text-[var(--text-2)]">
                    {repo.modality === 'audio' ? 'No ONNX files found.' : 'No GGUF files found.'}
                  </div>
                )}
                {filesFor(repo).map((file) => (
                  <div key={file.path} className="flex items-center gap-2 border-b border-[var(--border-c)] px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs">{file.fileName}</div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {formatBytes(file.size)}
                        {file.quantization ? ` · ${file.quantization}` : ''}
                      </div>
                    </div>
                    <button
                      className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                      disabled={starting === file.path}
                      onClick={() => void handleDownload(repo, file)}
                    >
                      <Download size={12} /> {starting === file.path ? '…' : 'Get'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        {!catalogLoading && catalog.length === 0 && !catalogError && (
          <div className="col-span-full">
            <EmptyState
              title="Search the catalog to discover models."
              subtitle="Enter a query above and press Search."
            />
          </div>
        )}
      </div>
      {dialog.dialog}
    </div>
  );
}

// ============================================
// Downloads tab — live progress (via /ws)
// ============================================

function DownloadsTab() {
  const { data: downloads = [] } = useDownloads();
  const pauseDownload = usePauseDownload();
  const resumeDownload = useResumeDownload();
  const cancelDownload = useCancelDownload();
  const deleteLocalModel = useDeleteLocalModel();
  const ordered = [...downloads].sort((a, b) => {
    const active = (job: ModelDownloadJob) => (['queued', 'downloading', 'paused'].includes(job.status) ? 0 : 1);
    return active(a) - active(b) || (a.updatedAt < b.updatedAt ? 1 : -1);
  });

  return (
    <div className="flex flex-col gap-2.5 p-3">
      {ordered.map((job) => {
        const pct = percentOf(job);
        const isActive = ['queued', 'downloading', 'paused'].includes(job.status);
        return (
          <div
            key={job.id}
            className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-3"
          >
            <div className="mb-2 flex items-center gap-2.5">
              <strong className="min-w-0 flex-1 truncate text-[13px]">{job.fileName}</strong>
              <span className={`${CHIP} ${statusChipClass(job.status)}`}>{job.status}</span>
              {job.source === 'ollama-registry' && (
                <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]">
                  ollama
                </span>
              )}
              <span className="text-[11px] text-[var(--text-3)]">
                {formatBytes(job.bytesDone)} / {formatBytes(job.bytesTotal)}
                {job.status === 'downloading' && ` · ${formatSpeed(job.speedBps)}`}
              </span>
            </div>
            <div className="mb-2 h-1.5 overflow-hidden rounded-[3px] bg-[rgba(255,255,255,0.08)]">
              <div
                className={`h-full transition-[width] duration-300 ${job.status === 'error' ? 'bg-[var(--red)]' : 'bg-[var(--accent)]'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--text-3)]">
                {job.error ?? job.repoId}
              </span>
              {job.status === 'downloading' && (
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  onClick={() => void pauseDownload.mutate(job.id)}
                >
                  <Pause size={12} /> Pause
                </button>
              )}
              {job.status === 'paused' && (
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                  onClick={() => void resumeDownload.mutate(job.id)}
                >
                  <Play size={12} /> Resume
                </button>
              )}
              {isActive && (
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  onClick={() => void cancelDownload.mutate(job.id)}
                >
                  <X size={12} /> Cancel
                </button>
              )}
              {job.status === 'completed' && (
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  onClick={() => void deleteLocalModel.mutate({ modality: job.modality, fileName: job.fileName })}
                  title={`Delete ${job.fileName}`}
                >
                  <Trash2 size={12} /> Delete
                </button>
              )}
            </div>
          </div>
        );
      })}
      {ordered.length === 0 && (
        <EmptyState title="No downloads yet." subtitle="Browse the Catalog tab and pick a model to download." />
      )}
      <div className="flex items-center gap-1.5 px-0.5 py-1 text-[11px] text-[var(--text-3)]">
        <HardDrive size={12} /> Downloads are stored under ~/.lofiaistudio/models/&lt;modality&gt;/ and survive server
        restarts (partial downloads resume).
      </div>
    </div>
  );
}
