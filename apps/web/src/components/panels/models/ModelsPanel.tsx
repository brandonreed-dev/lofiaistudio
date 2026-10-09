import { EmptyState, PageHeader } from '@/components/ui/feedback';
import {
  applyModelStatusEvent,
  modelKeys,
  useAllModels,
  useUnloadModel,
} from '@/lib/queries/models';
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

function statusChipClass(status: string): string {
  if (status === 'completed') return 'green';
  if (status === 'error') return 'red';
  if (status === 'downloading' || status === 'queued' || status === 'loading') return 'blue';
  return '';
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

  const allModels = useMemo(
    () => [...models.text, ...models.image, ...models.audio, ...models.video],
    [models],
  );

  return (
    <div className="orch-view">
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

  const stats = useMemo(() => ({
    total: allModels.length,
    text: allModels.filter((m) => m.modality === 'text').length,
    image: allModels.filter((m) => m.modality === 'image').length,
    audio: allModels.filter((m) => m.modality === 'audio').length,
    video: allModels.filter((m) => m.modality === 'video').length,
    loaded: allModels.filter((m) => m.status === 'loaded').length,
  }), [allModels]);

  const activeDownloadCount = downloads.filter(
    (job) => ['queued', 'downloading', 'paused'].includes(job.status)
  ).length;

  // Selecting a model in the panel also makes it the active model for the
  // rest of the app (chat's `selectedModel.text` etc.). Without this, the
  // panel had zero effect on what other panels used.
  const handleSelectModel = useCallback((model: Model) => {
    const next = selectedModel?.id === model.id && selectedModel?.runtime === model.runtime ? null : model;
    setSelectedModel(next);
    setPanelError(null);
    if (next) {
      setAppModel(next.modality, next.id);
    }
  }, [selectedModel, setAppModel]);

  /**
   * Deletes a Studio-managed model from disk. There is deliberately no Load
   * button next to it — runtimes load weights on first use — but a loaded model
   * holds its file handle open, so deleting is only offered once it is unloaded.
   */
  const handleDeleteModel = useCallback(async (model: Model) => {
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
  }, [deleteLocalModel, dialog, queryClient, setAppModel]);

  const handleUnloadModel = useCallback(async (model: Model) => {
    setPanelError(null);
    try {
      await unloadModel.mutateAsync(model);
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'Failed to unload model');
    }
  }, [unloadModel]);

  return (
    <div className="orch-card">
      <div className="orch-card-header">
        <div className="orch-card-title">Models</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{stats.total} total · {stats.loaded} loaded</span>
          <div className="orch-segmented">
            {TABS.map((entry) => (
              <button
                key={entry.id}
                className={tab === entry.id ? 'active' : ''}
                onClick={() => setTab(entry.id)}
              >
                {entry.label}
                {entry.id === 'downloads' && activeDownloadCount > 0 && (
                  <span className="badge">{activeDownloadCount}</span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
      {tab === 'installed' && (
        <>
      <div className="orch-filter" style={{ padding: '8px 16px', borderBottom: '1px solid var(--border-c)', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input className="orch-input" placeholder="Search models..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ flex: 1, minWidth: 120 }} />
        <select className="orch-select" value={modalityFilter} onChange={(e) => setModalityFilter(e.target.value)} style={{ width: 100 }}>
          {modalities.map((m) => <option key={m} value={m}>{m === 'all' ? 'All' : m}</option>)}
        </select>
        <select className="orch-select" value={runtimeFilter} onChange={(e) => setRuntimeFilter(e.target.value)} style={{ width: 120 }}>
          {runtimes.map((r) => <option key={r} value={r}>{r === 'all' ? 'All runtimes' : r}</option>)}
        </select>
        <select className="orch-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ width: 100 }}>
          <option value="all">All status</option>
          <option value="loaded">Loaded</option>
          <option value="loading">Loading</option>
          <option value="unloaded">Unloaded</option>
          <option value="error">Error</option>
        </select>
      </div>
      <div className="orch-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10, padding: 12 }}>
        {filtered.map((model) => (
          <div
            className="orch-model"
            key={`${model.runtime}:${model.id}`}
            onClick={() => handleSelectModel(model)}
            style={{ cursor: 'pointer', border: selectedModel?.id === model.id && selectedModel?.runtime === model.runtime ? '1px solid var(--accent)' : undefined }}
          >
            <div className="orch-model-head">
              <div className="orch-model-logo">{model.modality[0].toUpperCase()}</div>
              <div className="orch-model-meta">
                <div className="orch-model-name">{model.name}</div>
                <div className="orch-model-author">
                  {model.runtime}
                  {BUILTIN_RUNTIMES.has(model.runtime) ? ' · Built-in' : ''}
                </div>
              </div>
            </div>
            <div className="orch-model-desc">
              {model.modality} model {model.status === 'loaded' ? 'ready for local inference' : 'available from runtime'}
            </div>
            <div className="orch-model-stats">
              <span className={`orch-chip ${model.status === 'loaded' ? 'green' : model.status === 'error' ? 'red' : model.status === 'loading' ? 'blue' : ''}`}>{model.status}</span>
              <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{model.id}</span>
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div style={{ gridColumn: '1 / -1' }}>
            <EmptyState title="No models match your filters." />
          </div>
        )}
      </div>
      {selectedModel && (
        <div className="orch-card" style={{ margin: '0 12px 12px', border: '1px solid var(--border-c)' }}>
          <div className="orch-card-header">
            <div className="orch-card-title">{selectedModel.name}</div>
            <button className="orch-icon-btn" onClick={() => setSelectedModel(null)}>✕</button>
          </div>
          <div className="orch-card-body" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
            <div><strong>ID:</strong> {selectedModel.id}</div>
            <div><strong>Runtime:</strong> {selectedModel.runtime}</div>
            <div><strong>Modality:</strong> {selectedModel.modality}</div>
            <div><strong>Status:</strong> <span className={`orch-chip ${selectedModel.status === 'loaded' ? 'green' : selectedModel.status === 'error' ? 'red' : selectedModel.status === 'loading' ? 'blue' : ''}`}>{selectedModel.status}</span></div>
            {('contextLength' in selectedModel) && Boolean(selectedModel.contextLength) && (
              <div><strong>Context:</strong> {Number(selectedModel.contextLength).toLocaleString()} tokens</div>
            )}
            {Boolean(selectedModel.metadata?.fileSize) && <div><strong>Size:</strong> {String(selectedModel.metadata?.fileSize)}</div>}
            {Boolean(selectedModel.metadata?.quantization) && <div><strong>Quantization:</strong> {String(selectedModel.metadata?.quantization)}</div>}
            {Boolean(selectedModel.metadata?.family) && <div><strong>Family:</strong> {String(selectedModel.metadata?.family)}</div>}
            {selectedModel.source && <div><strong>Source:</strong> {selectedModel.source}</div>}
          </div>
          <div style={{ display: 'flex', gap: 8, padding: '0 16px 14px' }}>
            {selectedModel.status === 'loading' && (
              <button className="orch-btn primary sm" disabled>
                <RefreshCw size={14} className="spin" /> Loading…
              </button>
            )}
            {selectedModel.status === 'loaded' && (
              <button className="orch-btn ghost sm" onClick={() => void handleUnloadModel(selectedModel)}>
                <Pause size={14} /> Unload
              </button>
            )}
            {/* Only Studio-managed weights live in ~/.lofiaistudio/models/, so
                only those can be deleted from here. Ollama, Unsloth and the
                other third-party runtimes own their own model stores. */}
            {isStudioManagedModel(selectedModel) && (
              <button
                className="orch-btn sm"
                style={{ color: 'var(--red, #e74c3c)' }}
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
              <span style={{ fontSize: 12, color: 'var(--red, #e74c3c)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {panelError}
              </span>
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
  const {
    catalog, catalogLoading, catalogError, searchCatalog,
    repoFiles, repoFilesLoading, fetchRepoFiles,
  } = useModelStore();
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
          })
        )
      );
      const failed = results.filter(
        (result): result is PromiseRejectedResult => result.status === 'rejected'
      );
      if (failed.length === 0) {
        pushToast(`Queued ${results.length} file(s) from ${repo.repoId}`);
        return;
      }
      const reason = failed[0].reason instanceof Error ? failed[0].reason.message : String(failed[0].reason);
      pushToast(
        `Queued ${results.length - failed.length} of ${results.length} files — ${failed.length} failed: ${reason}`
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
      <div className="orch-filter" style={{ padding: '8px 16px', borderBottom: '1px solid var(--border-c)', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input
          className="orch-input"
          placeholder={modality === 'audio' ? 'Search HuggingFace (ONNX)…' : 'Search HuggingFace (GGUF)…'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          style={{ flex: 1, minWidth: 160 }}
        />
        <select className="orch-select" value={modality} onChange={(e) => setModality(e.target.value as 'all' | Modality)} style={{ width: 110 }}>
          <option value="all">All</option>
          <option value="text">Text</option>
          <option value="image">Image</option>
          <option value="audio">Audio</option>
          <option value="video">Video</option>
        </select>
        <button className="orch-btn primary sm" onClick={handleSearch} disabled={catalogLoading}>
          <Search size={14} /> {catalogLoading ? 'Searching…' : 'Search'}
        </button>
      </div>

      <div style={{ padding: '8px 16px', borderBottom: '1px solid var(--border-c)', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, color: 'var(--text-3)' }}>
        <span>Ollama registry:</span>
        <input
          className="orch-input"
          placeholder="e.g. llama3.2:1b"
          value={ollamaTag}
          onChange={(e) => setOllamaTag(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void handleOllamaPull()}
          style={{ width: 180 }}
        />
        <button className="orch-btn ghost xs" onClick={() => void handleOllamaPull()} disabled={ollamaPulling || !ollamaTag.trim()}>
          {ollamaPulling ? 'Pulling…' : 'Pull'}
        </button>
        <span>Models are managed by Ollama and need the Ollama runtime.</span>
      </div>

      {catalogError && (
        <div style={{ padding: 16, fontSize: 13, color: 'var(--red)' }}>{catalogError}</div>
      )}

      {/* 4 cards per row (`orch-grid-4` collapses to 2 / 1 on narrower viewports). */}
      <div className="orch-grid orch-grid-4" style={{ gap: 10, padding: 12 }}>
        {catalog.map((repo) => (
          <div className="orch-model" key={repo.repoId} style={{ cursor: 'default' }}>
            <div className="orch-model-head">
              <div className="orch-model-logo">{repo.modality[0].toUpperCase()}</div>
              <div className="orch-model-meta">
                <div className="orch-model-name">{repo.name}</div>
                <div className="orch-model-author">{repo.author || 'huggingface'}</div>
              </div>
            </div>
            <div className="orch-model-stats" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <span className="orch-chip">{repo.modality}</span>
              {/* Audio catalogs are searched by pipeline tag, so show which
                  speech direction a repo serves (transcription vs synthesis). */}
              {repo.pipelineTag === 'automatic-speech-recognition' && (
                <span className="orch-chip">speech-to-text</span>
              )}
              {repo.pipelineTag === 'text-to-speech' && (
                <span className="orch-chip">text-to-speech</span>
              )}
              {repo.license && <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{repo.license}</span>}
              {typeof repo.downloads === 'number' && (
                <span style={{ fontSize: 11, color: 'var(--text-3)' }}>↓ {repo.downloads.toLocaleString()}</span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, padding: '8px 12px 12px', flexWrap: 'wrap' }}>
              <button className="orch-btn ghost xs" onClick={() => toggleRepo(repo)}>
                <Download size={13} /> {expanded === filesKey(repo) ? 'Hide files' : 'Browse files'}
              </button>
              <button
                className="orch-btn primary xs"
                disabled={bulkStarting === repo.repoId}
                title={`Queue every file in ${repo.repoId}`}
                onClick={() => void handleDownloadAll(repo)}
              >
                <DownloadCloud size={13} /> Download all
              </button>
              <a
                className="orch-btn ghost xs"
                href={`http://huggingface.co/${repo.repoId}`}
                target="_blank"
                rel="noreferrer"
                style={{ textDecoration: 'none' }}
              >
                Open on HF
              </a>
            </div>
            {expanded === filesKey(repo) && (
              <div style={{ borderTop: '1px solid var(--border-c)', maxHeight: 260, overflowY: 'auto' }}>
                {repoFilesLoading === filesKey(repo) && (
                  <div style={{ padding: 12, fontSize: 12, color: 'var(--text-2)' }}>Loading files…</div>
                )}
                {filesFor(repo).length === 0 && repoFilesLoading !== filesKey(repo) && (
                  <div style={{ padding: 12, fontSize: 12, color: 'var(--text-2)' }}>
                    {repo.modality === 'audio' ? 'No ONNX files found.' : 'No GGUF files found.'}
                  </div>
                )}
                {filesFor(repo).map((file) => (
                  <div
                    key={file.path}
                    style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderBottom: '1px solid var(--border-c)' }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.fileName}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
                        {formatBytes(file.size)}{file.quantization ? ` · ${file.quantization}` : ''}
                      </div>
                    </div>
                    <button
                      className="orch-btn primary xs"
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
          <div style={{ gridColumn: '1 / -1' }}>
            <EmptyState title="Search the catalog to discover models." subtitle="Enter a query above and press Search." />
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
    <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
      {ordered.map((job) => {
        const pct = percentOf(job);
        const isActive = ['queued', 'downloading', 'paused'].includes(job.status);
        return (
          <div key={job.id} className="orch-card" style={{ border: '1px solid var(--border-c)', padding: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <strong style={{ fontSize: 13, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {job.fileName}
              </strong>
              <span className={`orch-chip ${statusChipClass(job.status)}`}>{job.status}</span>
              {job.source === 'ollama-registry' && <span className="orch-chip">ollama</span>}
              <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
                {formatBytes(job.bytesDone)} / {formatBytes(job.bytesTotal)}
                {job.status === 'downloading' && ` · ${formatSpeed(job.speedBps)}`}
              </span>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: 'rgba(255,255,255,0.08)', overflow: 'hidden', marginBottom: 8 }}>
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  background: job.status === 'error' ? 'var(--red)' : 'var(--accent)',
                  transition: 'width 300ms ease',
                }}
              />
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 11, color: 'var(--text-3)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {job.error ?? job.repoId}
              </span>
              {job.status === 'downloading' && (
                <button className="orch-btn ghost xs" onClick={() => void pauseDownload.mutate(job.id)}><Pause size={12} /> Pause</button>
              )}
              {job.status === 'paused' && (
                <button className="orch-btn primary xs" onClick={() => void resumeDownload.mutate(job.id)}><Play size={12} /> Resume</button>
              )}
              {isActive && (
                <button className="orch-btn ghost xs" onClick={() => void cancelDownload.mutate(job.id)}><X size={12} /> Cancel</button>
              )}
              {job.status === 'completed' && (
                <button
                  className="orch-btn ghost xs"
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
        <EmptyState
          title="No downloads yet."
          subtitle="Browse the Catalog tab and pick a model to download."
        />
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-3)', padding: '4px 2px' }}>
        <HardDrive size={12} /> Downloads are stored under ~/.lofiaistudio/models/&lt;modality&gt;/ and survive server restarts (partial downloads resume).
      </div>
    </div>
  );
}

