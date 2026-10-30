import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { queryDefaults } from '@/lib/queryClient';
import { api } from '@/lib/api';
import { SEED_OUTCOME_COPY, useSeedStatus } from './seed';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

beforeEach(() => {
  mockApi.mockReset();
});

/** Wrap in a query client, exactly as the panel tree does. */
function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe('useSeedStatus', () => {
  it('reads the bundle status from /api/seed', async () => {
    mockApi.mockResolvedValue({
      enabled: true,
      dir: '/repo/defaults',
      report: { at: '2026-10-01T09:00:00.000Z', dir: '/repo/defaults', changed: true, results: [], issues: [] },
    });

    const { result } = renderHook(() => useSeedStatus(), { wrapper: makeWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockApi).toHaveBeenCalledWith('/api/seed');
    expect(result.current.data).toMatchObject({ enabled: true, dir: '/repo/defaults' });
  });

  it('gives every outcome a label and a tone', () => {
    // The card renders these strings, so a new outcome without copy would render `undefined`.
    for (const copy of Object.values(SEED_OUTCOME_COPY)) {
      expect(copy.label.length).toBeGreaterThan(0);
      expect(['ok', 'warn', 'muted', 'accent']).toContain(copy.tone);
    }
  });
});
