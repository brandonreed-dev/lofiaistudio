import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { ActivityEvent, DashboardMetrics, DashboardSummary } from '@lofiaistudio/shared';
import {
  activitySearch,
  orchestrationKeys,
  useActivity,
  useDashboardMetrics,
  useDashboardSummary,
} from './orchestration';
import { queryDefaults } from '@/lib/queryClient';
import { apiFail, apiOk, http, installMsw, server } from '@/test/msw';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

beforeEach(() => {
  mockApi.mockReset();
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

const event: ActivityEvent = {
  id: 'a1',
  type: 'runtime.text.completed',
  message: 'Generated text',
  createdAt: '2026-01-01T00:00:00.000Z',
} as ActivityEvent;

describe('activitySearch', () => {
  it('is empty when nothing is filtered', () => {
    expect(activitySearch({})).toBe('');
  });

  it('drops empty values and encodes the rest', () => {
    expect(activitySearch({ from: '2026-01-01', projectId: undefined, types: 'a,b', q: '' })).toBe(
      'from=2026-01-01&types=a%2Cb',
    );
  });
});

describe('useActivity', () => {
  it('lists the log without filters', async () => {
    mockApi.mockResolvedValue([event]);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useActivity(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.data).toEqual([event]));
    expect(mockApi.mock.calls[0][0]).toBe('/api/activity');
  });

  it('passes the filters through and caches each combination separately', async () => {
    // The store held one list for every filter combination, so two views of the log
    // overwrote each other depending on which fetched last.
    mockApi.mockImplementation(async (path: string) =>
      path.includes('types=a') ? [event] : [event, { ...event, id: 'a2' }],
    );
    const { client, Wrapper } = makeWrapper();

    const filtered = renderHook(() => useActivity({ types: 'a' }), { wrapper: Wrapper });
    await waitFor(() => expect(filtered.result.current.data).toEqual([event]));

    const all = renderHook(() => useActivity(), { wrapper: Wrapper });
    await waitFor(() => expect(all.result.current.data).toHaveLength(2));

    expect(mockApi.mock.calls[0][0]).toBe('/api/activity?types=a');
    expect(client.getQueryData(orchestrationKeys.activity('types=a'))).toEqual([event]);
    expect(client.getQueryData(orchestrationKeys.activity(''))).toHaveLength(2);
  });

  it('surfaces a failure', async () => {
    mockApi.mockRejectedValue(new Error('offline'));
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useActivity(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
  });
});

describe('useDashboardSummary', () => {
  it('fetches the aggregates', async () => {
    const summary = { runtimes: { models: 3 }, recentRuns: [], activity: [] } as unknown as DashboardSummary;
    mockApi.mockResolvedValue(summary);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useDashboardSummary(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.data).toEqual(summary));
    expect(mockApi.mock.calls[0][0]).toBe('/api/dashboard/summary');
  });
});

describe('orchestration reads over the wire (MSW)', () => {
  installMsw();

  it('reads the filtered log through the real fetch path', async () => {
    server.use(http.get('/api/activity', () => apiOk([event])));
    const { Wrapper } = makeWrapper();
    mockApi.mockImplementation(async (path: string) => {
      const response = await fetch(path);
      return (await response.json()).data;
    });

    const { result } = renderHook(() => useActivity({ types: 'runtime.text.completed' }), {
      wrapper: Wrapper,
    });

    await waitFor(() => expect(result.current.data).toEqual([event]));
  });

  it('fails loudly when the server answers with the error envelope', async () => {
    server.use(http.get('/api/dashboard/summary', () => apiFail('aggregate unavailable', 500)));
    const { Wrapper } = makeWrapper();
    mockApi.mockImplementation(async (path: string) => {
      const response = await fetch(path);
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error);
      return payload.data;
    });

    const { result } = renderHook(() => useDashboardSummary(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.error?.message).toBe('aggregate unavailable'));
  });
});

describe('useDashboardMetrics', () => {
  it('request the range and the browser’s UTC offset', async () => {
    const metrics = { range: '30d' } as DashboardMetrics;
    mockApi.mockResolvedValue(metrics);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useDashboardMetrics('30d'), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.data).toEqual(metrics));
    const path = String(mockApi.mock.calls[0]?.[0]);
    expect(path).toContain('/api/dashboard/metrics?range=30d');
    expect(path).toContain('tzOffset=');
  });
});
