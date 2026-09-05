import { createHash, randomBytes } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import type { UserSession } from '@lofiaistudio/shared';
import { dbOperations } from '../../db/index.js';

/**
 * Session management backed by the local JSON store. Only a SHA-256 hash of
 * the bearer token is persisted; the raw token is returned to the client once
 * at creation time.
 */

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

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
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS).toISOString(),
    lastActiveAt: now.toISOString(),
  };
  dbOperations.addToCollection<UserSession>('sessions', session);
  return { token, session };
}

/** Look up a live session by raw bearer token; lazily revokes expired ones. */
export function getSessionByToken(token: string | undefined): UserSession | undefined {
  if (!token) return undefined;
  const hash = hashToken(token);
  const sessions = dbOperations.getCollection<UserSession>('sessions');
  const session = sessions.find((s) => s.tokenHash === hash && !s.revokedAt);
  if (!session) return undefined;
  if (new Date(session.expiresAt).getTime() < Date.now()) {
    revokeSession(session.id);
    return undefined;
  }
  return session;
}

export function revokeSession(sessionId: string): boolean {
  return dbOperations.updateInCollection<UserSession>('sessions', sessionId, {
    revokedAt: new Date().toISOString(),
  }) !== undefined;
}

/** Revoke every live session for a user (e.g. password change or disable). */
export function revokeAllSessions(userId: string): number {
  const revokedAt = new Date().toISOString();
  let count = 0;
  for (const session of dbOperations.getCollection<UserSession>('sessions')) {
    if (session.userId === userId && !session.revokedAt) {
      dbOperations.updateInCollection<UserSession>('sessions', session.id, { revokedAt });
      count += 1;
    }
  }
  return count;
}

/** Sliding-expiry touch so active sessions never go stale mid-use. */
export function touchSession(sessionId: string): void {
  dbOperations.updateInCollection<UserSession>('sessions', sessionId, {
    lastActiveAt: new Date().toISOString(),
  });
}

export function pruneExpiredSessions(): number {
  const cutoff = Date.now();
  const sessions = dbOperations.getCollection<UserSession>('sessions');
  let pruned = 0;
  for (const session of sessions) {
    if (!session.revokedAt && new Date(session.expiresAt).getTime() < cutoff) {
      if (revokeSession(session.id)) pruned += 1;
    }
  }
  return pruned;
}