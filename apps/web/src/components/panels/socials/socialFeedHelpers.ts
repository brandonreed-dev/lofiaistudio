import type { SocialAccount, SocialInboundItem } from '@lofiaistudio/shared';
import { inboundKindMeta, platformLabel } from './socialsCatalog';
import type { InboundRow } from './types';

/**
 * The inbound feed's derivations.
 *
 * Pure, and separate from the tab that draws them, so the rules that matter are testable: newest
 * first, an unread count that cannot drift from the list, and an age that degrades to `—` rather than
 * to `NaN` when the platform hands us a timestamp we cannot read.
 */

/**
 * A relative age, coarse on purpose.
 *
 * An audience item is read to decide *whether to answer now*; the difference between 4m and 9m does
 * not change that, and a live-ticking figure would re-render the whole feed every second.
 */
export function relativeAge(iso: string | undefined, now: Date = new Date()): string {
  if (!iso) return '—';
  const stamp = Date.parse(iso);
  if (!Number.isFinite(stamp)) return '—';

  const seconds = Math.max(0, Math.round((now.getTime() - stamp) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  // Past a week the exact day is more useful than a growing count.
  return new Date(stamp).toLocaleDateString();
}

/**
 * Project stored items into the feed's rows, newest first.
 *
 * The sort is repeated here rather than trusted from the server, because the rows are also built from
 * an optimistic update after "mark read" — and a list that reorders when you mark something read is
 * worse than one that is one second stale.
 */
export function inboundRows(
  items: SocialInboundItem[],
  accounts: SocialAccount[],
  now: Date = new Date(),
): InboundRow[] {
  return [...items]
    .sort((left, right) => (right.receivedAt ?? '').localeCompare(left.receivedAt ?? ''))
    .map((item) => {
      const account = accounts.find((candidate) => candidate.id === item.accountId);
      const meta = inboundKindMeta(item.kind);
      return {
        item,
        // An account that has been disconnected still names its platform, so the item reads as
        // history rather than as an orphan.
        accountLabel: account
          ? `${platformLabel(account.platform)} · ${account.name}`
          : `Removed account (${item.accountId})`,
        platformLabel: account ? platformLabel(account.platform) : 'Unknown platform',
        kindLabel: meta.label,
        kindTone: meta.tone,
        age: relativeAge(item.receivedAt, now),
      } satisfies InboundRow;
    });
}

/** The unread count the tab strip and the KPI row share. */
export function unreadInbound(items: SocialInboundItem[]): number {
  return items.filter((item) => !item.read).length;
}

/** The feed filtered by the panel's one search box. */
export function filterInboundRows(rows: InboundRow[], search: string): InboundRow[] {
  const term = search.trim().toLowerCase();
  if (!term) return rows;
  return rows.filter((row) =>
    [row.item.author, row.item.authorHandle, row.item.body, row.accountLabel].some((value) =>
      (value ?? '').toLowerCase().includes(term),
    ),
  );
}

/**
 * The draft a Reply opens.
 *
 * A mention, then a blank line for the answer: the account's own handle is public, and starting with
 * it is what makes the resulting post reach the person in every network's semantics. The item's body
 * is not quoted — it can be long, and a post length limit is per network.
 *
 * `inboundId` is what makes the answer *traceable*: publishing stamps `repliedAt` on the item, so the
 * feed's "awaiting a reply" figure falls and the card can show it was answered.
 */
export function replyDraft(row: InboundRow): { accountIds: string[]; body: string; inboundId: string } {
  const handle = row.item.authorHandle ?? row.item.author;
  return { accountIds: [row.item.accountId], body: `@${handle} `, inboundId: row.item.id };
}
