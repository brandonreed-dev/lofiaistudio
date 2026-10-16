// ============================================
// Role Definitions (persisted permission matrix)
// ============================================

import type { Role } from './auth.js';

/**
 * A stored role and the capabilities it grants.
 *
 * The `Role` union in `types/auth.ts` is the set of roles the app understands;
 * this type is what the Users panel's **Roles** tab reads and writes. The
 * four built-ins (`owner`, `admin`, `member`, `viewer`) are seeded on a fresh
 * install from `roles.ts`, so a role always exists to edit — but the matrix is
 * real data, not UI state, which is what the previous `RolesPanel` prototype
 * lacked (it was `useState` and reset on every navigation).
 *
 * `name` holds the union member rather than a free-form label because
 * `requireRole(...)` and the sidebar's admin gate compare against `Role`
 * directly; `description` is the human-readable note.
 */
export interface RoleDefinition {
  id: string;
  /** The role union member this row describes — unique across the collection. */
  name: Role;
  /** One-line explanation shown above the matrix. */
  description: string;
  /** Capability label (from `ROLE_CAPABILITIES`) → granted. */
  permissions: Record<string, boolean>;
  /** True for the four roles seeded on a fresh install. */
  builtIn: boolean;
  createdAt: string;
  updatedAt: string;
}
