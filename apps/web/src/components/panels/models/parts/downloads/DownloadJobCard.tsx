import { Pause, Play, Trash2, X } from 'lucide-react';
import type { DownloadStatus, ModelDownloadJob } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { canDeleteDownloadedFile, downloadEtaSeconds, downloadProgress, formatEta } from '../../modelPanelHelpers';

const STATUS_TONE: Record<DownloadStatus, string> = {
  completed: 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]',
  downloading: 'border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]',
  queued: 'border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]',
  paused: 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]',
  error: 'border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]',
  cancelled: 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]',
};

/** The job's own status — not a model load state, so it gets its own tones. */
function DownloadStatusChip({ status }: { status: DownloadStatus }) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-xl border px-2 py-0.5 text-[11px] font-semibold',
        STATUS_TONE[status],
      )}
    >
      {status}
    </span>
  );
}

interface DownloadJobCardProps {
  job: ModelDownloadJob;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  /** Delete what this job put on disk (a file, or an audio repo directory). */
  onDeleteOutput: () => void;
  onForget: () => void;
}

const GHOST =
  'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]';
const PRIMARY =
  'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]';

/**
 * One download job.
 *
 * A job is a single file — the server queues one per file — so the mock's "N
 * files" disclosure has nothing to expand; the repo id is shown instead. Speed
 * and ETA are the transfer's own numbers (`speedBps` comes from the server).
 */
export function DownloadJobCard({ job, onPause, onResume, onCancel, onDeleteOutput, onForget }: DownloadJobCardProps) {
  const percent = downloadProgress(job);
  const eta = downloadEtaSeconds(job);
  const active = job.status === 'queued' || job.status === 'downloading' || job.status === 'paused';
  // An audio download owns a repo *directory*, not the single file the job tracks.
  const deletesModel = job.modality === 'audio';

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-3 transition-colors">
      <div className="mb-2 flex flex-wrap items-center gap-2.5">
        <strong className="min-w-0 flex-1 truncate text-[13px]">{job.fileName}</strong>
        <DownloadStatusChip status={job.status} />
        {job.source === 'ollama-registry' && (
          <span className="inline-flex items-center rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)]">
            ollama
          </span>
        )}
        <span className="text-[11px] text-[var(--text-3)]">
          {formatBytes(job.bytesDone)} / {job.bytesTotal > 0 ? formatBytes(job.bytesTotal) : 'unknown size'}
          {job.status === 'downloading' && job.speedBps > 0 && ` · ${formatBytes(job.speedBps)}/s`}
          {eta !== null && ` · ${formatEta(eta)}`}
        </span>
      </div>

      <div className="mb-2 h-1.5 overflow-hidden rounded-[3px] bg-[rgba(255,255,255,0.08)]">
        <div
          className={`h-full transition-[width] duration-300 ${job.status === 'error' ? 'bg-[var(--red)]' : job.status === 'completed' ? 'bg-[var(--green)]' : 'bg-[var(--accent)]'}`}
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--text-3)]">{job.error ?? job.repoId}</span>

        {job.status === 'downloading' && (
          <button type="button" className={GHOST} onClick={onPause}>
            <Pause size={12} /> Pause
          </button>
        )}
        {job.status === 'paused' && (
          <button type="button" className={PRIMARY} onClick={onResume}>
            <Play size={12} /> Resume
          </button>
        )}
        {active && (
          <button type="button" className={GHOST} onClick={onCancel}>
            <X size={12} /> Cancel
          </button>
        )}

        {canDeleteDownloadedFile(job) && (
          <button
            type="button"
            className={GHOST}
            title={
              deletesModel
                ? `Delete ${job.repoId} from ~/.lofiaistudio/models/audio/`
                : `Delete ${job.fileName} from ~/.lofiaistudio/models/${job.modality}/`
            }
            onClick={onDeleteOutput}
          >
            <Trash2 size={12} /> {deletesModel ? 'Delete model' : 'Delete file'}
          </button>
        )}

        {!active && (
          <button
            type="button"
            className={GHOST}
            title="Remove this row from the list. The file on disk is untouched."
            onClick={onForget}
          >
            <X size={12} /> Clear
          </button>
        )}
      </div>
    </div>
  );
}
