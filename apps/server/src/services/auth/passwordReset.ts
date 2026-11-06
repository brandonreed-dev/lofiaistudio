import { newId } from '@lofiaistudio/shared';
import { randomBytes } from 'crypto';
import type { ComposeEmailRequest, PasswordResetToken } from '@lofiaistudio/shared';
import { inboxAccountRepository, passwordResetRepository, userRepository } from '../repositories/index.js';
import { emailSendService } from '../email/EmailSendService.js';
import { hashPassword } from './password.js';
import { revokeAllSessions } from './sessions.js';
import { hashToken } from './tokenHash.js';
import { revokeAllApiTokens } from './apiTokens.js';

/**
 * Password reset by mail, using the SMTP account the Inbox already has.
 *
 * Three rules shape this file:
 *
 * 1. **No account enumeration.** `requestPasswordReset` answers the same thing whether the address
 *    exists, is disabled, has no password, or the mail failed — the caller never learns which. The
 *    real outcome goes to the server log, where the operator can see it.
 * 2. **Single use, short life.** The token is hashed at rest, expires in 30 minutes, and is marked
 *    used in the same call that changes the password.
 * 3. **A reset revokes everything.** Sessions *and* API tokens, because the reason to reset is
 *    usually that someone else may hold a credential.
 */

/** How long a mailed link stays valid. */
export const RESET_TTL_MS = 30 * 60 * 1000;

/** The floor this service enforces; the route applies the stored policy on top. */
export const MIN_RESET_PASSWORD_LENGTH = 8;

export interface ResetRequestOutcome {
  /** Always `true` to the client. The server log records what actually happened. */
  requested: true;
  /** What happened, for the log — never sent to the caller. */
  reason: 'sent' | 'unknown-address' | 'disabled' | 'no-password' | 'no-smtp-account' | 'send-failed';
}

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Start a reset. Creates a token and mails it when the address is a real, active account with a
 * password and there is a connected SMTP account to send from.
 */
export async function requestPasswordReset(email: string): Promise<ResetRequestOutcome> {
  const address = email.trim().toLowerCase();
  const user = userRepository.list().find((candidate) => candidate.email.toLowerCase() === address);

  if (!user) return { requested: true, reason: 'unknown-address' };
  if (user.status !== 'active') return { requested: true, reason: 'disabled' };
  if (!user.hasPassword) return { requested: true, reason: 'no-password' };

  const account = inboxAccountRepository.list().find((candidate) => candidate.status === 'connected');
  if (!account) return { requested: true, reason: 'no-smtp-account' };

  const raw = randomBytes(32).toString('hex');
  const record: PasswordResetToken = {
    id: newId(),
    userId: user.id,
    tokenHash: hashToken(raw),
    createdAt: nowIso(),
    expiresAt: new Date(Date.now() + RESET_TTL_MS).toISOString(),
  };
  passwordResetRepository.add(record);

  const request: ComposeEmailRequest = {
    accountId: account.id,
    to: [user.email],
    subject: 'Reset your LoFi AI Studio password',
    body: [
      `Hello ${user.name},`,
      '',
      'Someone asked to reset the password for your LoFi AI Studio account.',
      'If that was you, paste this code into the reset form:',
      '',
      raw,
      '',
      `It expires in ${Math.round(RESET_TTL_MS / 60_000)} minutes and works once.`,
      'If it was not you, ignore this message — your password has not changed.',
    ].join('\n'),
  };

  const result = await emailSendService.sendEmail(account, request);
  if (!result.success) {
    // The token is useless without the mail, so drop it rather than leave a live credential whose
    // delivery failed for a transient reason.
    passwordResetRepository.remove(record.id);
    return { requested: true, reason: 'send-failed' };
  }
  return { requested: true, reason: 'sent' };
}

export type ResetFailure = 'invalid-token' | 'expired' | 'used' | 'weak-password' | 'inactive-account';

export type ConfirmResetResult =
  { ok: true; userId: string; sessionsRevoked: number; tokensRevoked: number } | { ok: false; reason: ResetFailure };

/**
 * Finish a reset: verify the token, set the password, revoke every credential the account had.
 *
 * A weak password is refused *before* the token is spent, so a rejected attempt does not cost the
 * user their link. Everything else (unknown, expired, used) answers with one message so a caller
 * cannot probe which of the three it hit.
 */
export function confirmPasswordReset(params: { token: string; newPassword: string }): ConfirmResetResult {
  const hash = hashToken(params.token.trim());
  const record = passwordResetRepository.list().find((candidate) => candidate.tokenHash === hash);

  if (!record) return { ok: false, reason: 'invalid-token' };
  if (record.usedAt) return { ok: false, reason: 'used' };
  if (Date.parse(record.expiresAt) <= Date.now()) return { ok: false, reason: 'expired' };

  const user = userRepository.list().find((candidate) => candidate.id === record.userId);
  if (!user || user.status !== 'active') return { ok: false, reason: 'inactive-account' };

  // Deliberately the floor rather than the policy's mix rule: the route applies `passwordProblem`
  // with the stored policy before calling in, and a service enforcing its own snapshot could
  // refuse a password the route just accepted.
  if (params.newPassword.length < MIN_RESET_PASSWORD_LENGTH) return { ok: false, reason: 'weak-password' };

  userRepository.update(user.id, {
    passwordHash: hashPassword(params.newPassword),
    hasPassword: true,
    failedLoginAttempts: 0,
    updatedAt: nowIso(),
  });
  passwordResetRepository.update(record.id, { usedAt: nowIso() });

  const sessionsRevoked = revokeAllSessions(user.id);
  const tokensRevoked = revokeAllApiTokens(user.id);
  return { ok: true, userId: user.id, sessionsRevoked, tokensRevoked };
}

/** Housekeeping: drop reset rows that can no longer be used. Returns how many went. */
export function prunePasswordResets(): number {
  const now = Date.now();
  let removed = 0;
  for (const record of passwordResetRepository.list()) {
    if (record.usedAt || Date.parse(record.expiresAt) <= now) {
      if (passwordResetRepository.remove(record.id)) removed += 1;
    }
  }
  return removed;
}
