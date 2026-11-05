import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { EmailAccountConfig } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the Inbox routes.
 *
 * 657 lines and **31 routes with no test file at all** — the largest untested route
 * module left. Everything that touches a real mailbox is stubbed: the three email
 * services, the IMAP action helpers and the OAuth service. What is covered is the route
 * layer, which is where the interesting rules live — the OAuth reconciliation that stops
 * an unrefreshable account being stored, the "starred is a flag, not a folder" filter,
 * and the mailbox-push outcome that travels back with the message.
 */
const emailMocks = vi.hoisted(() => ({
  sync: {
    getEmailAccount: vi.fn(),
    saveEmailAccount: vi.fn(),
    testConnection: vi.fn(),
    syncAccount: vi.fn(),
    syncAllAccounts: vi.fn(),
  },
  send: {
    sendEmail: vi.fn(),
    scheduleEmail: vi.fn(),
    getScheduledEmails: vi.fn(),
    updateScheduledEmail: vi.fn(),
    cancelScheduledEmail: vi.fn(),
  },
  ai: {
    summarizeMessage: vi.fn(),
    generateSmartReplies: vi.fn(),
    classifyMessage: vi.fn(),
    extractWritingStyle: vi.fn(),
    translateMessage: vi.fn(),
    parseThread: vi.fn(),
    getCachedSummary: vi.fn(),
  },
  watcher: { statuses: vi.fn() },
  restartAccountSync: vi.fn(),
  stopAccountSync: vi.fn(),
  imap: {
    applyMessageFlags: vi.fn(),
    fetchMessageAttachment: vi.fn(),
    moveMessageToFolder: vi.fn(),
  },
  oauth: {
    applySession: vi.fn((_sessionId: string | undefined, account: EmailAccountConfig) => account),
    applyCalendarSession: vi.fn((_sessionId: string | undefined, account: EmailAccountConfig) => account),
    releaseSession: vi.fn(),
    startDeviceCode: vi.fn(),
    pollDeviceCode: vi.fn(),
    ensureFreshToken: vi.fn(),
    ensureFreshCalendarToken: vi.fn(async (account: EmailAccountConfig) => ({ account, refreshed: false })),
  },
}));

vi.mock('../../services/email/index.js', async (importOriginal) => {
  // Keep the module's real helpers (`emailAIOptionsFromBody`, `sanitizeTextParams`)
  // so the route's body parsing is exercised; only the services are stubbed.
  const actual = await importOriginal<typeof import('../../services/email/index.js')>();
  return {
    ...actual,
    emailSyncService: emailMocks.sync,
    emailSendService: emailMocks.send,
    emailAIService: emailMocks.ai,
    emailWatcher: emailMocks.watcher,
    restartAccountSync: emailMocks.restartAccountSync,
    stopAccountSync: emailMocks.stopAccountSync,
  };
});

vi.mock('../../services/email/imapActions.js', () => emailMocks.imap);

vi.mock('../../services/email/emailOAuth.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/email/emailOAuth.js')>();
  return { ...actual, emailOAuthService: emailMocks.oauth };
});

let createInboxRouter: typeof import('./inbox.js').createInboxRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

