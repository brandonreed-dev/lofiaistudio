import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { SocialInboundItem, SocialSummary } from '@lofiaistudio/shared';
import {
  setInboundRead,
  socialKeys,
  syncSocialAccounts,
  useSocialAccounts,
  useSocialAnalytics,
  useSocialInbox,
} from './social';
import { queryDefaults, queryClient } from '@/lib/queryClient';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

/**
 * The Socials query module.
 *
 * The one module in the feature with no suite of its own, and the reason branch coverage dragged:
 * what it actually owns is the **cache contract** — which reads a write invalidates, and which read
 * a closed tab must not issue. Both are invisible in a panel test, where the tab is always open.
 */

beforeEach(() => {
  mockApi.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe('the reads', () => {
  it('asks each endpoint for what the panel draws', async () => {
    mockApi.mockResolvedValue([]);
    const Wrapper = makeWrapper();

    const accounts = renderHook(() => useSocialAccounts(), { wrapper: Wrapper });
    const inbox = renderHook(() => useSocialInbox(), { wrapper: Wrapper });
    await waitFor(() => expect(accounts.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(inbox.result.current.isSuccess).toBe(true));

    expect(mockApi).toHaveBeenCalledWith('/api/social/accounts');
    expect(mockApi).toHaveBeenCalledWith('/api/social/inbox');
  });

  it('puts the analytics window in the request *and* the cache key', async () => {
    mockApi.mockResolvedValue({ windowDays: 90 });
    const Wrapper = makeWrapper();

    const { result } = renderHook(() => useSocialAnalytics(90), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    // Two windows are two cache entries, so switching 30 → 90 cannot show the old numbers under the
    // new heading.
    expect(mockApi).toHaveBeenCalledWith('/api/social/analytics?window=90');
    expect(socialKeys.analytics).toEqual(['social-analytics']);
  });

  it('issues no request while the tab is closed', async () => {
    mockApi.mockResolvedValue({});
    const Wrapper = makeWrapper();

    const { result } = renderHook(() => useSocialAnalytics(30, false), { wrapper: Wrapper });

    // Opening the panel on Accounts must not build a payload from four collections nobody is looking at.
    expect(result.current.isPending).toBe(true);
    expect(mockApi).not.toHaveBeenCalled();
  });
});

describe('the writes', () => {
  it('syncs through the server and refreshes every read a pass can change', async () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    mockApi.mockResolvedValue([{ accountId: 'a1', ok: true, newInbound: 2 }]);

    const results = await syncSocialAccounts();

    expect(mockApi).toHaveBeenCalledWith('/api/social/sync', expect.objectContaining({ method: 'POST' }));
    expect(results).toHaveLength(1);
    // Five, and the last one is the point: the figures are built from what the pass just wrote.
    const keys = invalidate.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
    expect(keys).toContain(JSON.stringify(socialKeys.inbound));
    expect(keys).toContain(JSON.stringify(socialKeys.summary));
    expect(keys).toContain(JSON.stringify(socialKeys.accounts));
    expect(keys).toContain(JSON.stringify(socialKeys.posts));
    expect(keys).toContain(JSON.stringify(socialKeys.analytics));
  });

  it('marks an item read and refreshes the feed and the summary it feeds', async () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    const item: SocialInboundItem = {
      id: 'i1',
      accountId: 'a1',
      platformMessageId: 'm1',
      kind: 'reply',
      author: 'Priya',
      body: 'hi',
      receivedAt: '2026-10-29T09:00:00.000Z',
      read: true,
    };
    mockApi.mockResolvedValue(item);

    const updated = await setInboundRead('i1', true);

    expect(mockApi).toHaveBeenCalledWith('/api/social/inbox/i1', {
      method: 'PUT',
      body: JSON.stringify({ read: true }),
    });
    expect(updated).toEqual(item);
    const keys = invalidate.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
    // The summary counts unread items, so a read has to move it too.
    expect(keys).toContain(JSON.stringify(socialKeys.inbound));
    expect(keys).toContain(JSON.stringify(socialKeys.summary));
  });

  it('refreshes the feed after a post write, because a reply stamps the item it answered', async () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    mockApi.mockResolvedValue({ id: 'p1', status: 'published', results: [] } satisfies Partial<SocialSummary>);

    const { createSocialPost } = await import('./social');
    await createSocialPost({ name: 'x', body: 'y', targetAccountIds: ['a1'] });

    const keys = invalidate.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
    expect(keys).toContain(JSON.stringify(socialKeys.inbound));
    expect(keys).toContain(JSON.stringify(socialKeys.posts));
  });
});
