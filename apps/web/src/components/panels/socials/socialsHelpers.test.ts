import { describe, expect, it } from 'vitest';
import type { SocialAccount, SocialPlatformDef, SocialSummary } from '@lofiaistudio/shared';
import { accountRows, filterAccounts, formatCount, platformFilterOptions, socialsKpis } from './socialsHelpers';

/**
 * The panel's pure derivations.
 *
 * The assertions worth having are the honesty ones: `—` never becomes `0`, a reported zero
 * stays a zero, an unreported audience is not summed, and a figure only draws a bar when it
 * has a denominator.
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

const SUMMARY: SocialSummary = {
  totalAccounts: 2,
  connectedAccounts: 1,
  enabledAccounts: 2,
  unreadInbound: 4,
  awaitingReply: 2,
  followers: 1240,
  followersReportedBy: 1,
  scheduledPosts: 0,
};

const PLATFORMS: SocialPlatformDef[] = [
  {
    id: 'bluesky',
    label: 'Bluesky',
    kind: 'atproto',
    postLimitChars: 300,
    reportsFollowers: true,
    credentials: [],
    implemented: true,
  },
  {
    id: 'reddit',
    label: 'Reddit',
    kind: 'oauth-password',
    postLimitChars: 300,
    reportsFollowers: false,
    credentials: [],
    implemented: false,
    blocker: 'No client yet.',
  },
];

describe('formatCount', () => {
  it('compacts thousands and millions but never hides a real zero', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1240)).toBe('1.2k');
    expect(formatCount(1000)).toBe('1k');
    expect(formatCount(1_840_000)).toBe('1.8m');
  });

  it('answers a dash for a value that is not a number', () => {
    expect(formatCount(Number.NaN)).toBe('—');
    expect(formatCount(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('accountRows', () => {
  it('resolves the platform label and swatch, once, for every part', () => {
    const [row] = accountRows([account()]);

    expect(row).toMatchObject({ platformLabel: 'Bluesky', colour: '#0085ff', statusLabel: 'Connected' });
  });

  it('reads an unreported audience as a dash and a reported zero as zero', () => {
    const [unreported] = accountRows([account()]);
    const [zero] = accountRows([account({ followersCount: 0 })]);

    expect(unreported?.audience).toBe('—');
    expect(zero?.audience).toBe('0');
  });

  it('shows the server\u2019s own reason before the status sentence', () => {
    const [withError] = accountRows([account({ status: 'needs_reauth', lastError: 'Token revoked' })]);
    const [withoutError] = accountRows([account({ status: 'needs_reauth' })]);

    expect(withError?.detail).toBe('Token revoked');
    expect(withoutError?.detail).toContain('Reconnect the account');
  });

  it('takes a status outside the union as "not checked" rather than rendering nothing', () => {
    // A row written by an older build or an import is still a valid row.
    const [row] = accountRows([account({ status: 'weird' as SocialAccount['status'] })]);

    expect(row?.statusLabel).toBe('Not checked');
    expect(row?.statusTone).toBe('muted');
  });
});

describe('filterAccounts', () => {
  const rows = accountRows([
    account({ id: 'a1', name: 'LoFi', handle: '@lofi.bsky.social' }),
    account({ id: 'a2', platform: 'reddit', name: 'Docs', handle: 'u/docs' }),
  ]);

  it('matches the label, the handle and the platform name', () => {
    expect(filterAccounts(rows, { search: 'docs', platform: 'all' }).map((row) => row.account.id)).toEqual(['a2']);
    expect(filterAccounts(rows, { search: 'bluesky', platform: 'all' }).map((row) => row.account.id)).toEqual(['a1']);
    expect(filterAccounts(rows, { search: '  ', platform: 'all' })).toHaveLength(2);
  });

  it('filters by platform', () => {
    expect(filterAccounts(rows, { search: '', platform: 'reddit' }).map((row) => row.account.id)).toEqual(['a2']);
  });
});

describe('platformFilterOptions', () => {
  it('lists "all" plus only the platforms that have an account, with real counts', () => {
    const rows = accountRows([account({ id: 'a1' }), account({ id: 'a2' }), account({ id: 'a3', platform: 'reddit' })]);

    expect(platformFilterOptions(rows)).toEqual([
      { value: 'all', label: 'All platforms', count: 3 },
      { value: 'bluesky', label: 'Bluesky', count: 2 },
      { value: 'reddit', label: 'Reddit', count: 1 },
    ]);
  });
});

describe('socialsKpis', () => {
  it('states the ratio, the coverage and the platform constraint', () => {
    const kpis = socialsKpis({
      accounts: [account(), account({ id: 'a2', platform: 'reddit', status: 'needs_reauth', name: 'Docs' })],
      summary: SUMMARY,
      platforms: PLATFORMS,
    });

    expect(kpis.map((kpi) => kpi.id)).toEqual(['connected', 'audience', 'platforms', 'queued']);
    expect(kpis[0]).toMatchObject({ value: '1/2', tone: 'amber', share: 0.5 });
    // The failing account is named rather than left to be guessed from an amber card.
    expect(kpis[0]?.caption).toContain('Docs');
    expect(kpis[1]).toMatchObject({ value: '1.2k', caption: 'Reported by 1 of 2 accounts', tone: 'accent' });
    expect(kpis[2]).toMatchObject({ value: '1/2', caption: 'Connectable here: Bluesky', share: 0.5 });
  });

  it('gives the audience card no bar, because it has no denominator', () => {
    const kpis = socialsKpis({ accounts: [account()], summary: SUMMARY, platforms: PLATFORMS });

    expect(kpis[1]?.share).toBeUndefined();
  });

  it('reads a dash and a reason when no platform reports an audience', () => {
    const kpis = socialsKpis({
      accounts: [account({ platform: 'reddit' })],
      summary: { ...SUMMARY, followers: 0, followersReportedBy: 0 },
      platforms: PLATFORMS,
    });

    expect(kpis[1]).toMatchObject({
      value: '—',
      caption: 'No connected platform reports a follower count',
    });
  });

  it('says so when the summary has not arrived, instead of showing zero', () => {
    const kpis = socialsKpis({ accounts: [], summary: undefined, platforms: [] });

    expect(kpis[1]).toMatchObject({ value: '—', caption: 'Reading the summary…' });
    expect(kpis[0]).toMatchObject({ value: '0/0', tone: 'muted', caption: 'No account connected yet' });
    expect(kpis[2]).toMatchObject({ value: '0/0', caption: 'Nothing can connect from this build' });
  });
});
