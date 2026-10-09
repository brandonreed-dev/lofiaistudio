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
  createdAt: string;
  updatedAt: string;
}
