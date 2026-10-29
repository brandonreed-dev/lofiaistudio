import { describe, expect, it } from 'vitest';
import type { SocialAccount, SocialPost } from '@lofiaistudio/shared';
import {
  analyticsWindowOptions,
  filterPostRows,
  parseSocialsTab,
  postRows,
  publishRefusal,
  socialsTabSearch,
  sortPostRows,
} from './socialsPanelHelpers';

/**
 * The panel's tab contract and the queue's derivations.
 *
 * The tab is URL state because `/posts` deep-links into the queue, and the queue's rows carry the
 * per-target story — the two things a redesign can quietly get wrong.
 */

function account(overrides: Partial<SocialAccount> = {}): SocialAccount {
  return {
    id: 'a1',
    platform: 'bluesky',
    name: 'LoFi',
    handle: '@lofi.bsky.social',
    enabled: true,
    status: 'connected',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

function post(overrides: Partial<SocialPost> = {}): SocialPost {
  return {
    id: 'p1',
    name: 'Release notes',
    body: 'v0.2 is out.',
    targetAccountIds: ['a1'],
    status: 'draft',
    results: [],
    origin: 'composer',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('the tab contract', () => {
  it('reads every tab and falls back to accounts for anything else', () => {
    expect(parseSocialsTab('queue')).toBe('queue');
    expect(parseSocialsTab('feed')).toBe('feed');
    expect(parseSocialsTab('analytics')).toBe('analytics');
    expect(parseSocialsTab('accounts')).toBe('accounts');
    // A stale or hand-typed value must land somewhere, not render nothing.
    expect(parseSocialsTab('overview')).toBe('accounts');
    expect(parseSocialsTab(null)).toBe('accounts');
  });

  it('writes no search string for the default tab, so the base URL stays clean', () => {
    expect(socialsTabSearch('accounts')).toBe('');
    expect(socialsTabSearch('queue')).toBe('?tab=queue');
    expect(socialsTabSearch('analytics')).toBe('?tab=analytics');
  });

  it('offers the three windows the recorded snapshots can support', () => {
    expect(analyticsWindowOptions().map((option) => option.value)).toEqual([30, 90, 180]);
    expect(analyticsWindowOptions()[0]?.label).toBe('30d');
  });
});

describe('postRows', () => {
  it('names the platform and the account for each target', () => {
    const [row] = postRows([post()], [account()]);

    expect(row?.targetLabels).toEqual(['Bluesky · LoFi']);
    expect(row?.statusLabel).toBe('Draft');
    expect(row?.statusTone).toBe('muted');
  });

  it('keeps a removed target visible rather than shortening the fan-out', () => {
    const [row] = postRows([post({ targetAccountIds: ['a1', 'gone'] })], [account()]);

    // A post that targeted two networks must not read as if it targeted one.
    expect(row?.targetLabels).toHaveLength(2);
    expect(row?.targetLabels[1]).toContain('Removed account');
  });

  it('shows the failure reasons instead of the status sentence when there are any', () => {
    const [row] = postRows(
      [
        post({
          status: 'partial',
          results: [
            { accountId: 'a1', status: 'published', at: '2026-10-01T00:00:00.000Z' },
            { accountId: 'a2', status: 'failed', at: '2026-10-01T00:00:00.000Z', error: 'Token revoked' },
          ],
        }),
      ],
      [account()],
    );

    expect(row?.detail).toBe('Token revoked');
    expect(row?.statusTone).toBe('amber');
  });

  it('prefers when it went out over when it was due', () => {
    const [row] = postRows(
      [post({ status: 'published', publishedAt: '2026-10-02T00:00:00.000Z', scheduledAt: '2026-10-01T00:00:00.000Z' })],
      [account()],
    );

    expect(row?.timing).toBe('2026-10-02T00:00:00.000Z');
  });
});

describe('sortPostRows', () => {
  it('puts what is due first, then drafts, then what already went out', () => {
    const rows = postRows(
      [
        post({ id: 'out', status: 'published', publishedAt: '2026-10-05T00:00:00.000Z' }),
        post({ id: 'draft', status: 'draft' }),
        post({ id: 'due', status: 'scheduled', scheduledAt: '2026-10-02T00:00:00.000Z' }),
      ],
      [account()],
    );

    expect(sortPostRows(rows).map((row) => row.post.id)).toEqual(['due', 'draft', 'out']);
  });
});

describe('filterPostRows', () => {
  const rows = postRows(
    [post({ id: 'p1', name: 'Release notes' }), post({ id: 'p2', name: 'Other', body: 'nothing here' })],
    [account()],
  );

  it('matches the title, the body and the target labels', () => {
    expect(filterPostRows(rows, 'release').map((row) => row.post.id)).toEqual(['p1']);
    expect(filterPostRows(rows, 'bluesky').map((row) => row.post.id)).toEqual(['p1', 'p2']);
    expect(filterPostRows(rows, '  ')).toHaveLength(2);
  });
});

describe('publishRefusal', () => {
  it('refuses a post that is already out or in flight, and one with no target', () => {
    expect(publishRefusal(postRows([post({ status: 'published' })], [account()])[0]!)).toContain(
      'already been published',
    );
    expect(publishRefusal(postRows([post({ status: 'publishing' })], [account()])[0]!)).toContain('right now');
    expect(publishRefusal(postRows([post({ targetAccountIds: [] })], [account()])[0]!)).toContain('no target account');
  });

  it('allows a draft, a scheduled post and a retry', () => {
    for (const status of ['draft', 'scheduled', 'failed', 'partial'] as const) {
      expect(publishRefusal(postRows([post({ status })], [account()])[0]!)).toBeUndefined();
    }
  });
});
