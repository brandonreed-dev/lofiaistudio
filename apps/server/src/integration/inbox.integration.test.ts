import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from 'vitest';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';
import { apiRequest } from '../test-utils/transportAuth.js';

// Isolated config dir — set before the dynamic db import so the module captures it.
const configDir = mkdtempSync(join(tmpdir(), 'localai-inbox-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

/**
 * Stubs for the two protocol clients. The imapflow client is replaced by a fake
 * that records the options it was constructed with and can succeed, refuse
 * authentication, or fail a configurable number of connects; nodemailer's
 * transport is swapped for a switchable verifier so the SMTP leg can succeed or
 * fail on demand.
 */
const h = vi.hoisted(() => ({
  imapMode: 'auth-error' as 'auth-error' | 'success',
  smtpMode: 'ok' as 'ok' | 'disabled',
  /** Number of upcoming connect attempts that should fail with a credential error. */
  imapFailures: 0,
  imapConnects: 0,
  lastImapOptions: undefined as Record<string, unknown> | undefined,
  lastWatchedMailbox: undefined as string | undefined,
  /** Mailboxes `list()` reports, with the roles the server would advertise. */
  mailboxes: [
    { path: 'INBOX', specialUse: '\\Inbox' },
    { path: 'Sent Items', specialUse: '\\Sent' },
    { path: 'Archive', specialUse: '\\Archive' },
    { path: 'Deleted Items', specialUse: '\\Trash' },
  ] as Array<{ path: string; specialUse?: string }>,
  /** Every write the fake mailbox saw, in order, for the action assertions. */
  messageActions: [] as string[],
  /** Source of the message `fetchOne` returns (null = gone / not fetchable). */
  fetchedSource: null as Buffer | null,
  /** Whether the fake server advertises the MOVE extension. */
  hasMove: true,
  /** Messages reported by `mailbox.exists` / streamed by `fetch`. */
  messageCount: 0,
  /** RFC 822 source of those messages. */
  mailboxSource: null as Buffer | null,
}));

vi.mock('imapflow', () => {
  class FakeImapFlow {
    /** What Exchange advertises: SASL OAuth, the plaintext-login block, and MOVE. */
    capabilities = new Map<string, boolean | number>([
      ['IMAP4rev1', true],
      ['AUTH=PLAIN', true],
      ['AUTH=XOAUTH2', true],
      ['SASL-IR', true],
      ['LOGINDISABLED', true],
      ...(h.hasMove ? ([['MOVE', true]] as Array<[string, boolean]>) : []),
    ]);
    /** Mailboxes hold `h.messageCount` messages (0 in most tests). */
    get mailbox(): { exists: number } | false {
      return { exists: h.messageCount };
    }

    /**
     * Live watches keep the socket (auto-IDLE) and one-shot syncs do not. Only
     * one-shot connects are counted, so a background watch started while saving
     * an account cannot inflate the sync-path assertions below.
     */
    private readonly live: boolean;

    constructor(options: Record<string, unknown>) {
      h.lastImapOptions = options;
      this.live = options.disableAutoIdle === false;
    }

    async connect(): Promise<void> {
      if (!this.live) h.imapConnects += 1;
      if (h.imapFailures > 0) {
        h.imapFailures -= 1;
        throw credentialError('NO AUTHENTICATE failed.');
      }
      if (h.imapMode !== 'success') {
        throw credentialError('AUTHENTICATE failed. Provided authentication mechanism is not supported.');
      }
    }

    async list(): Promise<Array<{ path: string; specialUse?: string }>> {
      return h.mailboxes;
    }

    async getMailboxLock(path: string): Promise<{ release(): void }> {
      h.messageActions.push(`lock:${path}`);
      return { release: () => h.messageActions.push(`release:${path}`) };
    }

    /** Live watching selects a mailbox and subscribes to change events. */
    async mailboxOpen(path: string): Promise<{ path: string }> {
      h.lastWatchedMailbox = path;
      return { path };
    }

    on(): void {
      /* the watcher's exists/close/error handlers are never fired by the fake */
    }

    /**
     * Stream the mailbox contents: `h.messageCount` copies of `h.mailboxSource`,
     * flagged `\Seen` so the stored `read` state can be asserted.
     */
    async *fetch(): AsyncIterable<{ uid: number; source: Buffer; flags: Set<string>; internalDate: Date }> {
      if (!h.mailboxSource || h.messageCount === 0) return;
      for (let uid = 1; uid <= h.messageCount; uid++) {
        yield {
          uid,
          source: h.mailboxSource,
          flags: new Set(['\\Seen']),
          internalDate: new Date('2024-01-15T12:00:00.000Z'),
        };
      }
    }
    // ── Message actions (see imapActions.ts) ──

    async fetchOne(uid: number): Promise<{ uid: number; source: Buffer } | false> {
      h.messageActions.push(`fetch:${uid}`);
      return h.fetchedSource ? { uid, source: h.fetchedSource } : false;
    }

    async messageFlagsAdd(uid: number, flags: string[]): Promise<boolean> {
      h.messageActions.push(`add:${uid}:${flags.join(',')}`);
      return true;
    }

    async messageFlagsRemove(uid: number, flags: string[]): Promise<boolean> {
      h.messageActions.push(`remove:${uid}:${flags.join(',')}`);
      return true;
    }

    async messageMove(uid: number, destination: string): Promise<boolean> {
      h.messageActions.push(`move:${uid}:${destination}`);
      return true;
    }

    async messageCopy(uid: number, destination: string): Promise<boolean> {
      h.messageActions.push(`copy:${uid}:${destination}`);
      return true;
    }

    async messageDelete(uid: number): Promise<boolean> {
      h.messageActions.push(`delete:${uid}`);
      return true;
    }

    async logout(): Promise<void> {}

    close(): void {}
  }

  /** Shape imapflow throws on a refused sign-in: generic message + server text. */
  function credentialError(responseText: string): Error {
    const error = new Error('Authentication failed') as Error & {
      authenticationFailed?: boolean;
      responseText?: string;
    };
    error.authenticationFailed = true;
    error.responseText = responseText;
    return error;
  }

  return { ImapFlow: FakeImapFlow };
});

vi.mock('nodemailer', () => ({
  default: {
    createTransport: () => ({
      verify: async () => {
        if (h.smtpMode === 'disabled') {
          throw new Error('535 5.7.139 Authentication unsuccessful, SmtpClientAuthentication is disabled');
        }
        return true;
      },
      sendMail: async () => ({ messageId: '<fake@local>' }),
    }),
  },
}));

const { createInboxRouter } = await import('../routes/api/inbox.js');
const { stopAllAccountSync } = await import('../services/email/imapWatcher.js');
const { dbOperations } = await import('../db/index.js');

/**
 * Live watches from an earlier test must not leak into the next one: they would
 * add connection attempts (and could consume a planned credential failure).
 */
beforeEach(() => {
  stopAllAccountSync();
});

const outlookAccount = {
  provider: 'outlook',
  label: 'Work Mail',
  email: 'brandon@contoso.com',
  imapHost: 'outlook.office365.com',
  imapPort: 993,
  imapSecurity: 'ssl',
  imapUsername: 'brandon@contoso.com',
  imapPassword: 'not-a-real-password',
  smtpHost: 'smtp.office365.com',
  smtpPort: 587,
  smtpSecurity: 'starttls',
  smtpUsername: 'brandon@contoso.com',
  smtpPassword: 'not-a-real-password',
};

let app: express.Express;

/** The watch connects asynchronously after the save route responds. */
const flushWatcher = () => new Promise((resolve) => setImmediate(resolve));

beforeAll(() => {
  app = express();
  app.use(express.json());
  app.use('/api/inbox', createInboxRouter());
});

/**
 * File-level teardown. This must **not** live inside a `describe`: the store is
 * process-wide, so closing it at the end of the first suite left every later
 * suite in this file querying a closed database.
 */
afterAll(async () => {
  stopAllAccountSync();
  await cleanupIsolatedStore(configDir);
});

describe('Inbox API integration (email accounts, connection test, compose)', () => {
  let accountId = '';

  afterAll(() => {
    // Live watches hold sockets and timers: shut them down with the suite.
    stopAllAccountSync();
  });

  beforeEach(() => {
    h.imapMode = 'auth-error';
    h.smtpMode = 'ok';
    h.imapFailures = 0;
    h.imapConnects = 0;
    h.lastImapOptions = undefined;
    h.lastWatchedMailbox = undefined;
  });

  it('saves an Outlook account so the email services can find it again', async () => {
    const created = await apiRequest(app).post('/api/inbox/accounts').send(outlookAccount).expect(201);

    accountId = created.body.data.id;
    expect(accountId).toBeTruthy();
    expect(created.body.data.provider).toBe('outlook');

    const listed = await apiRequest(app).get('/api/inbox/accounts').expect(200);
    const saved = listed.body.data.find((account: { id: string }) => account.id === accountId);
    expect(saved).toBeTruthy();
    expect(saved.email).toBe('brandon@contoso.com');
  });

  it('reports the Microsoft Modern Auth requirement when basic auth is refused', async () => {
    const res = await apiRequest(app)
      .post('/api/inbox/accounts/test')
      .send({ ...outlookAccount, provider: 'outlook' })
      .expect(200);

    const result = res.body.data;
    expect(result.success).toBe(false);
    expect(result.imap.success).toBe(false);
    expect(result.imap.error).toMatch(/Provided authentication mechanism is not supported/);
    expect(result.hint).toMatch(/Microsoft retired basic authentication/);
    // SMTP is verified separately once an SMTP host is configured.
    expect(result.smtp).not.toBeNull();
  });

  it('separates an SMTP AUTH block from the IMAP result', async () => {
    h.imapMode = 'success';
    h.smtpMode = 'disabled';

    const res = await apiRequest(app)
      .post('/api/inbox/accounts/test')
      .send({ ...outlookAccount, provider: 'outlook' })
      .expect(200);

    const result = res.body.data;
    expect(result.imap.success).toBe(true);
    expect(result.smtp.success).toBe(false);
    expect(result.hint).toMatch(/SMTP AUTH disabled/);
    expect(result.success).toBe(false);
  });

  it('lists the mailbox hierarchy it discovered and skips SMTP when unset', async () => {
    h.imapMode = 'success';

    const res = await apiRequest(app)
      .post('/api/inbox/accounts/test')
      .send({ ...outlookAccount, smtpHost: '' })
      .expect(200);

    expect(res.body.data.success).toBe(true);
    // The hierarchy as the server names it, roles included.
    expect(res.body.data.imap.folders).toEqual(
      expect.arrayContaining(['INBOX', 'Sent Items', 'Archive', 'Deleted Items']),
    );
    expect(res.body.data.smtp).toBeNull();
  });

  it('warns about incomplete configurations before contacting the server', async () => {
    const res = await apiRequest(app)
      .post('/api/inbox/accounts/test')
      .send({ provider: 'gmail', imapHost: 'imap.gmail.com', imapPort: 993, imapSecurity: 'ssl' })
      .expect(200);

    expect(res.body.data.warnings).toEqual(
      expect.arrayContaining([expect.stringMatching(/IMAP password is required/)]),
    );
  });

  it('uses STARTTLS for starttls accounts instead of a plaintext login', async () => {
    await apiRequest(app)
      .post('/api/inbox/accounts/test')
      .send({ ...outlookAccount, imapSecurity: 'starttls', imapPort: undefined })
      .expect(200);

    expect(h.lastImapOptions).toMatchObject({ secure: false, doSTARTTLS: true, port: 143 });
  });

  it('sends mail through an Outlook account (the account is resolvable)', async () => {
    const res = await apiRequest(app)
      .post('/api/inbox/compose')
      .send({ accountId, to: ['alice@example.com'], subject: 'Hi', body: 'Hello there' })
      .expect(200);

    expect(res.body.data.success).toBe(true);
  });

  it('rejects compose for an unknown account', async () => {
    await apiRequest(app)
      .post('/api/inbox/compose')
      .send({ accountId: 'nope', to: ['alice@example.com'], subject: 'Hi', body: 'x' })
      .expect(404);
  });

  it('updates and deletes accounts', async () => {
    await apiRequest(app).put(`/api/inbox/accounts/${accountId}`).send({ label: 'Renamed' }).expect(200);

    const listed = await apiRequest(app).get('/api/inbox/accounts').expect(200);
    expect(listed.body.data.find((a: { id: string }) => a.id === accountId).label).toBe('Renamed');

    await apiRequest(app).delete(`/api/inbox/accounts/${accountId}`).expect(200);
    const after = await apiRequest(app).get('/api/inbox/accounts').expect(200);
    expect(after.body.data.find((a: { id: string }) => a.id === accountId)).toBeUndefined();
  });

  it('watches a saved mailbox live and reports the phase', async () => {
    h.imapMode = 'success';

    const created = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ ...outlookAccount, label: 'Watched' })
      .expect(201);
    const watchedId = created.body.data.id as string;
    await flushWatcher();

    const status = (await apiRequest(app).get('/api/inbox/watchers').expect(200)).body.data.find(
      (entry: { accountId: string }) => entry.accountId === watchedId,
    );
    expect(status).toMatchObject({ phase: 'watching', mailbox: 'INBOX', attempts: 0 });
    // The mailbox is actually selected, which is what enables IDLE.
    expect(h.lastWatchedMailbox).toBe('INBOX');

    // Deleting the account tears the watch down again.
    await apiRequest(app).delete(`/api/inbox/accounts/${watchedId}`).expect(200);
    const after = (await apiRequest(app).get('/api/inbox/watchers').expect(200)).body.data;
    expect(after.find((entry: { accountId: string }) => entry.accountId === watchedId)).toBeUndefined();
  });

  it('reports a retrying phase when a mailbox cannot be reached for live updates', async () => {
    h.imapMode = 'auth-error';

    const created = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ ...outlookAccount, label: 'Unreachable' })
      .expect(201);
    const failingId = created.body.data.id as string;
    await flushWatcher();

    const status = (await apiRequest(app).get('/api/inbox/watchers').expect(200)).body.data.find(
      (entry: { accountId: string }) => entry.accountId === failingId,
    );
    expect(status).toMatchObject({ phase: 'retrying', attempts: 1 });
    expect(status.nextRetryAt).toBeTruthy();

    await apiRequest(app).delete(`/api/inbox/accounts/${failingId}`).expect(200);
  });
});

