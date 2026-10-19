import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { ModelDownloadJob } from '@lofiaistudio/shared';
import {
  applyDownloadEvent,
  downloadKeys,
  useDeleteDownloadJob,
  useDeleteJobOutput,
  useDeleteLocalModel,
  useDownloads,
  usePauseDownload,
  useStartDownload,
} from './downloads';
import { modelKeys } from './models';
import { queryClient, queryDefaults } from '@/lib/queryClient';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

/** `applyDownloadEvent` patches the app's own client — the one the socket writes to. */
const sharedClient = queryClient;

beforeEach(() => {
  mockApi.mockReset();
  sharedClient.clear();
});

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { ...queryDefaults, retry: false } },
  });
  return {
    client,
    Wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  };
}

function job(overrides: Partial<ModelDownloadJob> = {}): ModelDownloadJob {
  return {
    id: 'job-1',
    modality: 'text',
    source: 'huggingface',
    repoId: 'Qwen/Qwen2.5-0.5B',
    fileName: 'model.gguf',
    status: 'queued',
    progress: 0,
    bytesDownloaded: 0,
    totalBytes: 100,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as ModelDownloadJob;
}

describe('useDownloads', () => {
  it('lists the downloads', async () => {
    mockApi.mockResolvedValue([job()]);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useDownloads(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.data).toEqual([job()]));
    expect(mockApi.mock.calls[0][0]).toBe('/api/models/downloads');
  });

  it('surfaces a failure instead of falling back to an empty list', async () => {
    mockApi.mockRejectedValue(new Error('offline'));
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useDownloads(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
    expect(result.current.data).toBeUndefined();
  });
});

describe('useStartDownload', () => {
  it('queues the job and seeds the cache with the one the server returns', async () => {
    const created = job({ id: 'job-9' });
    mockApi.mockResolvedValue(created);
    const { client, Wrapper } = makeWrapper();

    const { result } = renderHook(() => useStartDownload(), { wrapper: Wrapper });
    result.current.mutate({ source: 'huggingface', repoId: 'r', fileId: 'f', fileName: 'f' });

    await waitFor(() => expect(client.getQueryData(downloadKeys.all)).toEqual([created]));
    expect(mockApi.mock.calls[0][0]).toBe('/api/models/downloads');
    expect(mockApi.mock.calls[0][1]?.method).toBe('POST');
  });
});

describe('usePauseDownload', () => {
  it("posts to the job's pause endpoint", async () => {
    mockApi.mockResolvedValue(undefined);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => usePauseDownload(), { wrapper: Wrapper });
    result.current.mutate('job-1');

    await waitFor(() => expect(mockApi).toHaveBeenCalled());
    expect(mockApi.mock.calls[0]).toEqual(['/api/models/downloads/job-1/pause', { method: 'POST' }]);
  });
});

describe('useDeleteLocalModel', () => {
  it('encodes the filename in the delete path', async () => {
    mockApi.mockResolvedValue(undefined);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useDeleteLocalModel(), { wrapper: Wrapper });
    result.current.mutate({ modality: 'audio', fileName: 'Xenova/whisper tiny' });

    await waitFor(() => expect(mockApi).toHaveBeenCalled());
    expect(mockApi.mock.calls[0][0]).toBe('/api/models/local/audio/Xenova%2Fwhisper%20tiny');
    expect(mockApi.mock.calls[0][1]?.method).toBe('DELETE');
  });

  it('refreshes the model lists too, so a deleted model stops being advertised', async () => {
    mockApi.mockResolvedValue(undefined);
    const { client, Wrapper } = makeWrapper();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    client.setQueryData(modelKeys.forModality('text'), [job()]);

    const { result } = renderHook(() => useDeleteLocalModel(), { wrapper: Wrapper });
    result.current.mutate({ modality: 'text', fileName: 'model.gguf' });

    // The panel used to do the model half by hand, so any other caller left a
    // stale list advertising weights that no longer exist.
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: modelKeys.all }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: downloadKeys.all });
  });
});

