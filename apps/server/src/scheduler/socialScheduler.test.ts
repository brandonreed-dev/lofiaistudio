import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SocialPost } from '@lofiaistudio/shared';

/**
 * The Socials queue tick.
 *
 * Two claims, and both are about what *survives*: a due post is published, and one post's failure
 * does not stop the rest. The due-rule itself is `duePosts`, which has its own cases in
 * `socialPublishService.test.ts`; this suite is about the timer.
 */
const mocks = vi.hoisted(() => ({
  list: vi.fn((): SocialPost[] => []),
  publishPost: vi.fn(async (post: SocialPost) => ({ ...post, status: 'published' as const })),
}));

vi.mock('../services/repositories/index.js', () => ({
  socialPostRepository: { list: mocks.list },
}));

vi.mock('../services/social/socialPublishService.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/social/socialPublishService.js')>();
  // `duePosts` stays real: the rule under test is the tick, not a re-implementation of it.
  return { ...actual, publishPost: mocks.publishPost };
});

import { startSocialScheduler } from './socialScheduler.js';

/** A stored post, due by default. */
function post(overrides: Partial<SocialPost> = {}): SocialPost {
  return {
    id: 'post-1',
    name: 'Release notes',
    body: 'v0.2 is out.',
    targetAccountIds: ['a1'],
    status: 'scheduled',
    scheduledAt: '2020-01-01T00:00:00.000Z',
    results: [],
    origin: 'composer',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  mocks.list.mockReset();
  mocks.list.mockReturnValue([]);
  mocks.publishPost.mockReset();
  mocks.publishPost.mockImplementation(async (entry: SocialPost) => ({ ...entry, status: 'published' as const }));
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('startSocialScheduler', () => {
  it('publishes what is already due on start', async () => {
    mocks.list.mockReturnValue([post()]);
    const stop = startSocialScheduler();
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.publishPost).toHaveBeenCalledTimes(1);

    stop();
  });

  it('leaves a post that is not due alone', async () => {
    mocks.list.mockReturnValue([post({ scheduledAt: '2099-01-01T00:00:00.000Z' })]);
    const stop = startSocialScheduler();
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.publishPost).not.toHaveBeenCalled();

    stop();
  });

  it('keeps going after one post fails, so a later post is not swallowed', async () => {
    mocks.list.mockReturnValue([
      post({ id: 'first', scheduledAt: '2020-01-01T00:00:00.000Z' }),
      post({ id: 'second', scheduledAt: '2020-01-02T00:00:00.000Z' }),
    ]);
    mocks.publishPost.mockRejectedValueOnce(new Error('network down'));

    const stop = startSocialScheduler();
    await vi.advanceTimersByTimeAsync(0);

    // The first failed; the second must still have been attempted, in due order.
    expect(mocks.publishPost).toHaveBeenCalledTimes(2);
    expect(mocks.publishPost.mock.calls[0]?.[0]).toMatchObject({ id: 'first' });
    expect(mocks.publishPost.mock.calls[1]?.[0]).toMatchObject({ id: 'second' });

    stop();
  });

  it('ticks again a minute later', async () => {
    mocks.list.mockReturnValue([post()]);
    const stop = startSocialScheduler();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.publishPost).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.publishPost).toHaveBeenCalledTimes(2);

    stop();
  });

  it('stops on the returned function', async () => {
    mocks.list.mockReturnValue([post()]);
    const stop = startSocialScheduler();
    await vi.advanceTimersByTimeAsync(0);
    stop();

    await vi.advanceTimersByTimeAsync(180_000);

    expect(mocks.publishPost).toHaveBeenCalledTimes(1);
  });
});
