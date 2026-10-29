import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

const configDir = mkdtempSync(join(tmpdir(), 'lofiai-pwreset-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

// The mail is the one side effect this service has; asserting on it is the point of the tests.
const sent = vi.hoisted(() => ({ messages: [] as Array<{ to: string[]; subject: string; body: string }> }));
vi.mock('../email/EmailSendService.js', () => ({
  emailSendService: {
    sendEmail: async (_account: unknown, request: { to: string[]; subject: string; body: string }) => {
      sent.messages.push(request);
      return { success: true, messageId: 'm1' };
    },
  },
}));

const { confirmPasswordReset, prunePasswordResets, requestPasswordReset, RESET_TTL_MS } =
  await import('./passwordReset.js');
const { createApiToken, getApiTokenByToken, listApiTokensForUser } = await import('./apiTokens.js');
const { createSession, getSessionByToken, hashToken, listSessionsForUser } = await import('./sessions.js');
const { hashPassword, verifyPassword } = await import('./password.js');
const { inboxAccountRepository, passwordResetRepository, userRepository } = await import('../repositories/index.js');

/** A user row in the shape the service reads. */
function addUser(overrides: Record<string, unknown> = {}) {
  const user = {
    id: 'user-1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    role: 'owner',
    status: 'active',
    hasPassword: true,
    passwordHash: hashPassword('OldPassw0rd!'),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
  userRepository.add(user as never);
  return user;
}

/** A connected SMTP account, which is what the reset mail is sent through. */
function addAccount(status: 'connected' | 'needs_auth' = 'connected') {
  inboxAccountRepository.add({
    id: 'acct-1',
    name: 'Work',
    email: 'studio@example.com',
    provider: 'imap',
    imap: { host: 'imap.example.com', port: 993, secure: true, username: 'studio@example.com' },
    smtp: { host: 'smtp.example.com', port: 465, secure: true, username: 'studio@example.com' },
    status,
    createdAt: new Date().toISOString(),
  } as never);
}

/** The raw token from the last mail, i.e. what a human would paste into the form. */
function lastMailedToken(): string {
  const message = sent.messages.at(-1);
  const match = message?.body.match(/[0-9a-f]{64}/);
  if (!match) throw new Error('no token in the last message');
  return match[0];
}

/**
 * Password reset by mail.
 *
 * The rules under test are security rules, not formatting: an unknown address must look exactly
 * like a known one, a code works once, and spending it revokes every credential the account had.
 */
describe('password reset', () => {
  beforeEach(() => {
    userRepository.replace([]);
    inboxAccountRepository.replace([]);
    passwordResetRepository.replace([]);
    sent.messages.length = 0;
  });

  afterAll(async () => {
    await cleanupIsolatedStore(configDir);
  });
  it('mails a single-use code to a real account, and stores only its hash', async () => {
    addUser();
    addAccount();

    const outcome = await requestPasswordReset('ada@example.com');

    expect(outcome).toEqual({ requested: true, reason: 'sent' });
    expect(sent.messages).toHaveLength(1);
    expect(sent.messages[0]).toMatchObject({ to: ['ada@example.com'] });
    expect(sent.messages[0]?.subject).toMatch(/reset your lofi ai studio password/i);

    const raw = lastMailedToken();
    const stored = passwordResetRepository.list();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.tokenHash).toBe(hashToken(raw));
    expect(stored[0]?.tokenHash).not.toBe(raw);
    // 30 minutes, and no longer.
    // Two `Date.now()` calls, so the TTL can land a millisecond either side of the constant.
    const ttl = Date.parse(stored[0]!.expiresAt) - Date.parse(stored[0]!.createdAt);
    expect(ttl).toBeGreaterThanOrEqual(RESET_TTL_MS);
    expect(ttl).toBeLessThan(RESET_TTL_MS + 1_000);
  });

  it('matches the address case-insensitively, as the sign-in form does', async () => {
    addUser({ email: 'Ada@Example.com' });
    addAccount();

    expect(await requestPasswordReset('  ADA@example.COM  ')).toEqual({ requested: true, reason: 'sent' });
    expect(sent.messages).toHaveLength(1);
  });

  it('answers the same for an address that does not exist, and sends nothing', async () => {
    addUser();
    addAccount();

    const outcome = await requestPasswordReset('nobody@example.com');

    // The shape the client sees is identical to the `sent` case; only the log knows.
    expect(outcome).toEqual({ requested: true, reason: 'unknown-address' });
    expect(sent.messages).toHaveLength(0);
    expect(passwordResetRepository.list()).toHaveLength(0);
  });

  it('refuses a disabled account, an account without a password, and an install with no SMTP', async () => {
    addUser({ id: 'user-disabled', email: 'off@example.com', status: 'disabled' });
    addUser({ id: 'user-social', email: 'social@example.com', hasPassword: false });
    addUser({ id: 'user-plain', email: 'plain@example.com' });
    addAccount('needs_auth');

    expect(await requestPasswordReset('off@example.com')).toMatchObject({ reason: 'disabled' });
    expect(await requestPasswordReset('social@example.com')).toMatchObject({ reason: 'no-password' });
    expect(await requestPasswordReset('plain@example.com')).toMatchObject({ reason: 'no-smtp-account' });
    expect(sent.messages).toHaveLength(0);
  });

  it('drops the token when the mail could not be sent', async () => {
    addUser();
    addAccount();
    // The mocked service always succeeds, so this case swaps in a failing send for one call.
    const { emailSendService } = await import('../email/EmailSendService.js');
    const original = emailSendService.sendEmail;
    emailSendService.sendEmail = async () => ({ success: false, error: 'smtp down' });
    try {
      expect(await requestPasswordReset('ada@example.com')).toMatchObject({ reason: 'send-failed' });
      expect(passwordResetRepository.list()).toHaveLength(0);
    } finally {
      emailSendService.sendEmail = original;
    }
  });

  describe('confirm', () => {
    /** Start a reset and return the code that was mailed. */
    async function start(): Promise<string> {
      await requestPasswordReset('ada@example.com');
      return lastMailedToken();
    }

    it('sets the password and revokes every session and API token the account had', async () => {
      const user = addUser();
      addAccount();
      const session = createSession(user.id).token;
      const apiToken = createApiToken({ userId: user.id, name: 'CI', scopes: ['write'] }).token;
      const code = await start();

      const result = confirmPasswordReset({ token: code, newPassword: 'BrandNewPass1!' });

      expect(result).toMatchObject({ ok: true, sessionsRevoked: 1, tokensRevoked: 1 });
      // The old password is gone and the new one works.
      const updated = userRepository.list().find((candidate) => candidate.id === user.id)!;
      expect(verifyPassword('OldPassw0rd!', updated.passwordHash!)).toBe(false);
      expect(verifyPassword('BrandNewPass1!', updated.passwordHash!)).toBe(true);
      // Both credentials the account held are dead: a reset is a "someone may have my key" event.
      expect(getSessionByToken(session)).toBeUndefined();
      expect(getApiTokenByToken(apiToken)).toBeUndefined();
      expect(listSessionsForUser(user.id)).toEqual([]);
      expect(listApiTokensForUser(user.id)).toEqual([]);
    });

    it('works exactly once', async () => {
      addUser();
      addAccount();
      const code = await start();

      expect(confirmPasswordReset({ token: code, newPassword: 'BrandNewPass1!' }).ok).toBe(true);
      expect(confirmPasswordReset({ token: code, newPassword: 'AnotherPass1!' })).toEqual({
        ok: false,
        reason: 'used',
      });
    });

    it('refuses an unknown code and an expired one', async () => {
      const user = addUser();
      addAccount();
      const code = await start();

      expect(confirmPasswordReset({ token: 'nope', newPassword: 'BrandNewPass1!' })).toEqual({
        ok: false,
        reason: 'invalid-token',
      });

      // Rewind the expiry: the same code, now too old.
      const stored = passwordResetRepository.list()[0]!;
      passwordResetRepository.update(stored.id, { expiresAt: new Date(Date.now() - 1000).toISOString() });
      expect(confirmPasswordReset({ token: code, newPassword: 'BrandNewPass1!' })).toEqual({
        ok: false,
        reason: 'expired',
      });
      // And the password is untouched by either failure.
      const unchanged = userRepository.list().find((candidate) => candidate.id === user.id)!;
      expect(verifyPassword('OldPassw0rd!', unchanged.passwordHash!)).toBe(true);
    });

    it('refuses a weak password without spending the code', async () => {
      addUser();
      addAccount();
      const code = await start();

      expect(confirmPasswordReset({ token: code, newPassword: 'short' })).toEqual({
        ok: false,
        reason: 'weak-password',
      });
      // The link still works: a rejected attempt must not cost the user their reset.
      expect(confirmPasswordReset({ token: code, newPassword: 'LongEnough1!' }).ok).toBe(true);
    });

    it('refuses a code whose account was disabled in the meantime', async () => {
      const user = addUser();
      addAccount();
      const code = await start();
      userRepository.update(user.id, { status: 'disabled' });

      expect(confirmPasswordReset({ token: code, newPassword: 'BrandNewPass1!' })).toEqual({
        ok: false,
        reason: 'inactive-account',
      });
    });

    it('prunes used and expired rows', async () => {
      addUser();
      addAccount();
      const code = await start();
      confirmPasswordReset({ token: code, newPassword: 'BrandNewPass1!' });

      expect(prunePasswordResets()).toBe(1);
      expect(passwordResetRepository.list()).toEqual([]);
    });
  });
});
