import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { SystemResources } from '@lofiaistudio/shared';
import { systemKeys, useSystemResources } from './system';
import { queryDefaults } from '@/lib/queryClient';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

beforeEach(() => {
  mockApi.mockReset();
});

const SAMPLE: SystemResources = {
  memory: { totalBytes: 16_000, freeBytes: 4_000, usedBytes: 12_000 },
  cpu: { cores: 8, model: 'Test CPU', usagePercent: 42.5 },
  disk: { path: '/outputs', totalBytes: 1_000_000, freeBytes: 250_000, usedBytes: 750_000 },
  sampledAt: '2026-06-01T00:00:00.000Z',
};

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

describe('useSystemResources', () => {
  it('fetches the host sample from /api/system/resources', async () => {
    mockApi.mockResolvedValue(SAMPLE);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useSystemResources(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.data).toEqual(SAMPLE));
    expect(mockApi.mock.calls[0][0]).toBe('/api/system/resources');
  });

  it('shares one cached sample between consumers', async () => {
    mockApi.mockResolvedValue(SAMPLE);
    const { Wrapper } = makeWrapper();

    const first = renderHook(() => useSystemResources(), { wrapper: Wrapper });
    await waitFor(() => expect(first.result.current.data).toBeTruthy());

    const second = renderHook(() => useSystemResources(), { wrapper: Wrapper });
    await waitFor(() => expect(second.result.current.data).toBeTruthy());

    expect(mockApi).toHaveBeenCalledTimes(1);
    expect(systemKeys.resources).toEqual(['system-resources']);
  });

  it('surfaces a read failure as an Error', async () => {
    mockApi.mockRejectedValue(new Error('ECONNREFUSED'));
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useSystemResources(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
    expect(result.current.error?.message).toBe('ECONNREFUSED');
  });
});
