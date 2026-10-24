// ============================================
// User / Account Types
// ============================================

import type { Role } from './auth.js';

/**
 * A user as the API exchanges it — the wire contract.
 *
 * Credential material is deliberately absent: the local password hash lives in the
 * server's `StoredUser` (see `apps/server/src/services/repositories/index.ts`), so a
 * route cannot return it by accident. `hasPassword` is the only thing a client needs
 * to know about local auth.
 */
export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: 'active' | 'invited' | 'disabled';
  lastActive?: string;
  provider?: 'clerk' | 'local' | 'oauth';
  /** True once this account has a locally-set password (local auth onboarding). */
  hasPassword?: boolean;
  externalId?: string;
  emailVerified?: boolean;
  organizationId?: string;
  title?: string;
  avatarUrl?: string;
  /**
   * When an unclaimed invitation lapses, stamped from the security policy's
   * `inviteExpiryDays` at the moment the invitation is created.
   *
   * It is bookkeeping, not a delivered link: this build sends no invitation
   * email, so the value decides whether the row still counts as a pending
   * invitation (the Users panel's figures and its register-time message) rather
   * than gating a claim that does not exist.
   */
  inviteExpiresAt?: string;
  /**
   * While this is in the future the account refuses sign-in, however correct the
   * password is. Written by the login handler when the policy's
   * `lockoutAttempts` is reached; cleared on a successful sign-in.
   */
  lockedUntil?: string;
  createdAt: string;
  updatedAt: string;
}
