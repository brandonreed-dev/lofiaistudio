import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { RuntimeStatus } from '@lofiaistudio/shared';
import { runtimeKeys, useConnectRuntimes, useRuntimes } from './runtimes';
import { queryDefaults } from '@/lib/queryClient';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

beforeEach(() => {
  mockApi.mockReset();
});

const RUN_TIMES: RuntimeStatus[] = [
  { type: 'ollama', connected: true, endpoint: 'http://localhost:11434', models: [] },
];

/** A fresh client per test, using the app's real defaults so caching is exercised. */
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

describe('useRuntimes', () => {
  it('fetches the runtime list from /api/runtimes', async () => {
    mockApi.mockResolvedValue(RUN_TIMES);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useRuntimes(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.data).toEqual(RUN_TIMES));
    expect(mockApi.mock.calls[0][0]).toBe('/api/runtimes');
  });

  it('serves a second consumer from the cache instead of refetching', async () => {
    // This is the point of moving runtimes out of the store: one shared copy.
    mockApi.mockResolvedValue(RUN_TIMES);
    const { Wrapper } = makeWrapper();

    const first = renderHook(() => useRuntimes(), { wrapper: Wrapper });
    await waitFor(() => expect(first.result.current.data).toBeTruthy());

    const second = renderHook(() => useRuntimes(), { wrapper: Wrapper });
    await waitFor(() => expect(second.result.current.data).toBeTruthy());

    expect(mockApi).toHaveBeenCalledTimes(1);
  });

  it('surfaces the failure as an Error', async () => {
    mockApi.mockRejectedValue(new Error('ECONNREFUSED'));
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useRuntimes(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
    expect(result.current.error?.message).toBe('ECONNREFUSED');
  });
});

describe('useConnectRuntimes', () => {
  it('POSTs to the connect endpoint and seeds the cache with its result', async () => {
    mockApi.mockResolvedValue(RUN_TIMES);
    const { client, Wrapper } = makeWrapper();

    const { result } = renderHook(() => useConnectRuntimes(), { wrapper: Wrapper });
    result.current.mutate();

    // The endpoint already returns the refreshed list, so no second GET is needed.
    await waitFor(() => expect(client.getQueryData(runtimeKeys.all)).toEqual(RUN_TIMES));
    expect(mockApi.mock.calls[0][0]).toBe('/api/runtimes/connect');
    expect(mockApi.mock.calls[0][1]).toEqual({ method: 'POST' });
    expect(mockApi).toHaveBeenCalledTimes(1);
  });
});