/** A stored message, with only the fields the routes read. */
function message(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    accountId: 'acc-1',
    folder: 'inbox',
    read: false,
    starred: false,
    subject: `Subject ${id}`,
    body: 'Body',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** Seeds a message into the repository. */
function seedMessage(id: string, overrides: Record<string, unknown> = {}) {
  const row = message(id, overrides);
  repos.inboxMessageRepository.add(row as never);
  return row;
}

/** Seeds an account and makes the sync service report it as connected. */
function seedAccount(id: string, overrides: Record<string, unknown> = {}) {
  const account = { id, label: `Account ${id}`, provider: 'email', email: `${id}@test`, ...overrides };
  repos.inboxAccountRepository.add(account as never);
  return account;
}

beforeAll(async () => {
  // The router writes to repositories; point the DB at a throwaway config dir *before*
  // importing (the db module resolves its path at import time).
  root = mkdtempSync(join(tmpdir(), 'lofi-inbox-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createInboxRouter } = await import('./inbox.js'));
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api/inbox', createInboxRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** Clears every stub and the repositories between tests. */
beforeEach(() => {
  for (const group of [
    emailMocks.sync,
    emailMocks.send,
    emailMocks.ai,
    emailMocks.watcher,
    emailMocks.imap,
    emailMocks.oauth,
  ]) {
    for (const stub of Object.values(group)) stub.mockReset();
  }
  emailMocks.restartAccountSync.mockReset();
  emailMocks.stopAccountSync.mockReset();
  // `applySession` and `ensureFreshToken` return values rather than observing calls, so
  // they need a default behaviour back after `mockReset`.
  emailMocks.oauth.applySession.mockImplementation((_id, account) => account);
  repos.inboxMessageRepository.replace([]);
  repos.inboxAccountRepository.replace([]);
});

describe('GET /api/inbox/messages', () => {
  it('sorts newest first', async () => {
    seedMessage('old', { createdAt: '2026-01-01T00:00:00.000Z' });
    seedMessage('new', { createdAt: '2026-06-01T00:00:00.000Z' });

    const res = await apiRequest(app).get('/api/inbox/messages').expect(200);

    expect((res.body.data as Array<{ id: string }>).map((m) => m.id)).toEqual(['new', 'old']);
  });

  it('filters by account and folder', async () => {
    seedMessage('a', { accountId: 'acc-1', folder: 'inbox' });
    seedMessage('b', { accountId: 'acc-2', folder: 'inbox' });
    seedMessage('c', { accountId: 'acc-1', folder: 'sent' });

    const byAccount = await apiRequest(app).get('/api/inbox/messages?accountId=acc-1').expect(200);
    expect((byAccount.body.data as Array<{ id: string }>).map((m) => m.id).sort()).toEqual(['a', 'c']);

    const byFolder = await apiRequest(app).get('/api/inbox/messages?accountId=acc-1&folder=sent').expect(200);
    expect((byFolder.body.data as Array<{ id: string }>).map((m) => m.id)).toEqual(['c']);
  });

  it('treats "starred" as a flag rather than a folder', async () => {
    // Most servers — Outlook included — have no Starred mailbox, so asking for that
    // folder has to mean "flagged mail wherever it lives", or the tab is always empty.
    seedMessage('flagged', { folder: 'archive', starred: true });
    seedMessage('plain', { folder: 'archive', starred: false });

    const res = await apiRequest(app).get('/api/inbox/messages?folder=starred').expect(200);

    expect((res.body.data as Array<{ id: string }>).map((m) => m.id)).toEqual(['flagged']);
  });

  it('accepts the starred flag as its own query parameter', async () => {
    seedMessage('flagged', { starred: true });
    seedMessage('plain', { starred: false });

    const res = await apiRequest(app).get('/api/inbox/messages?starred=true').expect(200);

    expect((res.body.data as Array<{ id: string }>).map((m) => m.id)).toEqual(['flagged']);
  });

  it('filters to unread only', async () => {
    seedMessage('unread', { read: false });
    seedMessage('read', { read: true });

    const res = await apiRequest(app).get('/api/inbox/messages?unread=true').expect(200);

    expect((res.body.data as Array<{ id: string }>).map((m) => m.id)).toEqual(['unread']);
  });

  it('caps the list at the requested limit', async () => {
    for (let index = 0; index < 5; index += 1) {
      seedMessage(`m${index}`, { createdAt: `2026-01-0${index + 1}T00:00:00.000Z` });
    }

    const res = await apiRequest(app).get('/api/inbox/messages?limit=2').expect(200);

    expect(res.body.data).toHaveLength(2);
  });

  it('returns everything for a limit that is not a number', async () => {
    // `Number(limit) || 0` treats a bad value as "no limit" rather than as zero rows.
    seedMessage('only');

    const res = await apiRequest(app).get('/api/inbox/messages?limit=abc').expect(200);

    expect(res.body.data).toHaveLength(1);
  });
});

describe('GET /api/inbox/summary', () => {
  it('counts unread and starred, and breaks unread down per account', async () => {
    seedAccount('acc-1', { label: 'Work' });
    seedAccount('acc-2', { label: 'Home' });
    seedMessage('a', { accountId: 'acc-1', read: false });
    seedMessage('b', { accountId: 'acc-1', read: true, starred: true });
    seedMessage('c', { accountId: 'acc-2', read: false });

    const res = await apiRequest(app).get('/api/inbox/summary').expect(200);

    expect(res.body.data).toMatchObject({ totalUnread: 2, totalStarred: 1 });
    expect(res.body.data.accounts).toEqual([
      { accountId: 'acc-1', label: 'Work', provider: 'email', unread: 1 },
      { accountId: 'acc-2', label: 'Home', provider: 'email', unread: 1 },
    ]);
  });
});

describe('message flags', () => {
  beforeEach(() => {
    emailMocks.imap.applyMessageFlags.mockResolvedValue({ applied: true });
  });

  it('marks a message read and pushes the Seen flag', async () => {
    seedMessage('m1');
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });

    const res = await apiRequest(app).post('/api/inbox/messages/m1/read').send({ read: true }).expect(200);

    expect(res.body.data).toMatchObject({ id: 'm1', read: true });
    expect(emailMocks.imap.applyMessageFlags).toHaveBeenCalledWith(
      { id: 'acc-1' },
      expect.objectContaining({ id: 'm1' }),
      { add: ['\\Seen'] },
    );
  });

  it('removes the Seen flag when marking unread', async () => {
    seedMessage('m1', { read: true });
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });

    await apiRequest(app).post('/api/inbox/messages/m1/read').send({ read: false }).expect(200);

    expect(emailMocks.imap.applyMessageFlags).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      remove: ['\\Seen'],
    });
  });

  it('404s a read for a message that is not there', async () => {
    const res = await apiRequest(app).post('/api/inbox/messages/absent/read').send({ read: true }).expect(404);

    expect(res.body.error).toBe('Message not found');
  });

  it('keeps the local change when the account is gone, and says so', async () => {
    // A server that refuses the change must not cost the user their click, so the
    // outcome travels back with the message rather than failing the request.
    seedMessage('m1');
    emailMocks.sync.getEmailAccount.mockReturnValue(undefined);

    const res = await apiRequest(app).post('/api/inbox/messages/m1/read').send({ read: true }).expect(200);

    expect(res.body.data).toMatchObject({ read: true, mailbox: { applied: false } });
    expect(res.body.data.mailbox.warning).toContain('no longer connected');
  });

  it('stars a message and keeps both flag field names in step', async () => {
    // `starred` and `flagged` are the same IMAP flag under two names; letting them drift
    // is what makes a star reappear after the next sync.
    seedMessage('m1');
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });

    const res = await apiRequest(app).post('/api/inbox/messages/m1/star').send({ starred: true }).expect(200);

    expect(res.body.data).toMatchObject({ starred: true, flagged: true });
    expect(emailMocks.imap.applyMessageFlags).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      add: ['\\Flagged'],
    });
  });

  it('clears the flag when a message is un-starred', async () => {
    // The other half of the same rule: removing the flag is `remove`, not an `add` with a
    // false value, and the mailbox has to be told the same thing.
    seedMessage('m1', { starred: true, flagged: true });
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });

    const res = await apiRequest(app).post('/api/inbox/messages/m1/star').send({ starred: false }).expect(200);

    expect(res.body.data).toMatchObject({ starred: false, flagged: false });
    expect(emailMocks.imap.applyMessageFlags).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      remove: ['\\Flagged'],
    });
  });

  it('404s a star for a message that is not there', async () => {
    const res = await apiRequest(app).post('/api/inbox/messages/absent/star').send({ starred: true }).expect(404);

    expect(res.body.error).toBe('Message not found');
  });
});

describe('POST /api/inbox/messages/:id/move', () => {
  beforeEach(() => {
    emailMocks.imap.moveMessageToFolder.mockResolvedValue({ applied: true, destinationPath: 'Archive/2026' });
  });

  it('400s a folder a message cannot be moved to', async () => {
    // `starred` is a flag rather than a mailbox, and the message says so.
    const res = await apiRequest(app).post('/api/inbox/messages/m1/move').send({ folder: 'starred' }).expect(400);

    expect(res.body.error).toContain('star it instead');
    expect(emailMocks.imap.moveMessageToFolder).not.toHaveBeenCalled();
  });

  it('404s a move for a message that is not there', async () => {
    const res = await apiRequest(app).post('/api/inbox/messages/absent/move').send({ folder: 'trash' }).expect(404);

    expect(res.body.error).toBe('Message not found');
  });

  it('moves the message and remembers where the mailbox put it', async () => {
    // The destination path is what the next star or move addresses, so it has to be
    // stored rather than re-derived from the folder name.
    seedMessage('m1', { providerFolder: 'INBOX' });
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });

    const res = await apiRequest(app).post('/api/inbox/messages/m1/move').send({ folder: 'archive' }).expect(200);

    expect(res.body.data).toMatchObject({ folder: 'archive', providerFolder: 'Archive/2026' });
    expect(res.body.data.mailbox).toMatchObject({ applied: true, destinationPath: 'Archive/2026' });
  });

  it('keeps the message where it was when the mailbox refuses the move', async () => {
    // Best-effort: a refused push must not cost the user their click, and the stored
    // folder must not claim a move that did not happen.
    seedMessage('m1', { providerFolder: 'INBOX', folder: 'inbox' });
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });
    emailMocks.imap.moveMessageToFolder.mockResolvedValue({ applied: false, warning: 'mailbox offline' });

    const res = await apiRequest(app).post('/api/inbox/messages/m1/move').send({ folder: 'archive' }).expect(200);

    expect(res.body.data).toMatchObject({ folder: 'archive', providerFolder: 'INBOX' });
    expect(res.body.data.mailbox).toMatchObject({ applied: false, warning: 'mailbox offline' });
  });

  it('keeps the previous provider folder when the move did not apply', async () => {
    emailMocks.imap.moveMessageToFolder.mockResolvedValue({ applied: false, warning: 'no MOVE support' });
    seedMessage('m1', { providerFolder: 'INBOX' });
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });

    const res = await apiRequest(app).post('/api/inbox/messages/m1/move').send({ folder: 'trash' }).expect(200);

    expect(res.body.data).toMatchObject({ folder: 'trash', providerFolder: 'INBOX' });
    expect(res.body.data.mailbox.warning).toBe('no MOVE support');
  });
});

