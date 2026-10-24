import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComposeEmailRequest, EmailAccountConfig } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * Tests for the SMTP send service.
 *
 * It was at 49%: `inbox.integration.test.ts` drives the routes with the service stubbed, so
 * nothing covered the parts that only exist here — the message it hands nodemailer, the
 * scheduled-queue lifecycle, and `processDueScheduledEmails`'s per-row outcomes (including
 * the "write the array the loop mutated" rule its own comment records).
 *
 * `nodemailer` is mocked at the transport, so no test opens a socket.
 */
const mocks = vi.hoisted(() => ({
  sendMail: vi.fn(),
  verify: vi.fn(),
  createTransport: vi.fn(),
}));

vi.mock('nodemailer', () => ({
  default: { createTransport: mocks.createTransport },
}));

let emailSendService: typeof import('./EmailSendService.js').emailSendService;
let repos: typeof import('../repositories/index.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-email-send-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ emailSendService } = await import('./EmailSendService.js'));
  repos = await import('../repositories/index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

beforeEach(() => {
  repos.scheduledEmailRepository.replace([]);
  mocks.sendMail.mockReset();
  mocks.verify.mockReset();
  mocks.createTransport.mockReset();
  mocks.createTransport.mockReturnValue({ sendMail: mocks.sendMail, verify: mocks.verify });
  mocks.sendMail.mockResolvedValue({ messageId: '<sent@test>' });
  mocks.verify.mockResolvedValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** An account config, as the repository stores it. */
function account(overrides: Partial<EmailAccountConfig> = {}): EmailAccountConfig {
  return {
    id: 'acc-1',
    provider: 'email',
    label: 'Work',
    email: 'me@test',
    imapHost: 'imap.test',
    imapPort: 993,
    imapSecurity: 'ssl',
    imapUsername: 'me@test',
    imapPassword: 'secret',
    smtpHost: 'smtp.test',
    smtpPort: 587,
    smtpSecurity: 'starttls',
    smtpUsername: 'me@test',
    smtpPassword: 'secret',
    authMethod: 'password',
    allowInvalidCert: false,
    ...overrides,
  } as EmailAccountConfig;
}

/** A compose request. */
function compose(overrides: Partial<ComposeEmailRequest> = {}): ComposeEmailRequest {
  return { to: ['them@test'], subject: 'Hello', body: 'Plain body', ...overrides } as ComposeEmailRequest;
}

/** A stored scheduled row. */
function seedScheduled(overrides: Record<string, unknown> = {}) {
  const row = {
    id: 'sched-1',
    accountId: 'acc-1',
    composeRequest: compose(),
    scheduledAt: new Date(Date.now() - 60_000).toISOString(),
    status: 'pending',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
  repos.scheduledEmailRepository.add(row as never);
  return row;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('sendEmail', () => {
  it('hands nodemailer the account, the recipients and the attachments', async () => {
    const result = await emailSendService.sendEmail(
      account(),
      compose({
        to: ['a@test', 'b@test'],
        cc: ['c@test'],
        bcc: ['d@test'],
        bodyHtml: '<p>Rich</p>',
        replyToMessageId: '<original@test>',
        attachments: [{ filename: 'note.txt', content: Buffer.from('hi').toString('base64'), mimeType: 'text/plain' }],
      }),
    );

    expect(result).toEqual({ success: true, messageId: '<sent@test>' });
    const message = mocks.sendMail.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(message).toMatchObject({
      from: 'me@test',
      to: 'a@test, b@test',
      cc: 'c@test',
      bcc: 'd@test',
      subject: 'Hello',
      text: 'Plain body',
      html: '<p>Rich</p>',
      inReplyTo: '<original@test>',
      references: ['<original@test>'],
    });
    // The attachment is decoded from base64 on the way out.
    expect((message.attachments as Array<Record<string, unknown>>)[0]).toMatchObject({
      filename: 'note.txt',
      contentType: 'text/plain',
    });
    expect(String((message.attachments as Array<{ content: Buffer }>)[0]?.content)).toBe('hi');
  });

  it('leaves the optional fields out when the request has none', async () => {
    await emailSendService.sendEmail(account(), compose());

    const message = mocks.sendMail.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(message.cc).toBeUndefined();
    expect(message.bcc).toBeUndefined();
    expect(message.attachments).toBeUndefined();
    expect(message.references).toBeUndefined();
  });

  it('reports a transport failure rather than throwing', async () => {
    // The caller turns this into a failed row; an exception would take the whole tick down.
    mocks.sendMail.mockRejectedValue(new Error('535 authentication failed'));

    expect(await emailSendService.sendEmail(account(), compose())).toEqual({
      success: false,
      error: '535 authentication failed',
    });
  });
});

describe('verifySmtpConnection', () => {
  it('reports a verified connection', async () => {
    expect(await emailSendService.verifySmtpConnection(account())).toEqual({ success: true });
    expect(mocks.verify).toHaveBeenCalledTimes(1);
  });

  it('reports the server’s refusal as the error', async () => {
    mocks.verify.mockRejectedValue(new Error('535 5.7.139 SmtpClientAuthentication is disabled'));

    expect(await emailSendService.verifySmtpConnection(account())).toMatchObject({
      success: false,
      error: '535 5.7.139 SmtpClientAuthentication is disabled',
    });
  });
});

describe('the scheduled queue', () => {
  it('stores a new queued email and returns it', async () => {
    const scheduled = await emailSendService.scheduleEmail('acc-1', compose(), '2026-06-01T09:00:00.000Z');

    expect(scheduled).toMatchObject({ accountId: 'acc-1', status: 'pending', scheduledAt: '2026-06-01T09:00:00.000Z' });
    expect(scheduled.id).toBeTruthy();
    expect(emailSendService.getScheduledEmails()).toHaveLength(1);
  });

  it('merges an edit over the stored compose request', async () => {
    seedScheduled();

    const updated = emailSendService.updateScheduledEmail('sched-1', {
      scheduledAt: '2026-07-01T09:00:00.000Z',
      composeRequest: { subject: 'Changed' } as ComposeEmailRequest,
    });

    // A partial compose request patches the stored one rather than replacing it, so the
    // recipient and body survive an edit to the subject.
    expect(updated).toMatchObject({ scheduledAt: '2026-07-01T09:00:00.000Z' });
    expect(updated?.composeRequest).toMatchObject({ subject: 'Changed', to: ['them@test'], body: 'Plain body' });
    expect(repos.scheduledEmailRepository.list()[0]?.composeRequest.subject).toBe('Changed');
  });

  it('leaves the compose request alone when the edit only moves the time', async () => {
    seedScheduled();

    const updated = emailSendService.updateScheduledEmail('sched-1', { scheduledAt: '2026-07-01T09:00:00.000Z' });

    expect(updated?.composeRequest.subject).toBe('Hello');
  });

  it('refuses to edit an unknown or already-sent email', async () => {
    // Only a queued message makes sense to edit.
    seedScheduled({ id: 'sent-1', status: 'sent' });

    expect(emailSendService.updateScheduledEmail('absent', {})).toBeNull();
    expect(emailSendService.updateScheduledEmail('sent-1', {})).toBeNull();
  });

  it('cancels a queued email, and reports an unknown one', () => {
    seedScheduled();

    expect(emailSendService.cancelScheduledEmail('sched-1')).toBe(true);
    expect(emailSendService.getScheduledEmails()).toHaveLength(0);
    expect(emailSendService.cancelScheduledEmail('sched-1')).toBe(false);
  });
});

describe('processDueScheduledEmails', () => {
  it('sends what is due, marks it sent and counts it', async () => {
    seedScheduled();

    const sent = await emailSendService.processDueScheduledEmails(() => account());

    expect(sent).toBe(1);
    const row = repos.scheduledEmailRepository.list()[0];
    expect(row?.status).toBe('sent');
    expect(row?.sentAt).toBeTruthy();
  });

  it('skips a message that is not pending, or not due yet', async () => {
    seedScheduled({ id: 'already-sent', status: 'sent' });
    seedScheduled({ id: 'later', scheduledAt: new Date(Date.now() + 3_600_000).toISOString() });

    expect(await emailSendService.processDueScheduledEmails(() => account())).toBe(0);
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it('fails a message whose account is gone, without sending', async () => {
    seedScheduled();

    expect(await emailSendService.processDueScheduledEmails(() => null)).toBe(0);
    expect(mocks.sendMail).not.toHaveBeenCalled();
    expect(repos.scheduledEmailRepository.list()[0]).toMatchObject({
      status: 'failed',
      error: 'Account not found',
    });
  });

  it('fails a message whose send failed, keeping the reason', async () => {
    seedScheduled();
    mocks.sendMail.mockRejectedValue(new Error('mailbox full'));

    expect(await emailSendService.processDueScheduledEmails(() => account())).toBe(0);
    expect(repos.scheduledEmailRepository.list()[0]).toMatchObject({ status: 'failed', error: 'mailbox full' });
  });

  it('keeps the error key absent when the failure carried no message', async () => {
    // A pre-existing error on the row must be cleared, and the key must not be left holding
    // `undefined` — the row is stored as JSON, where an explicit undefined disappears.
    seedScheduled({ error: 'a previous attempt failed' });
    vi.spyOn(emailSendService, 'sendEmail').mockResolvedValue({ success: false });

    await emailSendService.processDueScheduledEmails(() => account());

    const row = repos.scheduledEmailRepository.list()[0] as Record<string, unknown>;
    expect(row.status).toBe('failed');
    expect('error' in row).toBe(false);
  });

  it('persists the array the loop mutated rather than a re-read copy', async () => {
    // `list()` hands back a fresh copy, so a `replace(list())` here would save the unmutated
    // rows and every send would look pending for ever.
    seedScheduled({ id: 'first' });
    seedScheduled({ id: 'second' });

    expect(await emailSendService.processDueScheduledEmails(() => account())).toBe(2);
    expect(repos.scheduledEmailRepository.list().map((row) => row.status)).toEqual(['sent', 'sent']);
  });

  it('processes the due ones and leaves the rest alone in one pass', async () => {
    seedScheduled({ id: 'due' });
    seedScheduled({ id: 'future', scheduledAt: new Date(Date.now() + 3_600_000).toISOString() });
    seedScheduled({ id: 'gone', accountId: 'acc-2' });

    const sent = await emailSendService.processDueScheduledEmails((accountId) =>
      accountId === 'acc-1' ? account() : null,
    );

    expect(sent).toBe(1);
    const byId = Object.fromEntries(repos.scheduledEmailRepository.list().map((row) => [row.id, row.status]));
    expect(byId).toEqual({ due: 'sent', future: 'pending', gone: 'failed' });
  });
});