describe('Inbox message actions (read, star, move, attachments)', () => {
  let accountId = '';

  /** A MIME message with one text attachment, as `fetchOne` would return it. */
  const mimeWithAttachment = () =>
    Buffer.from(
      [
        'From: Alice <alice@example.com>',
        'To: brandon@contoso.com',
        'Subject: Report',
        'MIME-Version: 1.0',
        'Content-Type: multipart/mixed; boundary="BOUND"',
        '',
        '--BOUND',
        'Content-Type: text/plain; charset="utf-8"',
        '',
        'See attached.',
        '--BOUND',
        'Content-Type: text/plain; name="notes.txt"',
        'Content-Disposition: attachment; filename="notes.txt"',
        'Content-Transfer-Encoding: base64',
        '',
        Buffer.from('hello attachment').toString('base64'),
        '--BOUND--',
        '',
      ].join('\r\n'),
    );

  beforeEach(async () => {
    h.imapMode = 'success';
    h.messageActions = [];
    h.fetchedSource = null;

    const created = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ ...outlookAccount, label: 'Actions' })
      .expect(201);
    accountId = created.body.data.id;

    // One message, stored the way a sync would have stored it.
    dbOperations.setCollection('inboxMessages', [
      {
        id: 'msg-1',
        accountId,
        provider: 'outlook',
        folder: 'inbox',
        from: 'Alice <alice@example.com>',
        subject: 'Quarterly report',
        snippet: 'Numbers attached',
        body: 'Numbers attached',
        read: false,
        starred: false,
        flagged: false,
        answered: false,
        providerMessageId: '<msg-1@example.com>',
        providerUid: '7',
        providerFolder: 'INBOX',
        attachments: [{ filename: 'notes.txt', size: 16, mimeType: 'text/plain', inline: false }],
        createdAt: '2024-01-15T12:00:00.000Z',
        updatedAt: '2024-01-15T12:00:00.000Z',
      },
    ]);
  });

  it('marks a message read on the server, not only in the local copy', async () => {
    const res = await apiRequest(app).post('/api/inbox/messages/msg-1/read').send({ read: true }).expect(200);

    expect(res.body.data.read).toBe(true);
    expect(res.body.data.mailbox).toEqual({ applied: true });
    // The flag went to the mailbox the message came from.
    expect(h.messageActions).toContain('lock:INBOX');
    expect(h.messageActions).toContain('add:7:\\Seen');
    expect(h.messageActions).toContain('release:INBOX');
  });

  it('un-reads a message by clearing the flag', async () => {
    await apiRequest(app).post('/api/inbox/messages/msg-1/read').send({ read: false }).expect(200);

    expect(h.messageActions).toContain('remove:7:\\Seen');
  });

  it('stars a message as the IMAP `Flagged` flag', async () => {
    const res = await apiRequest(app).post('/api/inbox/messages/msg-1/star').send({ starred: true }).expect(200);

    expect(res.body.data.starred).toBe(true);
    // `starred` and `flagged` are one flag: both must move, or the next sync
    // would put the star back the way the server has it.
    expect(res.body.data.flagged).toBe(true);
    expect(h.messageActions).toContain('add:7:\\Flagged');
  });

  it('moves a message into the mailbox that maps to the folder', async () => {
    const res = await apiRequest(app).post('/api/inbox/messages/msg-1/move').send({ folder: 'archive' }).expect(200);

    expect(res.body.data.folder).toBe('archive');
    expect(res.body.data.mailbox).toMatchObject({ applied: true, destinationPath: 'Archive' });
    // Remembered, so the next star/move addresses the mailbox it now lives in.
    expect(res.body.data.providerFolder).toBe('Archive');
    expect(h.messageActions).toContain('move:7:Archive');
  });

  it('falls back to copy-then-delete when the server has no MOVE extension', async () => {
    h.hasMove = false;

    const res = await apiRequest(app).post('/api/inbox/messages/msg-1/move').send({ folder: 'trash' }).expect(200);

    expect(res.body.data.mailbox).toMatchObject({ applied: true, destinationPath: 'Deleted Items' });
    expect(h.messageActions).toContain('copy:7:Deleted Items');
    expect(h.messageActions).toContain('delete:7');
    expect(h.messageActions).not.toContain('move:7:Deleted Items');
  });

  it('refuses to "move" a message to the starred folder', async () => {
    await apiRequest(app).post('/api/inbox/messages/msg-1/move').send({ folder: 'starred' }).expect(400);
    expect(h.messageActions).toEqual([]);
  });

  it('syncs every mailbox worth having and stores the real provider and folder', async () => {
    h.imapMode = 'success';
    h.messageCount = 1;
    h.mailboxSource = Buffer.from(
      [
        'From: Alice <alice@example.com>',
        'To: brandon@contoso.com',
        'Subject: Synced message',
        'Message-ID: <synced-1@example.com>',
        'Date: Mon, 15 Jan 2024 12:00:00 +0000',
        'Content-Type: text/plain; charset="utf-8"',
        '',
        'Body text',
        '',
      ].join('\r\n'),
    );

    const created = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ ...outlookAccount, label: 'Multi folder' })
      .expect(201);
    const syncedId = created.body.data.id as string;

    const result = await apiRequest(app).post(`/api/inbox/accounts/${syncedId}/sync`).expect(200);

    // Inbox first, then the special folders under the names this server uses.
    expect(result.body.data.folders).toEqual(['INBOX', 'Sent Items', 'Archive', 'Deleted Items']);
    expect(result.body.data.added).toBe(1);

    const stored = (await apiRequest(app).get(`/api/inbox/messages?accountId=${syncedId}`).expect(200)).body.data;
    // The same message is in every mailbox the fake serves, and it must be
    // stored once — under the real provider, not the legacy 'email' placeholder.
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      provider: 'outlook',
      folder: 'inbox',
      providerFolder: 'INBOX',
      read: true,
      starred: false,
      providerMessageId: '<synced-1@example.com>',
    });
  });

  it('filters the Starred view by flag, since Outlook has no Starred mailbox', async () => {
    h.imapMode = 'success';
    const created = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ ...outlookAccount, label: 'Flags' })
      .expect(201);
    const flaggedId = created.body.data.id as string;

    dbOperations.setCollection('inboxMessages', [
      {
        id: 'flag-1',
        accountId: flaggedId,
        folder: 'inbox',
        starred: true,
        read: false,
        createdAt: '2024-01-02T00:00:00.000Z',
      },
      {
        id: 'flag-2',
        accountId: flaggedId,
        folder: 'inbox',
        starred: false,
        read: false,
        createdAt: '2024-01-01T00:00:00.000Z',
      },
    ]);

    const starred = (await apiRequest(app).get(`/api/inbox/messages?accountId=${flaggedId}&folder=starred`).expect(200))
      .body.data;
    expect(starred.map((m: { id: string }) => m.id)).toEqual(['flag-1']);

    const unread = (await apiRequest(app).get(`/api/inbox/messages?accountId=${flaggedId}&unread=true`).expect(200))
      .body.data;
    expect(unread.map((m: { id: string }) => m.id)).toEqual(['flag-1', 'flag-2']);

    const limited = (await apiRequest(app).get(`/api/inbox/messages?accountId=${flaggedId}&limit=1`).expect(200)).body
      .data;
    expect(limited.map((m: { id: string }) => m.id)).toEqual(['flag-1']);
  });

  it('reports an unknown message instead of pretending it worked', async () => {
    await apiRequest(app).post('/api/inbox/messages/nope/read').send({ read: true }).expect(404);
    await apiRequest(app).post('/api/inbox/messages/nope/move').send({ folder: 'trash' }).expect(404);
  });

  it('downloads an attachment by re-fetching the message from the mailbox', async () => {
    h.fetchedSource = mimeWithAttachment();

    const res = await apiRequest(app).get('/api/inbox/messages/msg-1/attachments/0').expect(200);

    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.headers['content-disposition']).toContain('notes.txt');
    expect(res.text).toBe('hello attachment');
    expect(h.messageActions).toContain('fetch:7');
  });

  it('explains why an attachment cannot be downloaded', async () => {
    // The message is gone from the server…
    const gone = await apiRequest(app).get('/api/inbox/messages/msg-1/attachments/0').expect(404);
    expect(gone.body.error).toMatch(/no longer on the server/);

    // …or simply has no such attachment.
    h.fetchedSource = mimeWithAttachment();
    const missing = await apiRequest(app).get('/api/inbox/messages/msg-1/attachments/5').expect(404);
    expect(missing.body.error).toMatch(/no attachment #6/);
  });
});