describe('GET /api/inbox/messages/:id/attachments/:index', () => {
  it('404s a message that is not there', async () => {
    const res = await apiRequest(app).get('/api/inbox/messages/absent/attachments/0').expect(404);

    expect(res.body.error).toBe('Message not found');
  });

  it('404s when the account is gone', async () => {
    seedMessage('m1');
    emailMocks.sync.getEmailAccount.mockReturnValue(undefined);

    const res = await apiRequest(app).get('/api/inbox/messages/m1/attachments/0').expect(404);

    expect(res.body.error).toBe('Account not found');
  });

  it('404s with the mailbox warning when the attachment is unavailable', async () => {
    seedMessage('m1');
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });
    emailMocks.imap.fetchMessageAttachment.mockResolvedValue({ warning: 'Attachment was not cached' });

    const res = await apiRequest(app).get('/api/inbox/messages/m1/attachments/3').expect(404);

    expect(res.body.error).toBe('Attachment was not cached');
    expect(emailMocks.imap.fetchMessageAttachment).toHaveBeenCalledWith(expect.anything(), expect.anything(), 3);
  });

  it('streams the bytes with a filename header that survives quotes and newlines', async () => {
    // The header carries both a quoted fallback and an RFC 5987 form, so a filename with
    // a quote in it has to be sanitised for the first without losing the second.
    seedMessage('m1');
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });
    emailMocks.imap.fetchMessageAttachment.mockResolvedValue({
      attachment: { filename: 're"port\r\n.txt', mimeType: 'text/plain', content: Buffer.from('hello') },
    });

    const res = await apiRequest(app).get('/api/inbox/messages/m1/attachments/0').expect(200);

    expect(res.headers['content-type']).toBe('text/plain');
    expect(res.headers['content-disposition']).toContain('filename="re_port__.txt"');
    // The encoded form keeps the real name, so a client that understands it gets it back.
    expect(res.headers['content-disposition']).toContain("filename*=UTF-8''re%22port%0D%0A.txt");
    expect(res.text).toBe('hello');
  });

  describe('message detail and the AI assistant', () => {
    it('404s a detail read for a message that is not there', async () => {
      const res = await apiRequest(app).get('/api/inbox/messages/absent').expect(404);

      expect(res.body.error).toBe('Message not found');
    });

    it('returns the stored message', async () => {
      seedMessage('m1', { subject: 'Hello' });

      const res = await apiRequest(app).get('/api/inbox/messages/m1').expect(200);

      expect(res.body.data).toMatchObject({ id: 'm1', subject: 'Hello' });
    });

    it('summarizes a message', async () => {
      seedMessage('m1');
      emailMocks.ai.summarizeMessage.mockResolvedValue({ summary: 'short version' });

      const res = await apiRequest(app).post('/api/inbox/messages/m1/summarize').send({}).expect(200);

      expect(res.body.data).toEqual({ summary: 'short version' });
    });

    it('404s a summarize for a message that is not there', async () => {
      const res = await apiRequest(app).post('/api/inbox/messages/absent/summarize').send({}).expect(404);

      expect(res.body.error).toBe('Message not found');
    });

    it('passes a requested writing style to the smart replies', async () => {
      seedMessage('m1');
      emailMocks.ai.generateSmartReplies.mockResolvedValue([{ text: 'Sure' }]);

      await apiRequest(app).post('/api/inbox/messages/m1/smart-replies').send({ style: 'formal' }).expect(200);

      expect(emailMocks.ai.generateSmartReplies).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }), 'formal', {
        params: {},
      });
    });

    it('passes undefined rather than a default style when none is sent', async () => {
      // The service has its own default; sending one from here would override it.
      seedMessage('m1');
      emailMocks.ai.generateSmartReplies.mockResolvedValue([]);

      await apiRequest(app).post('/api/inbox/messages/m1/smart-replies').send({}).expect(200);

      expect(emailMocks.ai.generateSmartReplies).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'm1' }),
        undefined,
        { params: {} },
      );
    });

    it('classifies a message', async () => {
      seedMessage('m1');
      emailMocks.ai.classifyMessage.mockResolvedValue({ category: 'work' });

      const res = await apiRequest(app).post('/api/inbox/messages/m1/classify').send({}).expect(200);

      expect(res.body.data).toEqual({ category: 'work' });
    });

    it('translates a message, defaulting the target language to English', async () => {
      seedMessage('m1');
      emailMocks.ai.translateMessage.mockResolvedValue('translated');

      const res = await apiRequest(app).post('/api/inbox/messages/m1/translate').send({}).expect(200);

      expect(res.body.data).toEqual({ translated: 'translated' });
      expect(emailMocks.ai.translateMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }), 'English', {
        params: {},
      });
    });

    it('honours an explicit target language', async () => {
      seedMessage('m1');
      emailMocks.ai.translateMessage.mockResolvedValue('traduit');

      await apiRequest(app).post('/api/inbox/messages/m1/translate').send({ targetLanguage: 'French' }).expect(200);

      expect(emailMocks.ai.translateMessage).toHaveBeenCalledWith(expect.anything(), 'French', { params: {} });
    });

    it('passes the chosen model and sampling parameters to the AI', async () => {
      // This is what makes the panel's model pill functional: the selection
      // travels with the request instead of the server always using its default.
      seedMessage('m1');
      emailMocks.ai.summarizeMessage.mockResolvedValue({ bullets: [] });

      await apiRequest(app)
        .post('/api/inbox/messages/m1/summarize')
        .send({ modelId: 'gemma4:e4b', params: { temperature: 0.4, maxTokens: 700 } })
        .expect(200);

      expect(emailMocks.ai.summarizeMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }), {
        modelId: 'gemma4:e4b',
        params: { temperature: 0.4, maxTokens: 700 },
      });
    });

    it('drops junk from the parameter payload', async () => {
      seedMessage('m1');
      emailMocks.ai.summarizeMessage.mockResolvedValue({ bullets: [] });

      await apiRequest(app)
        .post('/api/inbox/messages/m1/summarize')
        .send({ modelId: '', params: { temperature: 'hot', maxTokens: 512, evil: true, seed: Number.NaN } })
        .expect(200);

      expect(emailMocks.ai.summarizeMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }), {
        params: { maxTokens: 512 },
      });
    });

    it('parses a conversation thread', async () => {
      seedMessage('m1');
      emailMocks.ai.parseThread.mockReturnValue([{ role: 'user', content: 'hi' }]);

      const res = await apiRequest(app).get('/api/inbox/messages/m1/thread').expect(200);

      expect(res.body.data).toEqual([{ role: 'user', content: 'hi' }]);
    });

    it('returns the cached summary, including null when there is none', async () => {
      emailMocks.ai.getCachedSummary.mockReturnValue(null);

      const res = await apiRequest(app).get('/api/inbox/messages/m1/summary').expect(200);

      expect(res.body.data).toBeNull();
    });

    it('extracts a writing style from at most twenty sent messages', async () => {
      // The cap is the point: a style sample should not walk an entire mailbox.
      for (let index = 0; index < 25; index += 1) {
        seedMessage(`sent-${index}`, { accountId: 'acc-1', folder: 'sent' });
      }
      seedMessage('received', { accountId: 'acc-1', folder: 'inbox' });
      emailMocks.ai.extractWritingStyle.mockResolvedValue({ tone: 'brisk' });

      const res = await apiRequest(app).get('/api/inbox/accounts/acc-1/style').expect(200);

      expect(res.body.data).toEqual({ tone: 'brisk' });
      const [accountId, samples] = emailMocks.ai.extractWritingStyle.mock.calls[0] as [string, unknown[]];
      expect(accountId).toBe('acc-1');
      expect(samples).toHaveLength(20);
    });
  });
});