describe('useDeleteDownloadJob', () => {
  it('deletes the finished job row without touching the file', async () => {
    mockApi.mockResolvedValue(undefined);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useDeleteDownloadJob(), { wrapper: Wrapper });
    result.current.mutate('job-1');

    await waitFor(() => expect(mockApi).toHaveBeenCalled());
    expect(mockApi.mock.calls[0]).toEqual(['/api/models/downloads/job-1', { method: 'DELETE' }]);
  });
});

describe('useDeleteJobOutput', () => {
  it('asks the server to delete what the job produced', async () => {
    mockApi.mockResolvedValue(undefined);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useDeleteJobOutput(), { wrapper: Wrapper });
    result.current.mutate('job-1');

    await waitFor(() => expect(mockApi).toHaveBeenCalled());
    // The server resolves the target: an audio download owns a repo *directory*,
    // so the client must not guess a file name.
    expect(mockApi.mock.calls[0]).toEqual(['/api/models/downloads/job-1/file', { method: 'DELETE' }]);
  });

  it('refreshes both the job list and the model lists', async () => {
    mockApi.mockResolvedValue(undefined);
    const { client, Wrapper } = makeWrapper();
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    const { result } = renderHook(() => useDeleteJobOutput(), { wrapper: Wrapper });
    result.current.mutate('job-1');

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: modelKeys.all }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: downloadKeys.all });
  });
});

describe('applyDownloadEvent', () => {
  it('prepends a job the cache has not seen', () => {
    sharedClient.setQueryData(downloadKeys.all, [job({ id: 'old' })]);

    applyDownloadEvent(job({ id: 'new' }));

    expect(sharedClient.getQueryData(downloadKeys.all)).toEqual([job({ id: 'new' }), job({ id: 'old' })]);
  });

  it('replaces a job in place so its row does not jump', () => {
    sharedClient.setQueryData(downloadKeys.all, [job({ id: 'a' }), job({ id: 'b' }), job({ id: 'c' })]);

    applyDownloadEvent(job({ id: 'b', status: 'downloading', progress: 40 }));

    const jobs = sharedClient.getQueryData<ModelDownloadJob[]>(downloadKeys.all) ?? [];
    expect(jobs.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
    expect(jobs[1].status).toBe('downloading');
    expect(jobs[1].progress).toBe(40);
  });

  it('starts a list when the cache is empty', () => {
    applyDownloadEvent(job({ id: 'first' }));

    expect(sharedClient.getQueryData(downloadKeys.all)).toEqual([job({ id: 'first' })]);
  });

  it('refreshes the model lists when a download finishes', () => {
    sharedClient.setQueryData(downloadKeys.all, [job({ id: 'j', status: 'downloading' })]);
    const invalidate = vi.spyOn(sharedClient, 'invalidateQueries');

    applyDownloadEvent(job({ id: 'j', status: 'completed' }));

    // Without this, a model that just landed on disk is missing from every picker
    // until something else happens to refetch.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: modelKeys.all });
    invalidate.mockRestore();
  });

  it('does not refetch for progress frames', () => {
    const invalidate = vi.spyOn(sharedClient, 'invalidateQueries');
    sharedClient.setQueryData(downloadKeys.all, [job({ id: 'j', status: 'downloading' })]);

    applyDownloadEvent(job({ id: 'j', status: 'downloading', progress: 50 }));

    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: modelKeys.all });
    invalidate.mockRestore();
  });

  it('refreshes once for a completion, not again for a repeat of it', () => {
    const invalidate = vi.spyOn(sharedClient, 'invalidateQueries');
    sharedClient.setQueryData(downloadKeys.all, [job({ id: 'j', status: 'downloading' })]);

    applyDownloadEvent(job({ id: 'j', status: 'completed' }));
    expect(invalidate).toHaveBeenCalledTimes(1);

    // A frame that repeats the completion must not refetch the lists again.
    applyDownloadEvent(job({ id: 'j', status: 'completed' }));
    expect(invalidate).toHaveBeenCalledTimes(1);

    invalidate.mockRestore();
  });
});