describe('Scheduled email management', () => {
  let accountId = '';

  beforeEach(async () => {
    h.imapMode = 'success';
    const created = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ ...outlookAccount, label: 'Scheduler' })
      .expect(201);
    accountId = created.body.data.id as string;
  });

  it('queues, reschedules and cancels a scheduled email', async () => {
    const scheduledAt = new Date(Date.now() + 3_600_000).toISOString();
    const created = await apiRequest(app)
      .post('/api/inbox/schedule')
      .send({ accountId, scheduledAt, to: ['alice@example.com'], subject: 'Later', body: 'Body' })
      .expect(201);
    const scheduledId = created.body.data.id as string;
    expect(created.body.data.status).toBe('pending');

    const later = new Date(Date.now() + 7_200_000).toISOString();
    const updated = await apiRequest(app)
      .put(`/api/inbox/scheduled/${scheduledId}`)
      .send({ scheduledAt: later, subject: 'Later still' })
      .expect(200);

    expect(updated.body.data.scheduledAt).toBe(later);
    // The compose request is merged, not replaced, so the recipients survive.
    expect(updated.body.data.composeRequest.subject).toBe('Later still');
    expect(updated.body.data.composeRequest.to).toEqual(['alice@example.com']);

    await apiRequest(app).delete(`/api/inbox/scheduled/${scheduledId}`).expect(200);
    const listed = await apiRequest(app).get('/api/inbox/scheduled').expect(200);
    expect(listed.body.data).toEqual([]);
  });

  it('rejects a reschedule with no usable time, and an unknown id', async () => {
    const scheduledAt = new Date(Date.now() + 3_600_000).toISOString();
    const created = await apiRequest(app)
      .post('/api/inbox/schedule')
      .send({ accountId, scheduledAt, to: ['alice@example.com'], subject: 'Later', body: 'Body' })
      .expect(201);

    await apiRequest(app)
      .put(`/api/inbox/scheduled/${created.body.data.id}`)
      .send({ scheduledAt: 'not-a-date' })
      .expect(400);
    await apiRequest(app).put('/api/inbox/scheduled/nope').send({ scheduledAt }).expect(404);
  });
});