describe('email accounts', () => {
  it('lists the stored accounts', async () => {
    seedAccount('acc-1');
    seedAccount('acc-2');

    const res = await apiRequest(app).get('/api/inbox/accounts').expect(200);

    expect((res.body.data as Array<{ id: string }>).map((a) => a.id)).toEqual(['acc-1', 'acc-2']);
  });

  it('creates an account, consumes the sign-in session and starts syncing it', async () => {
    const res = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ email: 'me@test', provider: 'gmail', oauthSessionId: 'sess-1' })
      .expect(201);

    expect(res.body.data).toMatchObject({ email: 'me@test', provider: 'gmail', status: 'disconnected' });
    // The session is applied to the candidate, then released -- its tokens now live on
    // the account, so leaving it open would leak a second copy.
    expect(emailMocks.oauth.applySession).toHaveBeenCalledWith('sess-1', expect.anything());
    expect(emailMocks.oauth.releaseSession).toHaveBeenCalledWith('sess-1');
    expect(emailMocks.sync.saveEmailAccount).toHaveBeenCalled();
    expect(emailMocks.restartAccountSync).toHaveBeenCalled();
  });

  it('defaults a password account to the password auth method', async () => {
    const res = await apiRequest(app).post('/api/inbox/accounts').send({ email: 'me@test' }).expect(201);

    expect(res.body.data).toMatchObject({ authMethod: 'password' });
  });

  it('fills in every default for a body that names only an address', async () => {
    // The modal sends only what the user typed; the payload normaliser is what gives the
    // row a usable IMAP/SMTP shape (and `imapUsername` falls back to the address).
    const res = await apiRequest(app).post('/api/inbox/accounts').send({ email: 'only@test' }).expect(201);

    expect(res.body.data).toMatchObject({
      label: 'Email Account',
      imapHost: '',
      imapPort: 993,
      imapSecurity: 'ssl',
      imapUsername: 'only@test',
      smtpHost: '',
      smtpPort: 587,
      smtpSecurity: 'starttls',
      smtpUsername: 'only@test',
    });
  });

  it('attaches a calendar sign-in and releases that session too', async () => {
    // AAD issues one token per resource, so the calendar has its own device-code session;
    // both are spent once their tokens live on the account.
    const res = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({
        email: 'me@outlook.com',
        provider: 'outlook',
        authMethod: 'oauth2',
        oauthAccessToken: 'tok',
        oauthScopes: ['IMAP.AccessAsUser.All'],
        oauthSessionId: 'sess-mail',
        calendarOAuthSessionId: 'sess-cal',
      })
      .expect(201);

    expect(res.body.data).toMatchObject({ authMethod: 'oauth2' });
    expect(emailMocks.oauth.applyCalendarSession).toHaveBeenCalledWith('sess-cal', expect.anything());
    expect(emailMocks.oauth.releaseSession).toHaveBeenCalledWith('sess-cal');
  });

  it('keeps oauth2 for a provider that has an OAuth path, and fills in the provider', async () => {
    const res = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ email: 'me@outlook.com', provider: 'outlook', authMethod: 'oauth2', oauthAccessToken: 'tok' })
      .expect(201);

    // The policy wins over the client for the provider id itself.
    expect(res.body.data).toMatchObject({ authMethod: 'oauth2', oauthProvider: 'microsoft' });
  });

  it('downgrades an oauth2 account for a provider with no OAuth path', async () => {
    // This is the rule that stops an unrefreshable account being stored: Yahoo has an app
    // password and no device flow, so a token written against it could never be renewed.
    const res = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ email: 'me@yahoo.com', provider: 'yahoo', authMethod: 'oauth2', oauthAccessToken: 'tok' })
      .expect(201);

    expect(res.body.data).toMatchObject({ authMethod: 'password' });
    // The orphaned token fields are *dropped*, not blanked -- `undefined` would leave
    // the keys present, which the type system treats as a different thing.
    for (const key of ['oauthProvider', 'oauthAccessToken', 'oauthRefreshToken', 'oauthTokenExpiry', 'oauthScopes']) {
      expect(res.body.data).not.toHaveProperty(key);
    }
  });

  it('infers oauth2 from a token when the method is not stated', async () => {
    const res = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ email: 'me@outlook.com', provider: 'outlook', oauthAccessToken: 'tok' })
      .expect(201);

    expect(res.body.data).toMatchObject({ authMethod: 'oauth2' });
  });

  it('tests a connection, applying an in-flight session first', async () => {
    emailMocks.sync.testConnection.mockResolvedValue({ imap: true, smtp: true });

    const res = await apiRequest(app)
      .post('/api/inbox/accounts/test')
      .send({ email: 'me@test', oauthSessionId: 'sess-2' })
      .expect(200);

    expect(res.body.data).toEqual({ imap: true, smtp: true });
    expect(emailMocks.oauth.applySession).toHaveBeenCalledWith('sess-2', expect.anything());
  });
});

