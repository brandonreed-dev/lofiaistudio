import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailAccountConfig, InboxAccount } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * The email sync engine.
 *
 * The IMAP session is the seam: `createImapSession` is stubbed so no socket is ever opened, and the
 * messages it "fetches" are real RFC 822 buffers parsed by the real `simpleParser`. That keeps the
 * interesting half — parsing, normalising, de-duplicating, storing — under test.
 *
 * The behaviours worth pinning are the *failure* ones:
 *
 * - **one bad mailbox does not fail the sync.** Losing the inbox because "Archive" was renamed would
 *   be worse than not syncing Archive, so a folder failure becomes a line in `errors[]`;
 * - **only the inbox is fatal**, and it carries diagnostics plus an `authFailure` flag, because that
 *   flag is what triggers the refresh-and-retry;
 * - **the socket is always closed**, including on the fatal path.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-email-sync-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

const imap = vi.hoisted(() => ({ create: vi.fn(), sessions: [] as Array<Record<string, unknown>> }));

vi.mock('./imapClient.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./imapClient.js')>();
  return { ...actual, createImapSession: imap.create };
});

const { EmailSyncService } = await import('./EmailSyncService.js');
const { inboxAccountRepository, inboxMessageRepository } = await import('../repositories/index.js');

/** One RFC 822 message the parser can read. */
function rawEmail(subject: string, from = 'sender@test.dev'): Buffer {
  return Buffer.from(
    [
      `Message-ID: <${subject.replace(/\s+/g, '-')}@test.dev>`,
      `From: ${from}`,
      'To: me@test.dev',
      `Subject: ${subject}`,
      'Date: Thu, 06 Nov 2026 09:00:00 +0000',
      '',
      `Body of ${subject}`,
    ].join('\r\n'),
  );
}

interface SessionPlan {
  connect?: () => Promise<void>;
  folderFails?: boolean;
  messages?: Buffer[];
  total?: number;
}

/** A session that reports one mailbox holding `messages`. */
function planSession(plan: SessionPlan = {}) {
  const session = {
    connect: async () => {
      await plan.connect?.();
    },
    list: async () => [{ path: 'INBOX', specialUse: '\\Inbox' }],
    getMailboxLock: async () => {
      if (plan.folderFails) throw new Error('Mailbox does not exist');
      return { release: () => {} };
    },
    mailboxExists: () => plan.total ?? plan.messages?.length ?? 0,
    fetch: async function* (range: string) {
      void range;
      for (const [index, source] of (plan.messages ?? []).entries()) {
        yield { uid: index + 1, source, flags: new Set<string>(), internalDate: new Date('2026-11-06T09:00:00Z') };
      }
    },
    capabilities: () => [] as string[],
    close: async () => {},
  };
  imap.create.mockReturnValue(session);
  imap.sessions.push(session);
  return session;
}

function account(overrides: Partial<EmailAccountConfig> = {}): EmailAccountConfig {
  return {
    id: 'acct-1',
    provider: 'email',
    label: 'Work',
    email: 'me@test.dev',
    imapHost: 'imap.test.dev',
    imapPort: 993,
    imapSecurity: 'ssl',
    imapUsername: 'me@test.dev',
    imapPassword: 'pw',
    smtpHost: 'smtp.test.dev',
    smtpPort: 465,
    smtpSecurity: 'ssl',
    smtpUsername: 'me@test.dev',
    smtpPassword: 'pw',
    ...overrides,
  };
}

function seedAccount(config = account()): void {
  inboxAccountRepository.replace([config as unknown as InboxAccount]);
}

beforeEach(() => {
  inboxAccountRepository.replace([]);
  inboxMessageRepository.replace([]);
  imap.create.mockReset();
  imap.sessions.length = 0;
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

describe('syncAccount', () => {
  it('refuses an unknown account without opening a socket', async () => {
    const result = await new EmailSyncService().syncAccount('absent');

    expect(result).toMatchObject({ added: 0, updated: 0, errors: ['Account not found'] });
    expect(imap.create).not.toHaveBeenCalled();
  });

  it('parses the fetched messages, stores them, and reports the folders it synced', async () => {
    seedAccount();
    planSession({ messages: [rawEmail('First'), rawEmail('Second', 'other@test.dev')] });

    const result = await new EmailSyncService().syncAccount('acct-1', 'INBOX', 10);

    expect(result).toMatchObject({ added: 2, updated: 0, errors: [], folders: ['INBOX'] });
    const stored = inboxMessageRepository.list();
    expect(stored.map((message) => message.subject).sort()).toEqual(['First', 'Second']);
    // The raw mailbox path is mapped to the app's own folder vocabulary.
    expect(stored[0]).toMatchObject({ folder: 'inbox', read: false, providerFolder: 'INBOX' });
    // The body came through the real MIME parser, not a stub.
    expect(stored.map((message) => message.body ?? '').join(' ')).toContain('Body of First');
  });

  it('treats an unreadable mailbox as a warning, not a failed sync', async () => {
    seedAccount();
    planSession({ folderFails: true });

    const result = await new EmailSyncService().syncAccount('acct-1', 'INBOX', 10);

    expect(result.added).toBe(0);
    // The folder is named, so a user can act on it.
    expect(result.errors.join(' ')).toContain('INBOX');
    // A folder-level refusal is not an auth refusal: no refresh-and-retry.
    expect(result.authFailure).toBeFalsy();
  });

  it('reports a fatal connect failure with the account marked, and still closes the session', async () => {
    seedAccount();
    const session = planSession({
      connect: async () => {
        throw Object.assign(new Error('Invalid credentials'), { authenticationFailed: true });
      },
    });
    const closed = vi.spyOn(session, 'close');

    const result = await new EmailSyncService().syncAccount('acct-1', 'INBOX', 10);

    expect(result.added).toBe(0);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(closed).toHaveBeenCalled();

    // The row carries the failure, so the Inbox panel can show it without a second request.
    const row = inboxAccountRepository.list()[0];
    expect(row?.lastError).toBeTruthy();
  });
});

describe('getEmailAccounts', () => {
  it('lists only the mailboxes, not every inbox source', async () => {
    inboxAccountRepository.replace([
      account() as unknown as InboxAccount,
      { ...account({ id: 'acct-2', provider: 'reddit' as never }), id: 'acct-2' } as unknown as InboxAccount,
    ]);

    const accounts = new EmailSyncService().getEmailAccounts();

    expect(accounts.map((entry) => entry.id)).toEqual(['acct-1']);
  });
});
