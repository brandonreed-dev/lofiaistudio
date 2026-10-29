import { randomBytes } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import type { SessionSummary, UserSession } from '@lofiaistudio/shared';
import { sessionTtlMs } from '@lofiaistudio/shared';
import { sessionRepository } from '../repositories/index.js';
import { getSecurityPolicy } from './securityPolicy.js';
import { hashToken } from './tokenHash.js';

/**
 * Session management backed by the local store. Only a SHA-256 hash of the
 * bearer token is persisted; the raw token is returned to the client once at
 * creation time.
 *
 * The lifetime comes from the **stored security policy** (`sessionTtlDays`,
 * default 30). It applies to newly created sessions only: an existing row keeps
 * the `expiresAt` it was given, so shortening the policy cannot sign anybody out
 * mid-use. Note that `touchSession` slides `lastActiveAt`, not `expiresAt` — the
 * lifetime is absolute, which is what makes a session list meaningful.
 */

/** Re-exported so existing imports keep working; the function now lives in `tokenHash.ts`. */
export { hashToken };

export interface CreatedSession {
  token: string;
  session: UserSession;
}

export function createSession(userId: string): CreatedSession {
  const token = randomBytes(32).toString('hex');
  const now = new Date();
  const session: UserSession = {
    id: uuidv4(),
    userId,
    tokenHash: hashToken(token),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + sessionTtlMs(getSecurityPolicy())).toISOString(),
    lastActiveAt: now.toISOString(),
  };
  sessionRepository.add(session);
  return { token, session };
}

/** Look up a live session by raw bearer token; lazily revokes expired ones. */
export function getSessionByToken(token: string | undefined): UserSession | undefined {
  if (!token) return undefined;
  const hash = hashToken(token);
  const sessions = sessionRepository.list();
  const session = sessions.find((s) => s.tokenHash === hash && !s.revokedAt);
  if (!session) return undefined;
  if (new Date(session.expiresAt).getTime() < Date.now()) {
    revokeSession(session.id);
    return undefined;
  }
  return session;
}

export function revokeSession(sessionId: string): boolean {
  return (
    sessionRepository.update(sessionId, {
      revokedAt: new Date().toISOString(),
    }) !== undefined
  );
}

/** Revoke every live session for a user (e.g. password change or disable). */
export function revokeAllSessions(userId: string): number {
  const revokedAt = new Date().toISOString();
  let count = 0;
  for (const session of sessionRepository.list()) {
    if (session.userId === userId && !session.revokedAt) {
      sessionRepository.update(session.id, { revokedAt });
      count += 1;
    }
  }
  return count;
}

/** Sliding-expiry touch so active sessions never go stale mid-use. */
export function touchSession(sessionId: string): void {
  sessionRepository.update(sessionId, {
    lastActiveAt: new Date().toISOString(),
  });
}

/**
 * A session's public shape — everything but the token hash.
 *
 * An explicit pick rather than a destructure, so adding a credential-derived
 * field to `UserSession` cannot silently start being serialized (the
 * `toPublicUser` rule in `routes/api/auth.ts`).
 */
export function toSessionSummary(session: UserSession): SessionSummary {
  return {
    id: session.id,
    userId: session.userId,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
    lastActiveAt: session.lastActiveAt,
  };
}

/**
 * A user's **live** sessions, most recently active first.
 *
 * Expired rows are excluded rather than shown as expired: an expired session is
 * not something the user can revoke, and listing it would inflate the "active
 * sessions" figure the Users panel reports.
 */
export function listSessionsForUser(userId: string): UserSession[] {
  const cutoff = Date.now();
  return sessionRepository
    .list()
    .filter(
      (session) => session.userId === userId && !session.revokedAt && new Date(session.expiresAt).getTime() >= cutoff,
    )
    .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
}

export function pruneExpiredSessions(): number {
  const cutoff = Date.now();
  const sessions = sessionRepository.list();
  let pruned = 0;
  for (const session of sessions) {
    if (!session.revokedAt && new Date(session.expiresAt).getTime() < cutoff) {
      if (revokeSession(session.id)) pruned += 1;
    }
  }
  return pruned;
}
