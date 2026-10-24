import type { ActivityEvent, Organization, Role, RoleDefinition, SecurityPolicy, User } from '@lofiaistudio/shared';

/**
 * Panel-local types for the Users console.
 *
 * `User`, `Organization`, `RoleDefinition` and `SecurityPolicy` are the stored
 * records; everything here is a derived figure or a view concern, so nothing in
 * this file leaks into `@lofiaistudio/shared` — the boundary the Agents, Skills and
 * Jobs panels draw.
 */

/** How the members table is sorted. Every axis is a real field. */
export type UserSort = 'name' | 'role' | 'last-active';

/** The status filter axis. `all`, or one of the three stored states. */
export type UserStatusFilter = 'all' | User['status'];

/** The members tab's filter axes, held by `usersStore`. */
export interface UserFilters {
  search: string;
  /** A `Role`, or `''` for all. */
  role: string;
  status: UserStatusFilter;
  /** An organization id, or `''` for all. */
  organizationId: string;
  sort: UserSort;
}

/**
 * The audit log's family filter.
 *
 * Families group the recorded event types the Users console cares about. A type no
 * family claims is visible under **All** only — it is still shown, never hidden,
 * which is the rule the Activity panel's type catalogue follows.
 */
export type AuditFamily = 'all' | 'signin' | 'failed' | 'access' | 'invite' | 'session';

export interface AuditFilters {
  family: AuditFamily;
  search: string;
}

/** One row of the audit log. */
export interface AuditRow {
  event: ActivityEvent;
  family: AuditFamily;
  /** A readable label for the event type. */
  label: string;
}

/**
 * An account with everything the panel derives about it, assembled once.
 *
 * `isSelf`, `isLastActiveAdmin` and `invitationExpired` are the three facts the
 * table and the bulk bar branch on, so the guards live in one place instead of
 * being recomputed (and disagreeing) in a row and in a toolbar.
 */
export interface UserRow {
  user: User;
  /** The organizations this account belongs to, resolved from the memberships. */
  organizations: Organization[];
  /** True when this is the signed-in account — it cannot be removed or disabled. */
  isSelf: boolean;
  /** True when removing or demoting this row would leave nobody able to administer. */
  isLastActiveAdmin: boolean;
  /** True for an invitation whose stored expiry has passed. */
  invitationExpired: boolean;
}

/** One organization with its members resolved. */
export interface OrganizationRow {
  organization: Organization;
  members: User[];
}

/** The panel's figures. Every one is counted, never estimated. */
export interface UsersKpis {
  total: number;
  active: number;
  invited: number;
  disabled: number;
  /** Live sessions across every account, or `null` when the read has not answered. */
  sessions: number | null;
  organizations: number;
}

/** What a "fix" button on an access check does. */
export type AccessCheckAction = 'assign-owner' | 'apply-recommended-roles' | 'review-invitations' | 'open-roles';

/**
 * One line of the access-health card.
 *
 * A check is only rendered when the app can actually evaluate it: 2FA coverage and
 * invitation expiry *policies* are not checks here because there is no 2FA and no
 * policy the server enforces (see `docs/context/users.md`). `action` is absent when
 * there is nothing real to do about a failing check.
 */
export interface AccessCheck {
  id: string;
  ok: boolean;
  title: string;
  detail: string;
  action?: { label: string; kind: AccessCheckAction };
}

/** The lightbox's profile draft — the fields the profile tab can write. */
export interface UserDraft {
  name: string;
  email: string;
  role: Role;
  status: User['status'];
  /** Organization ids the account should belong to. */
  organizationIds: string[];
}

/** The organization dialog's draft. */
export interface OrganizationDraft {
  name: string;
  slug: string;
  status: Organization['status'];
}

/** One role's row in the matrix. */
export interface RoleMatrixRow {
  role: RoleDefinition;
  /** How many accounts hold it. */
  users: number;
}

/** The result of parsing an invite box. */
export interface InviteParseResult {
  valid: string[];
  invalid: string[];
  /** Addresses already present in the studio, with the state they are in. */
  duplicates: { email: string; status: User['status'] }[];
}

/** What a bulk action would do, and what it must refuse. */
export interface BulkPlan {
  allowed: UserRow[];
  blocked: { row: UserRow; reason: string }[];
}

/** The security tab's draft is the policy itself, so the type is the record. */
export type SecurityDraft = SecurityPolicy;

/** Re-exported so the panel's parts do not each reach into `@lofiaistudio/shared`. */
export type { ActivityEvent, Organization, Role, RoleDefinition, SecurityPolicy, User };