describe('account lifecycle', () => {
  it('404s an update for an account that is not there', async () => {
    emailMocks.sync.getEmailAccount.mockReturnValue(undefined);

    const res = await apiRequest(app).put('/api/inbox/accounts/absent').send({ label: 'x' }).expect(404);

    expect(res.body.error).toBe('Account not found');
  });

  it('merges an update onto the stored account and re-applies its sync', async () => {
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1', label: 'Before', provider: 'gmail' });

    const res = await apiRequest(app).put('/api/inbox/accounts/acc-1').send({ label: 'After' }).expect(200);

    expect(res.body.data).toMatchObject({ id: 'acc-1', label: 'After' });
    expect(emailMocks.restartAccountSync).toHaveBeenCalled();
    // No session was named, so none is released.
    expect(emailMocks.oauth.releaseSession).not.toHaveBeenCalled();
  });

  it('stamps a new mailbox with the project it was connected in', async () => {
    const res = await apiRequest(app)
      .post('/api/inbox/accounts')
      .send({ email: 'me@test', projectId: 'project-aiclip' })
      .expect(201);

    // The panel filters by this, so it has to reach the stored row — the response is the same object
    // that was saved.
    expect(res.body.data).toMatchObject({ email: 'me@test', projectId: 'project-aiclip' });
    expect(emailMocks.sync.saveEmailAccount).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'project-aiclip' }),
    );
  });

  it('cannot re-scope a mailbox on edit, even when the payload names another project', async () => {
    emailMocks.sync.getEmailAccount.mockReturnValue({
      id: 'acc-1',
      label: 'Work',
      provider: 'gmail',
      projectId: 'project-aiclip',
    });

    // Editing from a window scoped to another project must not move the mailbox: `PUT` merges, so the
    // stored value is pinned after the spread rather than trusted from the body.
    const res = await apiRequest(app)
      .put('/api/inbox/accounts/acc-1')
      .send({ label: 'Renamed', projectId: 'project-lofiaistudio' })
      .expect(200);

    expect(res.body.data).toMatchObject({ label: 'Renamed', projectId: 'project-aiclip' });
  });

  it('attaches a calendar sign-in on update and releases that session too', async () => {
    // The calendar consent can be granted after the mailbox is already connected, so the
    // update path has to apply *and* spend that session exactly as the create path does.
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1', provider: 'outlook', authMethod: 'oauth2' });

    const res = await apiRequest(app)
      .put('/api/inbox/accounts/acc-1')
      .send({ calendarOAuthSessionId: 'sess-cal-2' })
      .expect(200);

    expect(res.body.data).toMatchObject({ id: 'acc-1' });
    expect(emailMocks.oauth.applyCalendarSession).toHaveBeenCalledWith('sess-cal-2', expect.anything());
    expect(emailMocks.oauth.releaseSession).toHaveBeenCalledWith('sess-cal-2');
  });

  it('404s a delete for an account that is not there', async () => {
    const res = await apiRequest(app).delete('/api/inbox/accounts/absent').expect(404);

    expect(res.body.error).toBe('Account not found');
    expect(emailMocks.stopAccountSync).not.toHaveBeenCalled();
  });

  it('deletes an account and stops watching it', async () => {
    seedAccount('acc-1');

    const res = await apiRequest(app).delete('/api/inbox/accounts/acc-1').expect(200);

    expect(res.body.data).toEqual({ success: true });
    expect(emailMocks.stopAccountSync).toHaveBeenCalledWith('acc-1');
    const list = await apiRequest(app).get('/api/inbox/accounts').expect(200);
    expect(list.body.data).toEqual([]);
  });

  it('reports the live-sync state per account', async () => {
    emailMocks.watcher.statuses.mockReturnValue({ 'acc-1': 'idle' });

    const res = await apiRequest(app).get('/api/inbox/watchers').expect(200);

    expect(res.body.data).toEqual({ 'acc-1': 'idle' });
  });

  it('syncs one account, and all of them', async () => {
    emailMocks.sync.syncAccount.mockResolvedValue({ fetched: 3 });
    emailMocks.sync.syncAllAccounts.mockResolvedValue(new Map([['acc-1', { fetched: 3 }]]));

    const one = await apiRequest(app).post('/api/inbox/accounts/acc-1/sync').send({}).expect(200);
    const all = await apiRequest(app).post('/api/inbox/sync-all').send({}).expect(200);

    expect(one.body.data).toEqual({ fetched: 3 });
    // The Map is flattened to an object, because that is what JSON can carry.
    expect(all.body.data).toEqual({ 'acc-1': { fetched: 3 } });
  });
});

describe('OAuth device-code sign-in', () => {
  it('starts a device-code challenge', async () => {
    emailMocks.oauth.startDeviceCode.mockResolvedValue({ userCode: 'ABCD', verificationUri: 'https://x' });

    const res = await apiRequest(app)
      .post('/api/inbox/oauth/microsoft/device/start')
      .send({ clientId: 'client-1', tenant: 'common' })
      .expect(200);

    expect(res.body.data).toMatchObject({ userCode: 'ABCD' });
    expect(emailMocks.oauth.startDeviceCode).toHaveBeenCalledWith({
      provider: 'microsoft',
      clientId: 'client-1',
      tenant: 'common',
    });
  });

  it('400s a sign-in the OAuth service rejected as a user error', async () => {
    // `EmailOAuthError` means the request was understood and refused -- a bad client id,
    // say -- which is a 400 rather than a server fault.
    const { EmailOAuthError } = await import('../../services/email/emailOAuth.js');
    emailMocks.oauth.startDeviceCode.mockRejectedValue(new EmailOAuthError('unknown client id'));

    const res = await apiRequest(app).post('/api/inbox/oauth/microsoft/device/start').send({}).expect(400);

    expect(res.body.error).toBe('unknown client id');
  });

  it('500s a sign-in that failed for any other reason', async () => {
    emailMocks.oauth.startDeviceCode.mockRejectedValue(new Error('network unreachable'));

    const res = await apiRequest(app).post('/api/inbox/oauth/microsoft/device/start').send({}).expect(500);

    expect(res.body.error).toBe('network unreachable');
  });

  it('400s a poll with no session id', async () => {
    const res = await apiRequest(app).post('/api/inbox/oauth/microsoft/device/poll').send({}).expect(400);

    expect(res.body.error).toBe('A sessionId is required');
    expect(emailMocks.oauth.pollDeviceCode).not.toHaveBeenCalled();
  });

  it('polls an in-flight sign-in', async () => {
    emailMocks.oauth.pollDeviceCode.mockResolvedValue({ status: 'pending' });

    const res = await apiRequest(app)
      .post('/api/inbox/oauth/microsoft/device/poll')
      .send({ sessionId: 'sess-1' })
      .expect(200);

    expect(res.body.data).toEqual({ status: 'pending' });
  });

  it('abandons an in-flight sign-in', async () => {
    const res = await apiRequest(app).delete('/api/inbox/oauth/sessions/sess-1').expect(200);

    expect(res.body.data).toEqual({ success: true });
    expect(emailMocks.oauth.releaseSession).toHaveBeenCalledWith('sess-1');
  });

  it('asks for the calendar scopes when the sign-in is for a calendar', async () => {
    // The mail token cannot call Graph, so the purpose has to reach the service.
    emailMocks.oauth.startDeviceCode.mockResolvedValue({ userCode: 'ABCD' });

    await apiRequest(app)
      .post('/api/inbox/oauth/microsoft/device/start')
      .send({ clientId: 'cid', tenant: 'consumers', purpose: 'calendar' })
      .expect(200);

    expect(emailMocks.oauth.startDeviceCode).toHaveBeenCalledWith(
      expect.objectContaining({ tenant: 'consumers', purpose: 'calendar' }),
    );
  });

  it('reports a poll failure in the standard envelope', async () => {
    emailMocks.oauth.pollDeviceCode.mockRejectedValue(new Error('oauth endpoint down'));

    const res = await apiRequest(app)
      .post('/api/inbox/oauth/microsoft/device/poll')
      .send({ sessionId: 'sess-1' })
      .expect(500);

    expect(res.body.error).toBe('oauth endpoint down');
  });

  it('404s a token refresh for an account that is not there', async () => {
    emailMocks.sync.getEmailAccount.mockReturnValue(undefined);

    const res = await apiRequest(app).post('/api/inbox/accounts/absent/oauth/refresh').send({}).expect(404);

    expect(res.body.error).toBe('Account not found');
  });

  it('forces a refresh by presenting the account with no cached token', async () => {
    // The account is passed in *stale*, so `ensureFreshToken` cannot decide the token is
    // still good and has to go and renew it.
    emailMocks.sync.getEmailAccount.mockReturnValue({
      id: 'acc-1',
      oauthAccessToken: 'old-token',
      oauthTokenExpiry: '2026-01-01T00:00:00.000Z',
    });
    emailMocks.oauth.ensureFreshToken.mockImplementation(async (account: Record<string, unknown>) => ({
      account: { ...account, oauthTokenExpiry: '2026-12-31T00:00:00.000Z' },
      refreshed: true,
    }));

    const res = await apiRequest(app).post('/api/inbox/accounts/acc-1/oauth/refresh').send({}).expect(200);

    expect(res.body.data).toMatchObject({ refreshed: true, expiresAt: '2026-12-31T00:00:00.000Z' });
    expect(emailMocks.sync.saveEmailAccount).toHaveBeenCalled();
    const presented = emailMocks.oauth.ensureFreshToken.mock.calls[0][0] as Record<string, unknown>;
    expect(presented).not.toHaveProperty('oauthAccessToken');
    expect(presented).not.toHaveProperty('oauthTokenExpiry');
  });

  it('does not save when nothing was refreshed', async () => {
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });
    emailMocks.oauth.ensureFreshToken.mockImplementation(async (account: Record<string, unknown>) => ({
      account,
      refreshed: false,
    }));

    const res = await apiRequest(app).post('/api/inbox/accounts/acc-1/oauth/refresh').send({}).expect(200);

    expect(res.body.data).toMatchObject({ refreshed: false });
    expect(emailMocks.sync.saveEmailAccount).not.toHaveBeenCalled();
  });
});