describe('Inbox OAuth2 device-code sign-in (Modern Auth)', () => {
  const jsonResponse = (payload: unknown, status = 200) =>
    ({ ok: status < 400, status, json: async () => payload }) as Response;
  const idToken = [
    'h',
    Buffer.from(JSON.stringify({ preferred_username: 'brandon@contoso.com' })).toString('base64url'),
    's',
  ].join('.');

  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    const { emailOAuthService } = await import('../services/email/emailOAuth.js');
    emailOAuthService.reset();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    h.imapMode = 'success';
    h.imapFailures = 0;
    h.imapConnects = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Run start → poll so the session holds tokens, and return its id. */
  async function completeSignIn(): Promise<string> {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        device_code: 'dc-1',
        user_code: 'CODE-1',
        verification_uri: 'https://microsoft.com/devicelogin',
        expires_in: 900,
        interval: 5,
      }),
    );
    const start = await apiRequest(app)
      .post('/api/inbox/oauth/microsoft/device/start')
      .send({ clientId: 'client-1' })
      .expect(200);
    const sessionId: string = start.body.data.sessionId;
    expect(sessionId).toBeTruthy();
    expect(JSON.stringify(start.body)).not.toMatch(/access_token|refresh_token/i);

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        access_token: 'secret-access',
        refresh_token: 'secret-refresh',
        expires_in: 3600,
        id_token: idToken,
      }),
    );
    const done = await apiRequest(app).post('/api/inbox/oauth/microsoft/device/poll').send({ sessionId }).expect(200);

    expect(done.body.data.status).toBe('complete');
    expect(done.body.data.account.email).toBe('brandon@contoso.com');
    expect(JSON.stringify(done.body)).not.toMatch(/secret-access|secret-refresh/);
    return sessionId;
  }

  it('reports pending while the user has not entered the code', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ device_code: 'dc-p', user_code: 'CODE-P', expires_in: 900, interval: 5 }),
    );
    const start = await apiRequest(app)
      .post('/api/inbox/oauth/microsoft/device/start')
      .send({ clientId: 'client-1' })
      .expect(200);

    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'authorization_pending' }, 400));
    const pending = await apiRequest(app)
      .post('/api/inbox/oauth/microsoft/device/poll')
      .send({ sessionId: start.body.data.sessionId })
      .expect(200);

    expect(pending.body.data.status).toBe('pending');
  });

  it('tests a candidate account with the signed-in token (XOAUTH2, no password)', async () => {
    const sessionId = await completeSignIn();

    const res = await apiRequest(app)
      .post('/api/inbox/accounts/test')
      .send({ ...outlookAccount, imapPassword: undefined, smtpPassword: undefined, oauthSessionId: sessionId })
      .expect(200);

    expect(res.body.data.success).toBe(true);
    // The bearer token goes to the client as `auth.accessToken`; imapflow turns
    // that into SASL XOAUTH2 itself.
    const auth = h.lastImapOptions?.auth as { user?: string; accessToken?: string; pass?: string } | undefined;
    expect(auth).toMatchObject({ user: 'brandon@contoso.com', accessToken: 'secret-access' });
    // An OAuth account must never fall back to attempting a password login.
    expect(auth?.pass).toBeUndefined();
  });

  it('reports the capabilities that decide whether XOAUTH2 is even possible', async () => {
    const res = await apiRequest(app)
      .post('/api/inbox/accounts/test')
      .send({ ...outlookAccount, oauthAccessToken: 'secret-access' })
      .expect(200);

    const diagnostics = res.body.data.imap.diagnostics;
    expect(diagnostics.serverSupportsXoauth2).toBe(true);
    // Exchange advertises LOGINDISABLED once basic auth is retired; node-imap
    // used to stop there instead of attempting XOAUTH2 at all.
    expect(diagnostics.logindisabledAdvertised).toBe(true);
    expect(diagnostics.capabilities).toEqual(expect.arrayContaining(['AUTH=XOAUTH2', 'LOGINDISABLED']));
  });

  it('keeps the SMTP AUTH guidance when both legs fail', async () => {
    // Both legs refused: the IMAP credential path and the SMTP policy.
    h.imapMode = 'auth-error';
    h.smtpMode = 'disabled';

    const res = await apiRequest(app).post('/api/inbox/accounts/test').send(outlookAccount).expect(200);

    const result = res.body.data;
    expect(result.imap.success).toBe(false);
    expect(result.smtp.success).toBe(false);
    // The IMAP message stays the headline, but the admin-only SMTP policy is
    // reported separately instead of being hidden behind it.
    expect(result.hint).toMatch(/Microsoft retired basic authentication/);
    expect(result.smtpHint).toMatch(/SMTP AUTH disabled/);
  });

  it('persists the signed-in account as oauth2 and spends the session', async () => {
    const sessionId = await completeSignIn();

    const created = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ ...outlookAccount, imapPassword: undefined, smtpPassword: undefined, oauthSessionId: sessionId })
      .expect(201);

    const saved = created.body.data;
    expect(saved.authMethod).toBe('oauth2');
    expect(saved.oauthProvider).toBe('microsoft');
    expect(saved.oauthClientId).toBe('client-1');
    expect(saved.oauthAccessToken).toBe('secret-access');
    expect(saved.imapPassword).toBeUndefined();
    expect(saved.smtpPassword).toBeUndefined();

    // The session is single-use: it cannot hand the tokens out a second time.
    const again = await apiRequest(app).post('/api/inbox/oauth/microsoft/device/poll').send({ sessionId }).expect(200);
    expect(again.body.data.status).toBe('expired');

    await apiRequest(app).delete(`/api/inbox/accounts/${saved.id}`).expect(200);
  });

  /**
   * The regression behind the sign-in rework: the modal used to offer "Sign in
   * with Microsoft" on every provider, so a Gmail account could be posted as
   * `authMethod: 'oauth2'` with no OAuth provider and no token to refresh from.
   * The server now repairs that instead of storing a broken account.
   */
  it('repairs a Gmail oauth2 account instead of storing a foreign provider', async () => {
    const created = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({
        provider: 'gmail',
        label: 'Gmail',
        email: 'brandon@gmail.com',
        imapHost: 'imap.gmail.com',
        imapUsername: 'brandon@gmail.com',
        imapPassword: 'app-password',
        smtpHost: 'smtp.gmail.com',
        smtpUsername: 'brandon@gmail.com',
        smtpPassword: 'app-password',
        authMethod: 'oauth2',
        oauthProvider: 'microsoft',
        oauthClientId: 'client-1',
      })
      .expect(201);

    // Gmail has its own device flow now, so the account stays oauth2 and the provider id is
    // corrected to Google's: a Microsoft token could never be refreshed against a Gmail mailbox.
    const saved = created.body.data;
    expect(saved.authMethod).toBe('oauth2');
    expect(saved.oauthProvider).toBe('google');
    // No token was in flight, so none is invented.
    expect(saved.oauthAccessToken).toBeUndefined();
    // An oauth2 account does not keep a password: the token is the credential, and a stored
    // password beside it would be a secret nobody uses.
    expect(saved.imapPassword).toBeUndefined();
    expect(saved.smtpPassword).toBeUndefined();

    await apiRequest(app).delete(`/api/inbox/accounts/${saved.id}`).expect(200);
  });

  it('ignores a client-supplied oauthProvider that contradicts provider policy', async () => {
    const sessionId = await completeSignIn();

    const created = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({
        ...outlookAccount,
        imapPassword: undefined,
        smtpPassword: undefined,
        oauthSessionId: sessionId,
        // Nonsense from a hand-rolled client: Outlook is a Microsoft mailbox.
        authMethod: 'oauth2',
        oauthProvider: 'google',
      })
      .expect(201);

    const saved = created.body.data;
    expect(saved.authMethod).toBe('oauth2');
    expect(saved.oauthProvider).toBe('microsoft');
    expect(saved.oauthAccessToken).toBe('secret-access');

    await apiRequest(app).delete(`/api/inbox/accounts/${saved.id}`).expect(200);
  });

  it('refreshes an expired token for a saved account', async () => {
    const sessionId = await completeSignIn();

    const created = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ ...outlookAccount, imapPassword: undefined, smtpPassword: undefined, oauthSessionId: sessionId })
      .expect(201);

    fetchMock.mockResolvedValueOnce(jsonResponse({ access_token: 'newer-token', expires_in: 3600 }));
    const refreshed = await apiRequest(app)
      .post(`/api/inbox/accounts/${created.body.data.id}/oauth/refresh`)
      .expect(200);

    expect(refreshed.body.data.refreshed).toBe(true);

    const listed = await apiRequest(app).get('/api/inbox/accounts').expect(200);
    const stored = listed.body.data.find((a: { id: string }) => a.id === created.body.data.id);
    expect(stored.oauthAccessToken).toBe('newer-token');

    await apiRequest(app).delete(`/api/inbox/accounts/${created.body.data.id}`).expect(200);
  });

  it('rejects a sign-in without a client id', async () => {
    const res = await apiRequest(app).post('/api/inbox/oauth/microsoft/device/start').send({}).expect(400);
    expect(res.body.error).toMatch(/client.+ID is required/i);
  });
});

