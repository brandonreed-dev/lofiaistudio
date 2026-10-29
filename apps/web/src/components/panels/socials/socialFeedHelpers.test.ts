import { describe, expect, it } from 'vitest';
import type { SocialAccount, SocialInboundItem } from '@lofiaistudio/shared';
import { filterInboundRows, inboundRows, relativeAge, replyDraft, unreadInbound } from './socialFeedHelpers';

/**
 * The feed's derivations.
 *
 * The age is the one that matters most: it is built from a timestamp the platform hands us, and a
 * `NaN` or an `Invalid Date` printed into the feed would be indistinguishable from a bug in the sync.
 */

const NOW = new Date('2026-10-29T12:00:00.000Z');

function item(overrides: Partial<SocialInboundItem> = {}): SocialInboundItem {
  return {
    id: 'i1',
    accountId: 'a1',
    platformMessageId: 'm1',
    kind: 'reply',
    author: 'Priya',
    authorHandle: 'priya.bsky.social',
    body: 'Great release!',
    receivedAt: '2026-10-29T11:00:00.000Z',
    read: false,
    ...overrides,
  };
}

const ACCOUNT: SocialAccount = {
  id: 'a1',
  platform: 'bluesky',
  name: 'LoFi',
  handle: '@lofi.bsky.social',
  enabled: true,
  status: 'connected',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};

describe('relativeAge', () => {
  it('counts up through the units a reader would use', () => {
    expect(relativeAge('2026-10-29T11:59:30.000Z', NOW)).toBe('just now');
    expect(relativeAge('2026-10-29T11:45:00.000Z', NOW)).toBe('15m ago');
    expect(relativeAge('2026-10-29T10:00:00.000Z', NOW)).toBe('2h ago');
    expect(relativeAge('2026-10-27T12:00:00.000Z', NOW)).toBe('2d ago');
  });

  it('reads a dash rather than NaN when there is no usable clock', () => {
    expect(relativeAge(undefined, NOW)).toBe('—');
    expect(relativeAge('not-a-date', NOW)).toBe('—');
  });

  it('never reports a negative age for a clock that is ahead of us', () => {
    // A platform whose clock runs fast must not produce "-3m ago".
    expect(relativeAge('2026-10-29T12:05:00.000Z', NOW)).toBe('just now');
  });
});

describe('inboundRows', () => {
  it('sorts newest first and names the account and the kind', () => {
    const rows = inboundRows(
      [item({ id: 'older', receivedAt: '2026-10-29T09:00:00.000Z' }), item({ id: 'newer' })],
      [ACCOUNT],
      NOW,
    );

    expect(rows.map((row) => row.item.id)).toEqual(['newer', 'older']);
    expect(rows[0]).toMatchObject({
      accountLabel: 'Bluesky · LoFi',
      platformLabel: 'Bluesky',
      kindLabel: 'Reply',
      age: '1h ago',
    });
  });

  it('keeps an item whose account is gone, naming the platform it came from as unknown', () => {
    const rows = inboundRows([item({ accountId: 'gone' })], [], NOW);

    // The item is history, not an orphan: dropping it would silently lose a message.
    expect(rows[0]?.accountLabel).toBe('Removed account (gone)');
    expect(rows[0]?.platformLabel).toBe('Unknown platform');
  });

  it('falls back to a neutral badge for a kind it does not know', () => {
    const rows = inboundRows([item({ kind: 'quote' })], [ACCOUNT], NOW);

    expect(rows[0]).toMatchObject({ kindLabel: 'quote', kindTone: 'muted' });
  });
});

describe('unreadInbound', () => {
  it('counts only what has not been read', () => {
    expect(unreadInbound([item({ id: 'a', read: false }), item({ id: 'b', read: true })])).toBe(1);
    expect(unreadInbound([])).toBe(0);
  });
});

describe('filterInboundRows', () => {
  const rows = inboundRows(
    [
      item({ id: 'a', author: 'Priya', body: 'Great release!' }),
      item({ id: 'b', author: 'Dev Weekly', authorHandle: 'devweekly.bsky.social', body: 'Worth a read.' }),
    ],
    [ACCOUNT],
    NOW,
  );

  it('matches the author, the handle and the body', () => {
    expect(filterInboundRows(rows, 'priya').map((row) => row.item.id)).toEqual(['a']);
    expect(filterInboundRows(rows, 'devweekly').map((row) => row.item.id)).toEqual(['b']);
    expect(filterInboundRows(rows, 'worth').map((row) => row.item.id)).toEqual(['b']);
  });

  it('returns everything for a blank search, and nothing for a miss', () => {
    expect(filterInboundRows(rows, '   ')).toHaveLength(2);
    expect(filterInboundRows(rows, 'zzz')).toEqual([]);
  });
});

describe('replyDraft', () => {
  it('addresses the author by handle, targets the account, and names the item it answers', () => {
    const [row] = inboundRows([item()], [ACCOUNT], NOW);

    // `inboundId` is what lets publishing record that the conversation was answered.
    expect(replyDraft(row!)).toEqual({ accountIds: ['a1'], body: '@priya.bsky.social ', inboundId: 'i1' });
  });

  it('falls back to the display name for a platform that reports no handle', () => {
    const [row] = inboundRows([item({ authorHandle: undefined })], [ACCOUNT], NOW);

    expect(replyDraft(row!).body).toBe('@Priya ');
  });
});
