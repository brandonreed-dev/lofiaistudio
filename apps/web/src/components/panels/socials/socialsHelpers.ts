import type { SocialAccount, SocialPlatform, SocialPlatformDef, SocialSummary } from '@lofiaistudio/shared';
import { platformColour, platformLabel, STATUS_META } from './socialsCatalog';
import { queueCaption } from './socialsPanelHelpers';
import type { AccountRow, SocialsFilters, SocialsKpi } from './types';

/**
 * The Socials panel's pure logic: rows, filters and the measured figures.
 *
 * Everything here is a function of data, so it is unit-tested without a DOM — the rule
 * `docs/context/panel-refactor-pattern.md` sets (pure logic extracted next to its test,
 * components only wire state into it).
 */

/**
 * A compact count (`12.4k`), for an audience figure.
 *
 * Never rounds a real zero into a dash: `0` is a measurement when a platform reports it,
 * and `—` means the platform reports nothing at all — the distinction the whole panel is
 * built around (`docs/refactor/06-conventions.md` §8).
 */
export function formatCount(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) < 1_000) return String(value);
  if (Math.abs(value) < 1_000_000) return `${trimZero((value / 1_000).toFixed(1))}k`;
  return `${trimZero((value / 1_000_000).toFixed(1))}m`;
}

function trimZero(text: string): string {
  return text.replace(/\.0$/, '');
}

/**
 * Project stored accounts into the shape every part renders.
 *
 * Both fallbacks matter. A `status` outside the union (a row written by an older build,
 * or an import) reads as *Not checked* rather than leaving the card blank, and a platform
 * the union does not know still gets a label and a swatch — the "a partial row is a valid
 * row" rule `docs/agents.md` sets out.
 */
export function accountRows(accounts: SocialAccount[]): AccountRow[] {
  return accounts.map((account) => {
    const meta = STATUS_META[account.status] ?? STATUS_META.unchecked;
    return {
      account,
      platformLabel: platformLabel(account.platform),
      colour: platformColour(account.platform),
      statusLabel: meta.label,
      statusTone: meta.tone,
      // An unreported follower count is `—`, never `0`: Reddit reports karma, and a `0`
      // there would be a claim about an audience.
      audience: typeof account.followersCount === 'number' ? formatCount(account.followersCount) : '—',
      // The server's own words first (it knows why the last call failed), then the
      // status's sentence.
      detail: account.lastError ?? meta.caption,
    };
  });
}

/** Apply the two filters. Search covers the label, the handle and the platform's name. */
export function filterAccounts(rows: AccountRow[], filters: SocialsFilters): AccountRow[] {
  const term = filters.search.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.platform !== 'all' && row.account.platform !== filters.platform) return false;
    if (!term) return true;
    return [row.account.name, row.account.handle, row.platformLabel].some((value) =>
      value.toLowerCase().includes(term),
    );
  });
}

/** The platform chips, with real counts and only the platforms that have an account. */
export function platformFilterOptions(
  rows: AccountRow[],
): { value: SocialPlatform | 'all'; label: string; count: number }[] {
  const counts = new Map<SocialPlatform, { label: string; count: number }>();
  for (const row of rows) {
    const existing = counts.get(row.account.platform);
    counts.set(row.account.platform, {
      label: row.platformLabel,
      count: (existing?.count ?? 0) + 1,
    });
  }

  return [
    { value: 'all', label: 'All platforms', count: rows.length },
    ...[...counts.entries()].map(([value, entry]) => ({ value, label: entry.label, count: entry.count })),
  ];
}

/**
 * The KPI row.
 *
 * **Three cards, not the mock's four, and each one is measured.** The mock's "Avg
 * engagement" needs per-post engagement, which arrives with the publishing pass; its
 * "Inbound queue" needs a sync, which arrives with the feed. Adding either now would be a
 * card that can only ever read zero — the failure the Storage docs name ("a figure that
 * appears before anything is indexed measures nothing").
 *
 * The card that replaces them is **Platforms available**, which makes the panel's central
 * constraint visible at the top: `1/8` on this build, with each blocker explained on its
 * own tile.
 */
export function socialsKpis(input: {
  accounts: SocialAccount[];
  summary: SocialSummary | undefined;
  platforms: SocialPlatformDef[];
}): SocialsKpi[] {
  const { accounts, summary, platforms } = input;

  const total = accounts.length;
  const connected = accounts.filter((account) => account.status === 'connected').length;
  const attention = accounts.filter((account) => account.status !== 'connected');
  const implemented = platforms.filter((platform) => platform.implemented);

  const connectedCaption = !total
    ? 'No account connected yet'
    : attention.length
      ? `Needs attention: ${attention.map((account) => account.name).join(', ')}`
      : 'Every connected account answers';

  const audienceCaption = !summary
    ? 'Reading the summary…'
    : summary.followersReportedBy === 0
      ? 'No connected platform reports a follower count'
      : `Reported by ${summary.followersReportedBy} of ${summary.totalAccounts} account${
          summary.totalAccounts === 1 ? '' : 's'
        }`;

  return [
    {
      id: 'connected',
      label: 'Connected',
      value: `${connected}/${total}`,
      caption: connectedCaption,
      tone: total === 0 ? 'muted' : attention.length ? 'amber' : 'green',
      // A denominator exists, so a bar is honest here.
      share: total ? connected / total : 0,
    },
    {
      id: 'audience',
      label: 'Audience',
      value: summary && summary.followersReportedBy > 0 ? formatCount(summary.followers) : '—',
      caption: audienceCaption,
      tone: 'accent',
      // No denominator: `—` rather than a bar drawn against nothing.
    },
    {
      id: 'platforms',
      label: 'Platforms available',
      value: `${implemented.length}/${platforms.length}`,
      caption: implemented.length
        ? `Connectable here: ${implemented.map((platform) => platform.label).join(', ')}`
        : 'Nothing can connect from this build',
      tone: 'blue',
      share: platforms.length ? implemented.length / platforms.length : 0,
    },
    {
      id: 'queued',
      label: 'Queued',
      value: summary ? String(summary.scheduledPosts) : '—',
      caption: summary ? queueCaption(summary) : 'Reading the queue…',
      tone: 'blue',
      // A count of rows: `0` is a real zero, so it renders as one rather than as a dash.
    },
  ];
}