describe('Modern Auth diagnostics and recovery', () => {
  const jsonResponse = (payload: unknown, status = 200) =>
    ({ ok: status < 400, status, json: async () => payload }) as Response;
  const jwt = (claims: Record<string, unknown>) =>
    ['h', Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url'), 's'].join('.');
  const mailToken = jwt({ aud: 'https://outlook.office.com', scp: 'IMAP.AccessAsUser.All SMTP.Send' });
  const graphToken = jwt({ aud: 'https://graph.microsoft.com', scp: 'IMAP.AccessAsUser.All' });

  let fetchMock: ReturnType<typeof vi.fn>;

  /** Persist an OAuth account directly (the device-code path is covered above). */
  async function createOAuthAccount(overrides: Record<string, unknown> = {}): Promise<string> {
    const created = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({
        ...outlookAccount,
        imapPassword: undefined,
        smtpPassword: undefined,
        authMethod: 'oauth2',
        oauthProvider: 'microsoft',
        oauthClientId: 'client-1',
        oauthTenant: 'common',
        oauthAccessToken: mailToken,
        oauthRefreshToken: 'refresh-1',
        oauthTokenExpiry: new Date(Date.now() + 60 * 60_000).toISOString(),
        ...overrides,
      })
      .expect(201);
    return created.body.data.id as string;
  }

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    h.imapMode = 'success';
    h.imapFailures = 0;
    h.imapConnects = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('refuses a Graph-audience token before connecting, naming the fix', async () => {
    const res = await apiRequest(app)
      .post('/api/inbox/accounts/test')
      .send({
        ...outlookAccount,
        authMethod: 'oauth2',
        oauthProvider: 'microsoft',
        oauthAccessToken: graphToken,
      })
      .expect(200);

    expect(res.body.data.success).toBe(false);
    expect(res.body.data.hint).toMatch(/Office 365 Exchange Online/);
    expect(res.body.data.imap.diagnostics.token.audience).toBe('https://graph.microsoft.com');
    // No point burning a connection on a token that can never work.
    expect(h.imapConnects).toBe(0);
  });

  it('explains a real auth refusal with mechanism, audience and the raw server error', async () => {
    h.imapMode = 'auth-error';

    const res = await apiRequest(app)
      .post('/api/inbox/accounts/test')
      .send({
        ...outlookAccount,
        authMethod: 'oauth2',
        oauthProvider: 'microsoft',
        oauthAccessToken: mailToken,
      })
      .expect(200);

    const diagnostics = res.body.data.imap.diagnostics;
    expect(diagnostics.authMechanism).toBe('XOAUTH2');
    expect(diagnostics.token.audience).toBe('https://outlook.office.com');
    expect(diagnostics.rawError).toMatch(/Provided authentication mechanism is not supported/);
    expect(res.body.data.hint).toMatch(/Microsoft retired basic authentication/);
  });

  it('refreshes the token and retries once when IMAP refuses the credentials', async () => {
    const accountId = await createOAuthAccount();
    // The first attempt fails on credentials; the retry must succeed.
    h.imapFailures = 1;

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ access_token: mailToken, refresh_token: 'refresh-2', expires_in: 3600 }),
    );

    const res = await apiRequest(app).post(`/api/inbox/accounts/${accountId}/sync`).expect(200);

    expect(res.body.data.attempts).toBe(2);
    expect(res.body.data.errors).toEqual([]);
    expect(h.imapConnects).toBe(2);
    expect(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).toContain('grant_type=refresh_token');

    await apiRequest(app).delete(`/api/inbox/accounts/${accountId}`).expect(200);
  });

  it('reports the refusal with diagnostics when the refresh cannot fix it', async () => {
    const accountId = await createOAuthAccount();
    h.imapFailures = 5;
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'invalid_grant', error_description: 'expired' }, 400));

    const res = await apiRequest(app).post(`/api/inbox/accounts/${accountId}/sync`).expect(200);

    expect(res.body.data.added).toBe(0);
    expect(res.body.data.errors.join(' ')).toMatch(/Connect the account again/);
    expect(res.body.data.diagnostics.rawError).toMatch(/NO AUTHENTICATE failed/);
    expect(res.body.data.diagnostics.token.audience).toBe('https://outlook.office.com');

    await apiRequest(app).delete(`/api/inbox/accounts/${accountId}`).expect(200);
  });
});
