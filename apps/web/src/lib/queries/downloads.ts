import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Modality, ModelDownloadJob, ModelStatusServerEvent, StartDownloadRequest } from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { initDownloadEvents as initDownloadEventsService } from '@/lib/services/downloadEvents';
import { modelKeys } from './models';

/**
 * Model downloads: a server-owned list that the WebSocket keeps fresh.
 *
 * The store this replaced held `downloads` + `downloadsLoading` and patched them from
 * three directions — a fetch, the `/ws` event stream, and mutation results — so every
 * panel that wanted the list had to remember to call `fetchDownloads()` on mount. The
 * list now lives in the query cache: `useDownloads()` reads it, the mutations write it,
 * and the socket upserts into it. A component only has to render.
 */

export const downloadKeys = {
  all: ['downloads'] as const,
};

/** The download list (`GET /api/models/downloads`). */
export function useDownloads() {
  return useQuery({
    queryKey: downloadKeys.all,
    queryFn: () => api<ModelDownloadJob[]>('/api/models/downloads'),
  });
}

/** Add a job, or replace the existing one in place so its position does not jump. */
function upsert(jobs: ModelDownloadJob[], job: ModelDownloadJob): ModelDownloadJob[] {
  const index = jobs.findIndex((entry) => entry.id === job.id);
  if (index === -1) return [job, ...jobs];
  const next = [...jobs];
  next[index] = job;
  return next;
}

/** Push one job into the cached list. Also used by the `/ws` event stream. */
export function applyDownloadEvent(job: ModelDownloadJob): void {
  const previous = queryClient.getQueryData<ModelDownloadJob[]>(downloadKeys.all)?.find((entry) => entry.id === job.id);

  queryClient.setQueryData(downloadKeys.all, (jobs: ModelDownloadJob[] = []) => upsert(jobs, job));

  // A finished download changes what the runtimes can advertise, so refresh the
  // model lists — otherwise a model that just landed on disk is missing from every
  // picker (and from the Installed tab) until something else happens to refetch.
  // Guarded on the transition so the progress frames that follow a completion do
  // not refetch the lists again.
  if (job.status === 'completed' && previous?.status !== 'completed') {
    void queryClient.invalidateQueries({ queryKey: modelKeys.all });
  }
}

/** Queue a download. The endpoint returns the job it created, so seed the cache with it. */
export function useStartDownload() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (request: StartDownloadRequest) =>
      api<ModelDownloadJob>('/api/models/downloads', {
        method: 'POST',
        body: JSON.stringify(request),
      }),
    onSuccess: (job) => {
      client.setQueryData(downloadKeys.all, (jobs: ModelDownloadJob[] = []) => upsert(jobs, job));
    },
  });
}

/**
 * Pause / resume / cancel.
 *
 * These endpoints answer without the updated job — the `/ws` frame carries it — so they
 * invalidate instead of guessing at the new state.
 */
function useDownloadAction(action: 'pause' | 'resume' | 'cancel') {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api(`/api/models/downloads/${id}/${action}`, { method: 'POST' }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: downloadKeys.all });
    },
  });
}

export function usePauseDownload() {
  return useDownloadAction('pause');
}

export function useResumeDownload() {
  return useDownloadAction('resume');
}

export function useCancelDownload() {
  return useDownloadAction('cancel');
}

/** Delete a downloaded model from disk. Audio models are repo directories, hence the name. */
export function useDeleteLocalModel() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: ({ modality, fileName }: { modality: Modality; fileName: string }) =>
      api(`/api/models/local/${modality}/${encodeURIComponent(fileName)}`, { method: 'DELETE' }),
    onSuccess: () => {
      // The file is gone, so both the job list *and* every model list that could
      // still be advertising it have to be refetched. The panel used to do the
      // second half by hand, which meant any other caller left a stale list.
      void client.invalidateQueries({ queryKey: downloadKeys.all });
      void client.invalidateQueries({ queryKey: modelKeys.all });
    },
  });
}

/**
 * Forget a finished job's record.
 *
 * This is list hygiene, not deletion: the file on disk is untouched
 * (`useDeleteJobOutput` is the destructive one). The endpoint refuses a job that
 * is still queued/downloading/paused, because cancelling is what that job needs.
 */
export function useDeleteDownloadJob() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api(`/api/models/downloads/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: downloadKeys.all });
    },
  });
}

/**
 * Delete what a finished job put on disk.
 *
 * The server resolves the target, because it is not always the file the job
 * tracked: an audio download owns a repo *directory* (the transformers.js layout),
 * so deleting the tracked `config.json` would leave the model behind. It also
 * refuses a job that owns nothing here (an Ollama pull keeps its blobs in Ollama's
 * own store).
 */
export function useDeleteJobOutput() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api(`/api/models/downloads/${id}/file`, { method: 'DELETE' }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: downloadKeys.all });
      // The weights are gone, so any list still advertising them is stale.
      void client.invalidateQueries({ queryKey: modelKeys.all });
    },
  });
}

/**
 * Subscribe the cache to the app's event stream.
 *
 * `onModelStatus` is passed through: model load/unload frames belong to the model lists,
 * which the caller owns.
 */
export function initDownloadEvents(
  options: { onModelStatus?: (event: ModelStatusServerEvent['payload']) => void } = {},
): void {
  initDownloadEventsService(applyDownloadEvent, options.onModelStatus);
}