describe('compose and sending', () => {
  it('404s a compose for an account that is not there', async () => {
    emailMocks.sync.getEmailAccount.mockReturnValue(undefined);

    const res = await apiRequest(app).post('/api/inbox/compose').send({ accountId: 'absent' }).expect(404);

    expect(res.body.error).toBe('Account not found');
    expect(emailMocks.send.sendEmail).not.toHaveBeenCalled();
  });

  it('400s a send the mail server refused, with its own reason', async () => {
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });
    emailMocks.send.sendEmail.mockResolvedValue({ success: false, error: 'SMTP said 550' });

    const res = await apiRequest(app).post('/api/inbox/compose').send({ accountId: 'acc-1' }).expect(400);

    expect(res.body.error).toBe('SMTP said 550');
  });

  it('falls back to a generic message when the send failed without one', async () => {
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });
    emailMocks.send.sendEmail.mockResolvedValue({ success: false });

    const res = await apiRequest(app).post('/api/inbox/compose').send({ accountId: 'acc-1' }).expect(400);

    expect(res.body.error).toBe('Send failed');
  });

  it('sends the message and reports the result', async () => {
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });
    emailMocks.send.sendEmail.mockResolvedValue({ success: true, messageId: 'sent-1' });

    const res = await apiRequest(app)
      .post('/api/inbox/compose')
      .send({ accountId: 'acc-1', to: 'you@test', subject: 'Hi', body: 'Hello' })
      .expect(200);

    expect(res.body.data).toMatchObject({ success: true, messageId: 'sent-1' });
    expect(emailMocks.send.sendEmail).toHaveBeenCalledWith(
      { id: 'acc-1' },
      expect.objectContaining({ to: 'you@test', subject: 'Hi' }),
    );
  });
});

describe('scheduling', () => {
  it('schedules an email for later, splitting the compose fields off the routing ones', async () => {
    emailMocks.send.scheduleEmail.mockResolvedValue({ id: 'sched-1', status: 'pending' });

    const res = await apiRequest(app)
      .post('/api/inbox/schedule')
      .send({ accountId: 'acc-1', scheduledAt: '2026-07-01T09:00:00.000Z', to: 'you@test' })
      .expect(201);

    expect(res.body.data).toMatchObject({ id: 'sched-1' });
    expect(emailMocks.send.scheduleEmail).toHaveBeenCalledWith('acc-1', { to: 'you@test' }, '2026-07-01T09:00:00.000Z');
  });

  it('lists the scheduled emails', async () => {
    emailMocks.send.getScheduledEmails.mockReturnValue([{ id: 'sched-1', status: 'pending' }]);

    const res = await apiRequest(app).get('/api/inbox/scheduled').expect(200);

    expect(res.body.data).toHaveLength(1);
  });

  it('404s a reschedule for an email that is not queued', async () => {
    emailMocks.send.getScheduledEmails.mockReturnValue([]);

    const res = await apiRequest(app)
      .put('/api/inbox/scheduled/absent')
      .send({ scheduledAt: '2026-07-01T09:00:00.000Z' })
      .expect(404);

    expect(res.body.error).toBe('Scheduled email not found');
  });

  it('400s a reschedule of an email that already went out, naming its status', async () => {
    emailMocks.send.getScheduledEmails.mockReturnValue([{ id: 'sched-1', status: 'sent' }]);

    const res = await apiRequest(app).put('/api/inbox/scheduled/sched-1').send({}).expect(400);

    expect(res.body.error).toBe('That email was already sent, so it cannot be changed.');
    expect(emailMocks.send.updateScheduledEmail).not.toHaveBeenCalled();
  });

  it('400s a reschedule to an unparseable time', async () => {
    emailMocks.send.getScheduledEmails.mockReturnValue([
      { id: 'sched-1', status: 'pending', scheduledAt: '2026-07-01T09:00:00.000Z' },
    ]);

    const res = await apiRequest(app)
      .put('/api/inbox/scheduled/sched-1')
      .send({ scheduledAt: 'not a date' })
      .expect(400);

    expect(res.body.error).toBe('A valid scheduledAt time is required');
  });

  it('keeps the existing time when a reschedule only edits the body', async () => {
    emailMocks.send.getScheduledEmails.mockReturnValue([
      {
        id: 'sched-1',
        status: 'pending',
        scheduledAt: '2026-07-01T09:00:00.000Z',
        accountId: 'acc-1',
        composeRequest: { subject: 'Before', accountId: 'acc-1' },
      },
    ]);
    emailMocks.send.updateScheduledEmail.mockReturnValue({ id: 'sched-1', status: 'pending', subject: 'After' });

    const res = await apiRequest(app).put('/api/inbox/scheduled/sched-1').send({ subject: 'After' }).expect(200);

    expect(res.body.data).toMatchObject({ subject: 'After' });
    expect(emailMocks.send.updateScheduledEmail).toHaveBeenCalledWith('sched-1', {
      scheduledAt: '2026-07-01T09:00:00.000Z',
      composeRequest: { subject: 'After', accountId: 'acc-1' },
    });
  });

  it('409s a reschedule that lost the race with the scheduler', async () => {
    // It was pending when read and is not any more: a conflict, not a bad request.
    emailMocks.send.getScheduledEmails.mockReturnValue([
      {
        id: 'sched-1',
        status: 'pending',
        scheduledAt: '2026-07-01T09:00:00.000Z',
        accountId: 'acc-1',
        composeRequest: {},
      },
    ]);
    emailMocks.send.updateScheduledEmail.mockReturnValue(undefined);

    const res = await apiRequest(app).put('/api/inbox/scheduled/sched-1').send({}).expect(409);

    expect(res.body.error).toBe('Scheduled email is no longer pending');
  });

  it('404s cancelling an email that is not queued', async () => {
    emailMocks.send.cancelScheduledEmail.mockReturnValue(false);

    const res = await apiRequest(app).delete('/api/inbox/scheduled/absent').expect(404);

    expect(res.body.error).toBe('Scheduled email not found');
  });

  it('cancels a queued email', async () => {
    emailMocks.send.cancelScheduledEmail.mockReturnValue(true);

    const res = await apiRequest(app).delete('/api/inbox/scheduled/sched-1').expect(200);

    expect(res.body.data).toEqual({ success: true });
  });
});

