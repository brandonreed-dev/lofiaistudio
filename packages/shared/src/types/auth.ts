// ============================================
// Auth & Session Types
// ============================================

import type { User } from './users.js';

/**
 * The single role union for the whole app.
 *
 * Previously defined four times (here, `users.ts`, `organizations.ts`,
 * `projects.ts`) with identical members; those now all reference this one so a
 * new role cannot be added in one place and forgotten in another.
 */
export type Role = 'owner' | 'admin' | 'member' | 'viewer';

/**
 * A server-side session. The raw bearer token is only ever returned once, at
 * creation time; the store keeps a SHA-256 hash so a leaked JSON store cannot
 * be replayed directly.
 */
export interface UserSession {
  id: string;
  userId: string;
  /** SHA-256 of the raw bearer token. */
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  lastActiveAt: string;
  revokedAt?: string;
}

/**
 * A session as the API exchanges it.
 *
 * `tokenHash` is deliberately absent: it is a credential-derived value, and the
 * Users panel only needs to say when a session was created, when it was last
 * used and when it lapses. The type exists so a serializer cannot return the
 * whole `UserSession` by accident.
 */
export interface SessionSummary {
  id: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  lastActiveAt: string;
}

/** What `GET /api/users/:id/sessions` answers. */
export interface UserSessionsResponse {
  sessions: SessionSummary[];
  /** The session the caller is using, so the panel can mark "this device". */
  currentSessionId?: string;
}

/**
 * Describes the current auth configuration. Auth is opt-in (local-first): the
 * app runs fully open until the first account is created, then sign-in is
 * enforced across the UI and the REST/WebSocket surfaces.
 */
export interface AuthStatus {
  /** Whether sign-in is currently enforced app-wide. */
  enabled: boolean;
  /**
   * Whether a brand-new account may be registered without an existing
   * session — true on a fresh install (bootstrap owner) or when auth is off.
   * Once the first account exists and auth is on, additional registrations
   * require an owner/admin session.
   */
  registrationOpen: boolean;
  hasUsers: boolean;
  /**
   * The effective minimum password length, from the stored security policy.
   *
   * Public on purpose: a password policy is not a secret, and the sign-in and
   * change-password forms hint and validate with the same number the server
   * enforces. Without it the forms would fall back to the default and promise
   * something the server refuses.
   */
  passwordMinLength: number;
  /** Whether the stored policy requires a letter, a number and a symbol. */
  passwordRequireMix: boolean;
}

export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface AuthResponse {
  user: User;
  token: string;
}
