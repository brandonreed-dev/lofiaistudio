// ============================================
// User / Account Types
// ============================================

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'admin' | 'member' | 'viewer';
  status: 'active' | 'invited' | 'disabled';
  lastActive?: string;
  provider?: 'clerk' | 'local' | 'oauth';
  /** True once this account has a locally-set password (local auth onboarding). */
  hasPassword?: boolean;
  /** scrypt hash of the local password — internal only, never serialized by the API. */
  passwordHash?: string;
  externalId?: string;
  emailVerified?: boolean;
  organizationId?: string;
  title?: string;
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}