describe('the update path reconciles an account that normalization never saw', () => {
  it('downgrades a stored oauth2 account whose provider has no OAuth path', async () => {
    // `POST /accounts` normalizes first, which already downgrades -- so the final guard in
    // `reconcileAuthMethod` is only reachable from an *update*, where the account comes
    // from storage plus the body. A row written before the rule existed is exactly that.
    emailMocks.sync.getEmailAccount.mockReturnValue({
      id: 'acc-1',
      provider: 'yahoo',
      authMethod: 'oauth2',
      oauthProvider: 'microsoft',
      oauthAccessToken: 'stale',
      oauthRefreshToken: 'stale',
      oauthTokenExpiry: '2026-01-01T00:00:00.000Z',
      oauthScopes: ['mail'],
    });

    const res = await apiRequest(app).put('/api/inbox/accounts/acc-1').send({ label: 'Renamed' }).expect(200);

    expect(res.body.data).toMatchObject({ authMethod: 'password', label: 'Renamed' });
    for (const key of ['oauthProvider', 'oauthAccessToken', 'oauthRefreshToken', 'oauthTokenExpiry', 'oauthScopes']) {
      expect(res.body.data).not.toHaveProperty(key);
    }
  });

  it('repairs a Gmail oauth2 account whose stored provider is the wrong one', async () => {
    // Gmail now has a device flow, so a row written while it did not is *corrected* rather than
    // downgraded: the tokens stay, and the provider id becomes the one Google's flow uses.
    emailMocks.sync.getEmailAccount.mockReturnValue({
      id: 'acc-1',
      provider: 'gmail',
      authMethod: 'oauth2',
      oauthProvider: 'microsoft',
      oauthAccessToken: 'still-valid',
    });

    const res = await apiRequest(app).put('/api/inbox/accounts/acc-1').send({ label: 'Renamed' }).expect(200);

    expect(res.body.data).toMatchObject({ authMethod: 'oauth2', oauthProvider: 'google', label: 'Renamed' });
    expect(res.body.data.oauthAccessToken).toBe('still-valid');
  });

  it('trusts the policy over the client for the oauth provider id', async () => {
    // An update that names a different provider is overruled: `microsoft` is the only
    // OAuth path Outlook has.
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1', provider: 'outlook', authMethod: 'oauth2' });

    const res = await apiRequest(app).put('/api/inbox/accounts/acc-1').send({ oauthProvider: 'google' }).expect(200);

    expect(res.body.data).toMatchObject({ oauthProvider: 'microsoft' });
  });
});

describe('every service-backed route reports a throwing dependency', () => {
  /**
   * One row per route: the stub to break, the request to make, and anything to seed.
   *
   * Each handler wraps its body in the same try/catch, so the catch is its own line and
   * the only way to reach it is to make the dependency fail. A table rather than
   * twenty-odd near-identical tests.
   */
  const CASES: Array<{
    name: string;
    group: 'sync' | 'send' | 'ai' | 'watcher' | 'imap' | 'oauth';
    method: string;
    request: () => Promise<{ status: number; body: unknown }>;
    seed?: () => void;
    /**
     * The dependency is called *synchronously*, so it has to throw rather than reject.
     * `mockRejectedValue` would hand the handler a rejected promise, which is truthy --
     * the route would answer 200 and the rejection would go unhandled.
     */
    sync?: boolean;
  }> = [
    {
      name: 'accounts/test',
      group: 'sync',
      method: 'testConnection',
      request: () => apiRequest(app).post('/api/inbox/accounts/test').send({ email: 'x' }),
    },
    {
      name: 'accounts/:id/sync',
      group: 'sync',
      method: 'syncAccount',
      request: () => apiRequest(app).post('/api/inbox/accounts/acc-1/sync').send({}),
    },
    {
      name: 'sync-all',
      group: 'sync',
      method: 'syncAllAccounts',
      request: () => apiRequest(app).post('/api/inbox/sync-all').send({}),
    },
    {
      name: 'watchers',
      group: 'watcher',
      method: 'statuses',
      sync: true,
      request: () => apiRequest(app).get('/api/inbox/watchers'),
    },
    {
      name: 'oauth device poll',
      group: 'oauth',
      method: 'pollDeviceCode',
      request: () => apiRequest(app).post('/api/inbox/oauth/microsoft/device/poll').send({ sessionId: 's' }),
    },
    {
      name: 'oauth session release',
      group: 'oauth',
      method: 'releaseSession',
      sync: true,
      request: () => apiRequest(app).delete('/api/inbox/oauth/sessions/s'),
    },
    {
      name: 'oauth refresh',
      group: 'oauth',
      method: 'ensureFreshToken',
      request: () => apiRequest(app).post('/api/inbox/accounts/acc-1/oauth/refresh').send({}),
      seed: () => emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' }),
    },
    {
      name: 'compose',
      group: 'send',
      method: 'sendEmail',
      request: () => apiRequest(app).post('/api/inbox/compose').send({ accountId: 'acc-1' }),
      seed: () => emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' }),
    },
    {
      name: 'schedule',
      group: 'send',
      method: 'scheduleEmail',
      request: () => apiRequest(app).post('/api/inbox/schedule').send({ accountId: 'acc-1', scheduledAt: 'x' }),
    },
    {
      name: 'scheduled list',
      group: 'send',
      method: 'getScheduledEmails',
      sync: true,
      request: () => apiRequest(app).get('/api/inbox/scheduled'),
    },
    {
      name: 'scheduled cancel',
      group: 'send',
      method: 'cancelScheduledEmail',
      sync: true,
      request: () => apiRequest(app).delete('/api/inbox/scheduled/sched-1'),
    },
    {
      name: 'summarize',
      group: 'ai',
      method: 'summarizeMessage',
      request: () => apiRequest(app).post('/api/inbox/messages/m1/summarize').send({}),
      seed: () => seedMessage('m1'),
    },
    {
      name: 'smart replies',
      group: 'ai',
      method: 'generateSmartReplies',
      request: () => apiRequest(app).post('/api/inbox/messages/m1/smart-replies').send({}),
      seed: () => seedMessage('m1'),
    },
    {
      name: 'classify',
      group: 'ai',
      method: 'classifyMessage',
      request: () => apiRequest(app).post('/api/inbox/messages/m1/classify').send({}),
      seed: () => seedMessage('m1'),
    },
    {
      name: 'writing style',
      group: 'ai',
      method: 'extractWritingStyle',
      request: () => apiRequest(app).get('/api/inbox/accounts/acc-1/style'),
    },
    {
      name: 'translate',
      group: 'ai',
      method: 'translateMessage',
      request: () => apiRequest(app).post('/api/inbox/messages/m1/translate').send({}),
      seed: () => seedMessage('m1'),
    },
    {
      name: 'thread',
      group: 'ai',
      method: 'parseThread',
      sync: true,
      request: () => apiRequest(app).get('/api/inbox/messages/m1/thread'),
      seed: () => seedMessage('m1'),
    },
    {
      name: 'cached summary',
      group: 'ai',
      method: 'getCachedSummary',
      sync: true,
      request: () => apiRequest(app).get('/api/inbox/messages/m1/summary'),
    },
    {
      name: 'attachment',
      group: 'imap',
      method: 'fetchMessageAttachment',
      request: () => apiRequest(app).get('/api/inbox/messages/m1/attachments/0'),
      seed: () => {
        seedMessage('m1');
        emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });
      },
    },
    {
      name: 'move',
      group: 'imap',
      method: 'moveMessageToFolder',
      request: () => apiRequest(app).post('/api/inbox/messages/m1/move').send({ folder: 'trash' }),
      seed: () => {
        seedMessage('m1');
        emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });
      },
    },
    {
      name: 'flag push',
      group: 'imap',
      method: 'applyMessageFlags',
      request: () => apiRequest(app).post('/api/inbox/messages/m1/read').send({ read: true }),
      seed: () => {
        seedMessage('m1');
        emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });
      },
    },
    {
      name: 'star flag push',
      group: 'imap',
      method: 'applyMessageFlags',
      request: () => apiRequest(app).post('/api/inbox/messages/m1/star').send({ starred: true }),
      seed: () => {
        seedMessage('m1');
        emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1' });
      },
    },
    {
      name: 'create account',
      group: 'sync',
      method: 'saveEmailAccount',
      sync: true,
      request: () => apiRequest(app).post('/api/inbox/accounts').send({ email: 'me@test' }),
    },
  ];

  for (const testCase of CASES) {
    it(`500s ${testCase.name}`, async () => {
      testCase.seed?.();
      const group = emailMocks[testCase.group] as unknown as Record<string, ReturnType<typeof vi.fn>>;
      if (testCase.sync) {
        group[testCase.method]!.mockImplementation(() => {
          throw new Error('service exploded');
        });
      } else {
        group[testCase.method]!.mockRejectedValue(new Error('service exploded'));
      }

      const res = await testCase.request();

      expect(res.status).toBe(500);
      expect(res.body).toMatchObject({ success: false, error: 'service exploded' });
    });
  }
});

