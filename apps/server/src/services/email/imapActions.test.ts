import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailAccountConfig, InboxFolder } from '@lofiaistudio/shared';

/**
 * Writes user actions back to the mailbox.
 *
 * The rule this module exists for is that a failure is an **outcome, not an exception**: the local
 * copy has already changed, so the caller keeps it and tells the user why the mailbox did not
 * follow. Every branch below therefore returns `{ applied: false, warning }` rather than throwing.
 *
 * The session is the injected seam (`createImapSession`), so no test touches a mailbox: the
 * behaviour under test is the decision (which mailbox, which capability, which warning), not the
 * IMAP protocol.
 */
const session = vi.hoisted(() => ({
  connect: vi.fn(),
  close: vi.fn(),
  list: vi.fn(),
  getMailboxLock: vi.fn(),
  hasCapability: vi.fn(),
  messageFlagsAdd: vi.fn(),
  messageFlagsRemove: vi.fn(),
  messageMove: vi.fn(),
  messageCopy: vi.fn(),
  messageDelete: vi.fn(),
  release: vi.fn(),
}));

vi.mock('./imapClient.js', () => ({
  IMAP_SYNC_TIMEOUT_MS: 1_000,
  createImapSession: () => session,
  describeImapFailure: (error: unknown) => `refused: ${error instanceof Error ? error.message : 'unknown'}`,
}));

vi.mock('./emailOAuth.js', () => ({
  emailOAuthService: { ensureFreshToken: async (account: unknown) => ({ account }) },
}));

const { applyMessageFlags, moveMessageToFolder } = await import('./imapActions.js');

const account = { id: 'acct-1', email: 'ada@example.com' } as EmailAccountConfig;

/** A message the sync stored, living in `INBOX`. */
const message = { providerUid: '42', providerFolder: 'INBOX', folder: 'inbox' as InboxFolder };

beforeEach(() => {
  vi.resetAllMocks();
  session.list.mockResolvedValue([
    { path: 'INBOX', specialUse: '\\Inbox' },
    { path: 'Archive', specialUse: '\\Archive' },
    { path: 'Trash', specialUse: '\\Trash' },
  ]);
  session.getMailboxLock.mockResolvedValue({ release: session.release });
  session.hasCapability.mockReturnValue(true);
  session.messageMove.mockResolvedValue(true);
  session.messageCopy.mockResolvedValue(true);
});

describe('applyMessageFlags', () => {
  it('refuses a message stored without an IMAP id, without opening a session', async () => {
    const outcome = await applyMessageFlags(account, { ...message, providerUid: undefined }, { add: ['\\Seen'] });

    expect(outcome.applied).toBe(false);
    expect(outcome.warning).toContain('without an IMAP id');
    expect(session.connect).not.toHaveBeenCalled();
  });

  it('adds and removes flags on the mailbox the message lives in, then closes the socket', async () => {
    const outcome = await applyMessageFlags(account, message, { add: ['\\Seen'], remove: ['\\Flagged'] });

    expect(outcome.applied).toBe(true);
    expect(session.getMailboxLock).toHaveBeenCalledWith('INBOX');
    expect(session.messageFlagsAdd).toHaveBeenCalledWith(42, ['\\Seen']);
    expect(session.messageFlagsRemove).toHaveBeenCalledWith(42, ['\\Flagged']);
    // The lock is released and the socket closed even on the happy path.
    expect(session.release).toHaveBeenCalled();
    expect(session.close).toHaveBeenCalled();
  });

  it('answers a refused flag write as a warning, never a throw', async () => {
    // imapflow rejects rather than returning false, so this is the shape a refusal takes.
    session.messageFlagsAdd.mockRejectedValue(new Error('Cannot change flags'));

    const outcome = await applyMessageFlags(account, message, { add: ['\\Seen'] });

    expect(outcome).toMatchObject({ applied: false });
    expect(outcome.warning).toContain('refused: Cannot change flags');
    expect(session.close).toHaveBeenCalled();
  });

  it('names the missing folder when the mailbox has none for it', async () => {
    session.list.mockResolvedValue([]);

    const outcome = await applyMessageFlags(
      account,
      { providerUid: '42', folder: 'archive' as InboxFolder },
      { add: ['\\Seen'] },
    );

    expect(outcome).toMatchObject({ applied: false });
    expect(outcome.warning).toContain('no folder for archive');
  });

  it('reports the account-level failure as a warning rather than failing the caller', async () => {
    session.connect.mockRejectedValue(new Error('AUTHENTICATE failed'));

    const outcome = await applyMessageFlags(account, message, { add: ['\\Seen'] });

    expect(outcome).toMatchObject({ applied: false });
    expect(outcome.warning).toContain('refused: AUTHENTICATE failed');
  });
});

describe('moveMessageToFolder', () => {
  it('uses MOVE when the server advertises it', async () => {
    session.hasCapability.mockReturnValue(true);

    const outcome = await moveMessageToFolder(account, message, 'archive');

    expect(session.messageMove).toHaveBeenCalledWith(42, 'Archive');
    expect(session.messageCopy).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ applied: true, destinationPath: 'Archive' });
  });

  it('falls back to copy-then-delete when MOVE is not advertised', async () => {
    // The rule the module exists to keep: a mailbox that refuses MOVE is still usable.
    session.hasCapability.mockReturnValue(false);

    const outcome = await moveMessageToFolder(account, message, 'archive');

    expect(session.messageMove).not.toHaveBeenCalled();
    expect(session.messageCopy).toHaveBeenCalledWith(42, 'Archive');
    expect(session.messageDelete).toHaveBeenCalledWith(42);
    expect(outcome.applied).toBe(true);
  });

  it('stops after a refused copy rather than deleting the only copy', async () => {
    session.hasCapability.mockReturnValue(false);
    session.messageCopy.mockResolvedValue(false);

    const outcome = await moveMessageToFolder(account, message, 'archive');

    expect(outcome).toMatchObject({ applied: false });
    expect(outcome.warning).toContain('refused to copy');
    // The crucial half: nothing was deleted, so the message still exists.
    expect(session.messageDelete).not.toHaveBeenCalled();
  });

  it('treats a move to the folder it is already in as done, without touching the mailbox', async () => {
    const outcome = await moveMessageToFolder(account, { ...message, providerFolder: 'Archive' }, 'archive');

    expect(outcome).toMatchObject({ applied: true, destinationPath: 'Archive' });
    expect(session.messageMove).not.toHaveBeenCalled();
    expect(session.messageCopy).not.toHaveBeenCalled();
  });

  it('names the missing destination folder instead of moving somewhere arbitrary', async () => {
    session.list.mockResolvedValue([{ path: 'INBOX', specialUse: '\\Inbox' }]);

    const outcome = await moveMessageToFolder(account, message, 'archive');

    expect(outcome).toMatchObject({ applied: false });
    expect(outcome.warning).toContain('no archive folder');
    expect(session.messageMove).not.toHaveBeenCalled();
  });

  it('refuses a message with no IMAP id without opening a session', async () => {
    const outcome = await moveMessageToFolder(account, { ...message, providerUid: undefined }, 'archive');

    expect(outcome.applied).toBe(false);
    expect(session.connect).not.toHaveBeenCalled();
  });
});
