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