describe('repository-backed routes report a throwing store', () => {
  /**
   * These handlers never reach a service, so breaking a service stub cannot reach their
   * catch -- the store is what has to fail.
   */
  async function withThrowingStore<T extends object>(target: T, method: keyof T, run: () => Promise<void>) {
    const spy = vi.spyOn(target, method).mockImplementation(() => {
      throw new Error('store exploded');
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
  }

  /** Asserts a request answers 500 with the store's message in the envelope. */
  async function expectStoreFailure(request: Promise<{ status: number; body: unknown }>) {
    const res = await request;
    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ success: false, error: 'store exploded' });
  }

  it('500s the account list', async () => {
    await withThrowingStore(repos.inboxAccountRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).get('/api/inbox/accounts')),
    );
  });

  it('500s the message list', async () => {
    await withThrowingStore(repos.inboxMessageRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).get('/api/inbox/messages')),
    );
  });

  it('500s a message detail read', async () => {
    await withThrowingStore(repos.inboxMessageRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).get('/api/inbox/messages/m1')),
    );
  });

  it('500s the inbox summary', async () => {
    await withThrowingStore(repos.inboxMessageRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).get('/api/inbox/summary')),
    );
  });

  it('500s deleting an account', async () => {
    seedAccount('acc-1');

    await withThrowingStore(repos.inboxAccountRepository, 'replace', () =>
      expectStoreFailure(apiRequest(app).delete('/api/inbox/accounts/acc-1')),
    );
  });

  it('500s updating an account when the store refuses the save', async () => {
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1', provider: 'gmail' });
    emailMocks.sync.saveEmailAccount.mockImplementation(() => {
      throw new Error('store exploded');
    });

    await expectStoreFailure(apiRequest(app).put('/api/inbox/accounts/acc-1').send({ label: 'x' }));
  });

  it('500s a reschedule when the store refuses the update', async () => {
    emailMocks.send.getScheduledEmails.mockReturnValue([
      {
        id: 'sched-1',
        status: 'pending',
        scheduledAt: '2026-07-01T09:00:00.000Z',
        accountId: 'acc-1',
        composeRequest: {},
      },
    ]);
    emailMocks.send.updateScheduledEmail.mockImplementation(() => {
      throw new Error('store exploded');
    });

    await expectStoreFailure(apiRequest(app).put('/api/inbox/scheduled/sched-1').send({}));
  });
});

describe('the remaining guards', () => {
  it('applies and releases an in-flight session on an account update', async () => {
    // The same shape as create: the tokens move onto the account, so the session is done.
    emailMocks.sync.getEmailAccount.mockReturnValue({ id: 'acc-1', provider: 'outlook', authMethod: 'oauth2' });

    await apiRequest(app).put('/api/inbox/accounts/acc-1').send({ label: 'x', oauthSessionId: 'sess-9' }).expect(200);

    expect(emailMocks.oauth.applySession).toHaveBeenCalledWith('sess-9', expect.anything());
    expect(emailMocks.oauth.releaseSession).toHaveBeenCalledWith('sess-9');
  });

  it('404s the AI routes for a message that is not there', async () => {
    // Each of these resolves the message first and answers the same 404 -- four routes,
    // one guard each, which is why they are one test rather than four.
    const requests = [
      apiRequest(app).post('/api/inbox/messages/absent/smart-replies').send({}),
      apiRequest(app).post('/api/inbox/messages/absent/classify').send({}),
      apiRequest(app).post('/api/inbox/messages/absent/translate').send({}),
      apiRequest(app).get('/api/inbox/messages/absent/thread'),
    ];

    for (const request of requests) {
      const res = await request;
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Message not found');
    }

    // None of the services were reached, so none of them can have side effects.
    expect(emailMocks.ai.generateSmartReplies).not.toHaveBeenCalled();
    expect(emailMocks.ai.classifyMessage).not.toHaveBeenCalled();
    expect(emailMocks.ai.translateMessage).not.toHaveBeenCalled();
    expect(emailMocks.ai.parseThread).not.toHaveBeenCalled();
  });
});
