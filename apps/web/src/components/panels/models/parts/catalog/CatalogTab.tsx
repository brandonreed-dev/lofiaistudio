import { useState } from 'react';
import type { CatalogFile, CatalogModel, Modality } from '@lofiaistudio/shared';
import { EmptyState, formatBytes } from '@/components/ui/feedback';
import { useAppDialog } from '@/components/ui/dialog';
import { useStartDownload } from '@/lib/queries/downloads';
import { useOrchestrationStore, useModelStore, repoFilesKey } from '@/stores';
import { CatalogRepoCard } from './CatalogRepoCard';
import { CatalogSearchBar } from './CatalogSearchBar';
import { OllamaPullRow } from './OllamaPullRow';

/**
 * The Catalog tab: search HuggingFace, browse a repo's real files, queue
 * downloads.
 *
 * The search/file-list state is the `modelStore` catalog slice (server state the
 * store already caches per repo + modality); only the transient bits — which repo
 * is expanded, which row is starting, the Ollama tag — live here, because exactly
 * one component reads each.
 */
export function CatalogTab() {
  const { catalog, catalogLoading, catalogError, searchCatalog, repoFiles, repoFilesLoading, fetchRepoFiles } =
    useModelStore();
  const startDownload = useStartDownload();
  // Empty by default: a hard-coded "qwen" made every visit look like a search
  // the user had typed, and it filtered the catalogue before they touched it.
  const [query, setQuery] = useState('');
  const [modality, setModality] = useState<'all' | Modality>('all');
  /** Cache key of the repo whose file list is expanded (see `repoFilesKey`). */
  const [expanded, setExpanded] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  /** Repo id whose "Download all" is running (list fetch → confirm → queue). */
  const [bulkStarting, setBulkStarting] = useState<string | null>(null);
  const [ollamaTag, setOllamaTag] = useState('');
  const [ollamaPulling, setOllamaPulling] = useState(false);
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const dialog = useAppDialog();

  const filesKey = (repo: CatalogModel) => repoFilesKey(repo.modality, repo.repoId);
  const filesFor = (repo: CatalogModel) => repoFiles[filesKey(repo)] ?? [];

  const toggleRepo = (repo: CatalogModel) => {
    const key = filesKey(repo);
    setExpanded((prev) => (prev === key ? null : key));
    // Audio repos ship ONNX/transformers.js assets, so the modality has to be
    // sent along — without it the API filters for GGUF and lists nothing.
    if (!repoFiles[key]) void fetchRepoFiles(repo.repoId, repo.modality);
  };

  const handleDownload = async (repo: Pick<CatalogModel, 'repoId' | 'modality'>, file: CatalogFile) => {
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
      // An audio repo with no ONNX weights can never produce a model the built-in
      // engine runs — say so before the user commits, not after nothing appears.
      const missingOnnxWeights =
        repo.modality === 'audio' && !files.some((file) => file.path.toLowerCase().endsWith('.onnx'));
      const confirmed = await dialog.confirm({
        title: 'Download all files',
        message:
          `Queue all ${files.length} file(s) from ${repo.repoId}?` +
          (totalBytes > 0 ? `\n\nTotal size: ${formatBytes(totalBytes)}.` : '') +
          (missingOnnxWeights
            ? '\n\nNote: this repo ships no ONNX weights — you would be downloading config/tokenizer files only, which the built-in audio engine cannot run.'
            : ''),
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
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <CatalogSearchBar
        query={query}
        modality={modality}
        searching={catalogLoading}
        onQuery={setQuery}
        onModality={setModality}
        onSearch={() => void searchCatalog(query, modality)}
      />
      <OllamaPullRow
        value={ollamaTag}
        pulling={ollamaPulling}
        onChange={setOllamaTag}
        onPull={() => void handleOllamaPull()}
      />

      {catalogError && <div className="p-4 text-[13px] text-[var(--red)]">{catalogError}</div>}

      <div className="grid grid-cols-4 gap-2.5 p-3 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1">
        {catalog.map((repo) => (
          <CatalogRepoCard
            key={repo.repoId}
            repo={repo}
            expanded={expanded === filesKey(repo)}
            files={filesFor(repo)}
            filesLoading={repoFilesLoading === filesKey(repo)}
            starting={starting}
            bulkStarting={bulkStarting === repo.repoId}
            onToggle={toggleRepo}
            onDownload={(entry, file) => void handleDownload(entry, file)}
            onDownloadAll={(entry) => void handleDownloadAll(entry)}
          />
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
