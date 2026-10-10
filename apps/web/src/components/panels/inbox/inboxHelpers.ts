import { Archive, FileText, Inbox, Mail, MessageSquare, Rss, Send, Star, Trash2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { EmailAccountConfig, InboxFolder, InboxMessage, InboxSummary } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';

/**
 * Pure derivation helpers for the Inbox panel.
 *
 * Kept free of store/DOM side effects so they can be unit tested directly (see
 * `inboxHelpers.test.ts`), mirroring the `historyFilter.ts` convention used by
 * the audio/image/video panels.
 */

// ── Provider presentation ──

export interface ProviderMeta {
  icon: LucideIcon;
  label: string;
  color: string;
}

export const PROVIDER_META: Record<string, ProviderMeta> = {
  email: { icon: Mail, label: 'Email', color: '#6366f1' },
  gmail: { icon: Mail, label: 'Gmail', color: '#ea4335' },
  'apple-mail': { icon: Mail, label: 'Apple Mail', color: '#a2aaad' },
  outlook: { icon: Mail, label: 'Outlook', color: '#0f6cbd' },
  yahoo: { icon: Mail, label: 'Yahoo Mail', color: '#6001d2' },
  icloud: { icon: Mail, label: 'iCloud Mail', color: '#3693f3' },
  reddit: { icon: Rss, label: 'Reddit', color: '#ff4500' },
  x: { icon: MessageSquare, label: 'X', color: '#1da1f2' },
  youtube: { icon: MessageSquare, label: 'YouTube', color: '#ff0000' },
  slack: { icon: MessageSquare, label: 'Slack', color: '#4a154b' },
  discord: { icon: MessageSquare, label: 'Discord', color: '#5865f2' },
  telegram: { icon: MessageSquare, label: 'Telegram', color: '#26a5e4' },
};

/** Fallback used for providers that have no bespoke branding yet. */
export const DEFAULT_PROVIDER_META: ProviderMeta = PROVIDER_META.email!;

/**
 * Resolve branding for a provider id. Always returns a usable value so an
 * unknown/legacy provider id can never crash a render (previously
 * `PROVIDER_META[account.provider].color` threw for `outlook` rows).
 */
export function resolveProviderMeta(provider?: string | null): ProviderMeta {
  if (!provider) return DEFAULT_PROVIDER_META;
  return PROVIDER_META[provider] ?? DEFAULT_PROVIDER_META;
}

// ── Folders ──

export interface FolderMeta {
  icon: LucideIcon;
  label: string;
}

/** Display order of the folder strip. */
export const FOLDER_ORDER: InboxFolder[] = ['inbox', 'sent', 'drafts', 'starred', 'archive', 'trash'];

export const FOLDER_META: Record<InboxFolder, FolderMeta> = {
  inbox: { icon: Inbox, label: 'Inbox' },
  sent: { icon: Send, label: 'Sent' },
  drafts: { icon: FileText, label: 'Drafts' },
  starred: { icon: Star, label: 'Starred' },
  archive: { icon: Archive, label: 'Archive' },
  trash: { icon: Trash2, label: 'Trash' },
};

// ── Message derivation ──

type SearchableMessage = Pick<InboxMessage, 'from' | 'subject' | 'snippet' | 'body'>;

/** Case-insensitive search across sender, subject, snippet and body. */
export function filterMessages<T extends Partial<SearchableMessage>>(messages: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return messages;
  return messages.filter((message) => {
    const haystack = [message.from, message.subject, message.snippet, message.body]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

/** Normalise the `aiTags` field, which the server may store as JSON text. */
export function messageTags(message: { aiTags?: string[] | string }): string[] {
  if (!message.aiTags) return [];
  if (Array.isArray(message.aiTags)) return message.aiTags;
  try {
    const parsed: unknown = JSON.parse(message.aiTags);
    return Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === 'string') : [];
  } catch {
    return [];
  }
}

export function unreadCount(messages: Array<{ read?: boolean }>): number {
  return messages.filter((message) => !message.read).length;
}

/**
 * Unread badge value taken from the authoritative server summary.
 * `accountId === null` means the aggregate "All accounts" row.
 */
export function unreadForAccount(summary: InboxSummary | null, accountId: string | null): number {
  if (!summary) return 0;
  if (!accountId) return summary.totalUnread;
  return summary.accounts.find((account) => account.accountId === accountId)?.unread ?? 0;
}

// ── Account status ──

export interface InboxSyncStatus {
  syncing: boolean;
  lastResult?: string;
}

export interface AccountStatusMeta {
  dotColor: string;
  tone: 'ok' | 'syncing' | 'auth' | 'error';
  title: string;
  detail?: string;
}

const STATUS_COLORS = {
  ok: '#22c55e',
  syncing: '#f59e0b',
  auth: '#f59e0b',
  error: '#ef4444',
} as const;

/**
 * Presentation for one account row. Sync progress wins, then an explicit auth
 * problem, then the stored connection status — and a sync error is always
 * surfaced instead of being swallowed behind a "+0 new" line.
 */
export function accountStatusMeta(
  account: Pick<EmailAccountConfig, 'status' | 'lastError' | 'lastSyncAt'>,
  status?: InboxSyncStatus,
): AccountStatusMeta {
  if (status?.syncing) {
    return { dotColor: STATUS_COLORS.syncing, tone: 'syncing', title: 'Syncing', detail: 'Syncing…' };
  }

  if (account.status === 'needs_auth') {
    return {
      dotColor: STATUS_COLORS.auth,
      tone: 'auth',
      title: account.lastError ?? 'Sign-in required',
      detail: account.lastError ?? 'Sign in again to reconnect',
    };
  }

  if (account.status === 'connected') {
    return {
      dotColor: STATUS_COLORS.ok,
      tone: 'ok',
      title: account.lastSyncAt ? `Last sync ${new Date(account.lastSyncAt).toLocaleString()}` : 'Connected',
      ...defined('detail', status?.lastResult),
    };
  }

  const error = account.lastError ?? status?.lastResult;
  return {
    dotColor: STATUS_COLORS.error,
    tone: 'error',
    title: error ?? 'Not connected',
    detail: error ?? 'Not connected',
  };
}

// ── Scheduled mail ──

/**
 * The queued emails worth showing: pending only, soonest first. Sent and failed
 * ones are history — the panel counts them, it does not offer to edit them.
 */
export function pendingScheduledEmails<T extends { status: string; scheduledAt: string }>(emails: T[]): T[] {
  return emails.filter((email) => email.status === 'pending').sort((a, b) => (a.scheduledAt < b.scheduledAt ? -1 : 1));
}

/**
 * Row subtitle for a queued email: when it goes out, and how far away that is —
 * "in 2 minutes" is far more useful than an ISO timestamp.
 */
export function describeScheduledEmail(
  email: { scheduledAt: string; status?: string; error?: string },
  now: Date = new Date(),
): string {
  const when = new Date(email.scheduledAt);
  if (Number.isNaN(when.getTime())) return 'Unknown send time';

  const minutes = Math.round((when.getTime() - now.getTime()) / 60_000);
  const relative =
    minutes <= 0
      ? 'any moment'
      : minutes < 60
        ? `in ${minutes} min`
        : minutes < 1440
          ? `in ${Math.round(minutes / 60)} h`
          : `in ${Math.round(minutes / 1440)} d`;

  const label = `${when.toLocaleString()} (${relative})`;
  if (email.status === 'failed') return `${label} — failed: ${email.error ?? 'unknown error'}`;
  return label;
}

// ── Keyboard ──

/** True when a keystroke belongs to a text field rather than the panel. */
export function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}
