import { Download, DownloadCloud } from 'lucide-react';
import type { CatalogFile, CatalogModel } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import { ModelIcon, ModelModalityChip } from '../shared/ModelBadges';

interface CatalogRepoCardProps {
  repo: CatalogModel;
  expanded: boolean;
  files: CatalogFile[];
  filesLoading: boolean;
  /** Path of the file whose single download is in flight, if any. */
  starting: string | null;
  /** True while this repo's "Download all" is running. */
  bulkStarting: boolean;
  onToggle: (repo: CatalogModel) => void;
  onDownload: (repo: CatalogModel, file: CatalogFile) => void;
  onDownloadAll: (repo: CatalogModel) => void;
}

/**
 * One catalog repo: what HuggingFace reported, plus its real file list.
 *
 * The mock shows a synthesized "Q4: fits your RAM" badge per repo. Nothing here
 * knows the machine's RAM, and a repo's per-quantization sizes are not in the
 * search response either, so the card shows only what the API returned — and the
 * sizes become real as soon as the file list is fetched.
 */
export function CatalogRepoCard({
  repo,
  expanded,
  files,
  filesLoading,
  starting,
  bulkStarting,
  onToggle,
  onDownload,
  onDownloadAll,
}: CatalogRepoCardProps) {
  // Audio repos are the only ones the built-in engine runs from ONNX, so a repo
  // with none is a download that cannot produce a usable model there.
  const missingOnnxWeights =
    repo.modality === 'audio' && files.length > 0 && !files.some((file) => file.path.toLowerCase().endsWith('.onnx'));

  return (
    <div className="flex flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-3.5 transition-colors hover:border-[var(--accent)]">
      <div className="flex items-start gap-2.5">
        <ModelIcon modality={repo.modality} size={36} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold">{repo.name}</div>
          <div className="truncate text-[11.5px] text-[var(--text-2)]">{repo.author || 'huggingface'}</div>
        </div>
        <ModelModalityChip modality={repo.modality} />
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--border-c)] pt-2.5 text-[11.5px] text-[var(--text-3)]">
        {repo.pipelineTag === 'automatic-speech-recognition' && <span>speech-to-text</span>}
        {repo.pipelineTag === 'text-to-speech' && <span>text-to-speech</span>}
        {repo.license && <span>{repo.license}</span>}
        {typeof repo.downloads === 'number' && <span>↓ {repo.downloads.toLocaleString()}</span>}
        {repo.quantizations && repo.quantizations.length > 0 && (
          <span title="Quantizations the repo tags itself with">{repo.quantizations.slice(0, 4).join(' · ')}</span>
        )}
      </div>

      <div className="mt-2.5 flex flex-wrap gap-2">
        <button
          type="button"
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={() => onToggle(repo)}
        >
          <Download size={13} /> {expanded ? 'Hide files' : 'Browse files'}
        </button>
        <button
          type="button"
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
          disabled={bulkStarting}
          title={`Queue every file in ${repo.repoId}`}
          onClick={() => onDownloadAll(repo)}
        >
          <DownloadCloud size={13} /> {bulkStarting ? 'Queueing…' : 'Download all'}
        </button>
        <a
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] no-underline transition-colors hover:bg-[var(--bg-3)]"
          href={`http://huggingface.co/${repo.repoId}`}
          target="_blank"
          rel="noreferrer"
        >
          Open on HF
        </a>
      </div>

      {expanded && (
        <div className="mt-2 max-h-[260px] overflow-y-auto border-t border-[var(--border-c)]">
          {filesLoading && <div className="p-3 text-xs text-[var(--text-2)]">Loading files…</div>}
          {!filesLoading && files.length === 0 && (
            <div className="p-3 text-xs text-[var(--text-2)]">
              {repo.modality === 'audio' ? 'No ONNX files found.' : 'No GGUF files found.'}
            </div>
          )}
          {missingOnnxWeights && (
            <div className="border-b border-[var(--border-c)] bg-[rgba(245,158,11,0.08)] p-3 text-[11.5px] leading-[1.5] text-[var(--amber)]">
              This repo ships no ONNX weights — only config/tokenizer files. The built-in audio engine runs ONNX, so
              downloading these files will not give you a usable model.
            </div>
          )}
          {files.map((file) => (
            <div
              key={file.path}
              className="flex items-center gap-2 border-b border-[var(--border-c)] px-1 py-2 last:border-0"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs">{file.fileName}</div>
                <div className="text-[11px] text-[var(--text-3)]">
                  {formatBytes(file.size)}
                  {file.quantization ? ` · ${file.quantization}` : ''}
                </div>
              </div>
              <button
                type="button"
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
                disabled={starting === file.path}
                onClick={() => onDownload(repo, file)}
              >
                <Download size={12} /> {starting === file.path ? '…' : 'Get'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
