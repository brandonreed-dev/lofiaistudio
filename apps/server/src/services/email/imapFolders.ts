/**
 * imapFolders.ts
 *
 * IMAP mailbox paths → the six folders the panel shows, and which of them a
 * sync should pull.
 *
 * Pure and dependency-free on purpose: the mapping decides whether a message
 * lands in Inbox/Sent/Drafts/Archive/Trash, so it is unit tested directly
 * (`imapFolders.test.ts`) instead of only being exercised through a socket.
 *
 * Three provider quirks drive the design:
 * - Folder names are localized and provider-specific ("Sent Items" on Exchange,
 *   "[Gmail]/Sent Mail" on Gmail, "Gesendet" on a German server), so a mailbox
 *   advertises its role with a SPECIAL-USE attribute (RFC 6154) when it can and
 *   we fall back to matching lower-cased substrings of the name.
 * - **`starred` is a flag, not a folder.** Gmail happens to expose
 *   `[Gmail]/Starred`, Outlook exposes nothing of the sort, so the panel's
 *   Starred view is served by the `\Flagged` flag (see the messages route) and
 *   `starred` is never a sync target.
 * - **Mirrors are skipped.** `\All` ("[Gmail]/All Mail") holds a copy of every
 *   message in every other mailbox, so syncing it would store the whole account
 *   twice and make folder moves ambiguous.
 */

import type { InboxFolder } from '@lofiaistudio/shared';

/** The one mailbox every account has. */
export const INBOX_PATH = 'INBOX';

/** Defaults: the inbox is what people read, the others are for lookup. */
export const DEFAULT_INBOX_LIMIT = 100;
export const DEFAULT_FOLDER_LIMIT = 25;

/** A mailbox as `list()` reports it: a path, plus its role when advertised. */
export interface ImapMailboxRef {
  path: string;
  /** SPECIAL-USE attribute as advertised, e.g. `\Sent` (RFC 6154). */
  specialUse?: string;
}

/**
 * Folders that hold real mail and are worth pulling, in the order they are
 * planned. `starred` is deliberately absent: it is a flag (`\Flagged`) that
 * appears on messages wherever they already live, so syncing it as a folder
 * would store the same conversation twice.
 */
const SYNC_TARGET_ORDER: InboxFolder[] = ['sent', 'drafts', 'archive', 'trash'];

/** SPECIAL-USE attribute → folder. `\All`, `\Flagged` and `\Important` are mirrors/flags. */
const SPECIAL_USE_FOLDERS: Record<string, InboxFolder> = {
  '\\sent': 'sent',
  '\\drafts': 'drafts',
  '\\archive': 'archive',
  '\\trash': 'trash',
  '\\junk': 'trash',
};

/**
 * Which standard folder a mailbox path belongs to, from its name alone.
 *
 * Checked in order, because the words overlap: "Deleted Items" is trash even
 * though it is not called Trash, and "[Gmail]/All Mail" is the archive.
 */
export function mapImapFolder(path: string): InboxFolder {
  const lower = path.toLowerCase();
  if (lower.includes('sent')) return 'sent';
  if (lower.includes('draft')) return 'drafts';
  if (lower.includes('trash') || lower.includes('bin') || lower.includes('deleted')) return 'trash';
  if (lower.includes('junk') || lower.includes('spam')) return 'trash';
  if (lower.includes('archive') || lower.includes('all mail')) return 'archive';
  if (lower.includes('starred') || lower.includes('flagged')) return 'starred';
  return 'inbox';
}

/** Resolve a mailbox to its folder, trusting an advertised role over the name. */
export function folderForMailbox(mailbox: ImapMailboxRef): InboxFolder {
  if (mailbox.path.toUpperCase() === INBOX_PATH) return 'inbox';
  const specialUse = mailbox.specialUse?.toLowerCase();
  if (specialUse && SPECIAL_USE_FOLDERS[specialUse]) return SPECIAL_USE_FOLDERS[specialUse];
  return mapImapFolder(mailbox.path);
}

/**
 * True for a mailbox that mirrors the others (Gmail's `[Gmail]/All Mail`) and
 * therefore must never be synced as if it were its own folder.
 */
export function isMirrorMailbox(mailbox: ImapMailboxRef): boolean {
  if (mailbox.specialUse?.toLowerCase() === '\\all') return true;
  return mailbox.path.toLowerCase().includes('all mail');
}

/** True when a mailbox is a special folder worth pulling on its own. */
export function isSyncableFolder(mailbox: ImapMailboxRef): boolean {
  if (mailbox.path.toUpperCase() === INBOX_PATH) return true;
  if (isMirrorMailbox(mailbox)) return false;
  return SYNC_TARGET_ORDER.includes(folderForMailbox(mailbox));
}

export interface SyncFolderTarget {
  /** Path to select over IMAP. */
  path: string;
  /** Folder the fetched messages are stored under. */
  folder: InboxFolder;
  /** How many of the newest messages to pull from it. */
  limit: number;
}

export interface SyncFolderLimits {
  inbox?: number;
  other?: number;
}

/**
 * Decide which mailboxes one sync pass should visit.
 *
 * The inbox always comes first (it is what the user sees when a sync finishes),
 * then the first mailbox found for each special folder. Mailboxes that merely
 * fall back to `inbox` — "Important", "Conversation History", a nested folder
 * called "Work" — are deliberately skipped: mixing them into the inbox view
 * would show the same conversation in two places.
 */
export function planSyncFolders(
  mailboxes: Array<string | ImapMailboxRef>,
  limits: SyncFolderLimits = {}
): SyncFolderTarget[] {
  const refs = mailboxes.map((mailbox) => (typeof mailbox === 'string' ? { path: mailbox } : mailbox));
  const inboxLimit = limits.inbox ?? DEFAULT_INBOX_LIMIT;
  const otherLimit = limits.other ?? DEFAULT_FOLDER_LIMIT;

  const targets: SyncFolderTarget[] = [{ path: INBOX_PATH, folder: 'inbox', limit: inboxLimit }];
  const taken = new Set<InboxFolder>(['inbox']);

  for (const folder of SYNC_TARGET_ORDER) {
    if (taken.has(folder)) continue;
    const mailbox = refs.find(
      (candidate) =>
        candidate.path.toUpperCase() !== INBOX_PATH &&
        !isMirrorMailbox(candidate) &&
        folderForMailbox(candidate) === folder
    );
    if (!mailbox) continue;
    taken.add(folder);
    targets.push({ path: mailbox.path, folder, limit: otherLimit });
  }

  return targets;
}

/**
 * The mailbox a folder action (move, flag) should be applied in.
 *
 * Returns `undefined` for `starred`, which has no mailbox on most servers — the
 * flag is written on the message wherever it already lives.
 */
export function preferredPathFor(
  folder: InboxFolder,
  mailboxes: Array<string | ImapMailboxRef>
): string | undefined {
  const refs = mailboxes.map((mailbox) => (typeof mailbox === 'string' ? { path: mailbox } : mailbox));
  if (folder === 'inbox') return INBOX_PATH;
  if (folder === 'starred') return refs.find((mailbox) => folderForMailbox(mailbox) === 'starred')?.path;
  return refs.find(
    (mailbox) =>
      mailbox.path.toUpperCase() !== INBOX_PATH &&
      !isMirrorMailbox(mailbox) &&
      folderForMailbox(mailbox) === folder
  )?.path;
}
