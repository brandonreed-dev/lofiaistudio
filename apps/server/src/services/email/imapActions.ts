/**
 * imapActions.ts
 *
 * Writes user actions back to the mailbox.
 *
 * Marking a message read, starring it or moving it used to only touch the local
 * copy, so the next sync (poll or IDLE) restored the server's flags and the
 * change silently reverted. Everything here talks to the mailbox the message
 * actually lives in — `providerFolder` — because a UID is only unique inside one
 * mailbox, and it addresses the exact UID the sync stored.
 *
 * Failures never throw: an action the server refuses returns
 * `{ applied: false, warning }`, so the caller can keep the local change and tell
 * the user why the mailbox did not follow.
 */

import { simpleParser } from 'mailparser';
import type { EmailAccountConfig, InboxFolder, InboxMessage } from '@lofiaistudio/shared';
import { IMAP_SYNC_TIMEOUT_MS, createImapSession, describeImapFailure } from './imapClient.js';
import type { ImapSession } from './imapClient.js';
import { emailOAuthService } from './emailOAuth.js';
import { preferredPathFor } from './imapFolders.js';

/** The part of a stored message an action needs. */
export type ActionTarget = Pick<InboxMessage, 'providerUid' | 'providerFolder' | 'folder'>;

export interface MailboxActionOutcome {
  /** True when the mailbox accepted the change. */
  applied: boolean;
  /** Why the mailbox did not accept it (missing UID, no such folder, server error). */
  warning?: string;
}

/**
 * Run one action against the account, always closing the socket.
 *
 * The token is refreshed first: an action is often the first thing an account
 * does in hours, and a stale bearer token would look like a user error.
 */
async function withSession<T>(
  account: EmailAccountConfig,
  run: (session: ImapSession) => Promise<T>
): Promise<T> {
  const { account: fresh } = await emailOAuthService.ensureFreshToken(account);
  const session = createImapSession(fresh, { timeoutMs: IMAP_SYNC_TIMEOUT_MS });
  try {
    await session.connect();
    return await run(session);
  } finally {
    await session.close();
  }
}

/** The mailbox a stored message lives in, falling back to its folder's mailbox. */
async function mailboxFor(session: ImapSession, message: ActionTarget): Promise<string | undefined> {
  if (message.providerFolder) return message.providerFolder;
  return preferredPathFor(message.folder, await session.list());
}

const NO_UID_WARNING = 'This message was stored without an IMAP id, so only the local copy can be changed.';

/** Add/remove flags on one message: `\Seen` for read, `\Flagged` for starred. */
export async function applyMessageFlags(
  account: EmailAccountConfig,
  message: ActionTarget,
  change: { add?: string[]; remove?: string[] }
): Promise<MailboxActionOutcome> {
  if (!message.providerUid) return { applied: false, warning: NO_UID_WARNING };

  try {
    return await withSession(account, async (session) => {
      const mailbox = await mailboxFor(session, message);
      if (!mailbox) return { applied: false, warning: `This mailbox has no folder for ${message.folder}.` };

      const lock = await session.getMailboxLock(mailbox);
      try {
        const uid = Number(message.providerUid);
        if (change.add?.length) await session.messageFlagsAdd(uid, change.add);
        if (change.remove?.length) await session.messageFlagsRemove(uid, change.remove);
        return { applied: true };
      } finally {
        lock.release();
      }
    });
  } catch (error) {
    return { applied: false, warning: describeImapFailure(error) };
  }
}

/**
 * Move a message to one of the standard folders.
 *
 * Uses `MOVE` when the server advertises it and copy-then-delete otherwise,
 * because a mailbox that refuses MOVE should still be usable.
 */
export async function moveMessageToFolder(
  account: EmailAccountConfig,
  message: ActionTarget,
  destination: InboxFolder
): Promise<MailboxActionOutcome & { destinationPath?: string }> {
  if (!message.providerUid) return { applied: false, warning: NO_UID_WARNING };

  try {
    return await withSession(account, async (session) => {
      const mailboxes = await session.list();
      const source = message.providerFolder ?? preferredPathFor(message.folder, mailboxes);
      const destinationPath = preferredPathFor(destination, mailboxes);

      if (!source) return { applied: false, warning: `This mailbox has no folder for ${message.folder}.` };
      if (!destinationPath) {
        return { applied: false, warning: `This mailbox has no ${destination} folder to move the message into.` };
      }
      if (source === destinationPath) return { applied: true, destinationPath };

      const lock = await session.getMailboxLock(source);
      try {
        const uid = Number(message.providerUid);
        if (session.hasCapability('MOVE')) {
          const moved = await session.messageMove(uid, destinationPath);
          if (!moved) return { applied: false, warning: 'The server refused to move the message.' };
          return { applied: true, destinationPath };
        }

        const copied = await session.messageCopy(uid, destinationPath);
        if (!copied) return { applied: false, warning: 'The server refused to copy the message.' };
        await session.messageDelete(uid);
        return { applied: true, destinationPath };
      } finally {
        lock.release();
      }
    });
  } catch (error) {
    return { applied: false, warning: describeImapFailure(error) };
  }
}

export interface MessageAttachment {
  filename: string;
  mimeType: string;
  content: Buffer;
}

export interface AttachmentResult {
  attachment?: MessageAttachment;
  warning?: string;
}

/**
 * Pull one attachment off the server on demand.
 *
 * Attachment *metadata* is stored with the message; the bytes never are —
 * caching every attachment of every message would bloat the local database, so
 * the message is re-fetched and parsed when the user actually downloads one.
 */
export async function fetchMessageAttachment(
  account: EmailAccountConfig,
  message: ActionTarget,
  index: number
): Promise<AttachmentResult> {
  if (!message.providerUid) {
    return { warning: 'This message was stored without an IMAP id, so its attachments cannot be retrieved.' };
  }

  try {
    return await withSession(account, async (session) => {
      const mailbox = await mailboxFor(session, message);
      if (!mailbox) return { warning: `This mailbox has no folder for ${message.folder}.` };

      const lock = await session.getMailboxLock(mailbox);
      try {
        const fetched = await session.fetchByUid(Number(message.providerUid), { source: true });
        if (!fetched?.source) return { warning: 'That message is no longer on the server.' };

        const parsed = await simpleParser(fetched.source);
        const attachment = (parsed.attachments || [])[index];
        if (!attachment) return { warning: `That message has no attachment #${index + 1}.` };

        return {
          attachment: {
            filename: attachment.filename || `attachment-${index + 1}`,
            mimeType: attachment.contentType || 'application/octet-stream',
            content: attachment.content,
          },
        };
      } finally {
        lock.release();
      }
    });
  } catch (error) {
    return { warning: describeImapFailure(error) };
  }
}
