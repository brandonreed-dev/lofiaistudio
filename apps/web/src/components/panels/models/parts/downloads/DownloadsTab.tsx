import { HardDrive } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { useAppDialog } from '@/components/ui/dialog';
import {
  useCancelDownload,
  useDeleteDownloadJob,
  useDeleteLocalModel,
  useDownloads,
  usePauseDownload,
  useResumeDownload,
} from '@/lib/queries/downloads';
import { useOrchestrationStore } from '@/stores';
import { isActiveDownload, sortDownloads } from '../../modelPanelHelpers';
import { DownloadJobCard } from './DownloadJobCard';

/**
 * The Downloads tab: what is in flight, and what finished.
 *
 * "Clear completed" removes the *rows* (a new `DELETE /api/models/downloads/:id`
 * that leaves the file alone) — deleting the weights is the per-row "Delete file"
 * button, which only appears for a completed HuggingFace job because Studio does
 * not own an Ollama pull's files.
 */
export function DownloadsTab() {
  const { data: downloads = [] } = useDownloads();
  const pauseDownload = usePauseDownload();
  const resumeDownload = useResumeDownload();
  const cancelDownload = useCancelDownload();
  const deleteLocalModel = useDeleteLocalModel();
  const deleteJob = useDeleteDownloadJob();
  const dialog = useAppDialog();
  const pushToast = useOrchestrationStore((state) => state.pushToast);

  const ordered = sortDownloads(downloads);
  const active = ordered.filter(isActiveDownload);
  const finished = ordered.filter((job) => !isActiveDownload(job));
  const completed = finished.filter((job) => job.status === 'completed');

  const clearCompleted = async () => {
    const confirmed = await dialog.confirm({
      title: 'Clear completed downloads',
      message:
        `Remove ${completed.length} finished row(s) from this list?\n\n` +
        'The downloaded files stay on disk — use "Delete file" on a row to remove the weights.',
      confirmLabel: 'Clear',
    });
    if (!confirmed) return;
    for (const job of completed) deleteJob.mutate(job.id);
    pushToast(`Cleared ${completed.length} completed download(s)`);
  };

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--border-c)] px-4 py-3">
        <b className="flex-1 text-sm font-semibold">
          {active.length > 0 ? `${active.length} active` : 'No active downloads'}
        </b>
        {completed.length > 0 && (
          <button
            type="button"
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={() => void clearCompleted()}
          >
            Clear completed
          </button>
        )}
      </div>

      <div className="flex flex-col gap-2.5 p-3">
        {active.map((job) => (
          <DownloadJobCard
            key={job.id}
            job={job}
            onPause={() => pauseDownload.mutate(job.id)}
            onResume={() => resumeDownload.mutate(job.id)}
            onCancel={() => cancelDownload.mutate(job.id)}
            onDeleteFile={() => deleteLocalModel.mutate({ modality: job.modality, fileName: job.fileName })}
            onForget={() => deleteJob.mutate(job.id)}
          />
        ))}

        {finished.length > 0 && (
          <>
            <span className="mt-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-2)]">
              Finished
            </span>
            {finished.map((job) => (
              <DownloadJobCard
                key={job.id}
                job={job}
                onPause={() => pauseDownload.mutate(job.id)}
                onResume={() => resumeDownload.mutate(job.id)}
                onCancel={() => cancelDownload.mutate(job.id)}
                onDeleteFile={() => deleteLocalModel.mutate({ modality: job.modality, fileName: job.fileName })}
                onForget={() => deleteJob.mutate(job.id)}
              />
            ))}
          </>
        )}

        {ordered.length === 0 && (
          <EmptyState title="No downloads yet." subtitle="Browse the Catalog tab and pick a model to download." />
        )}

        <div className="flex items-center gap-1.5 px-0.5 py-1 text-[11px] text-[var(--text-3)]">
          <HardDrive size={12} /> Downloads are stored under ~/.lofiaistudio/models/&lt;modality&gt;/ and survive server
          restarts (partial downloads resume).
        </div>
      </div>
    </div>
  );
}
