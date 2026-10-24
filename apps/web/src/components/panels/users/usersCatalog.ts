import type { Role, User } from '@lofiaistudio/shared';
import { ROLE_NOTES, SECURITY_POLICY_LIMITS } from '@lofiaistudio/shared';
import type { AuditFamily, UserSort } from './types';

/**
 * The Users console's claim tables.
 *
 * Everything here is either a fact about the app (a role's note comes from the
 * shared catalogue, the risky capabilities are real capability names) or a display
 * decision. Nothing is a figure — figures are derived in `usersHelpers`.
 */

/** A chip's tone, matching the panel's colour tokens. */
export type Tone = 'accent' | 'green' | 'amber' | 'red' | 'blue' | 'purple' | 'muted';

export const USER_STATUS_META: Record<User['status'], { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'green' },
  invited: { label: 'Invited', tone: 'purple' },
  disabled: { label: 'Disabled', tone: 'red' },
};

/**
 * Role metadata.
 *
 * The note is the shared `ROLE_NOTES` text — the same sentence the Roles tab shows
 * above the matrix — so the two cannot describe a role differently.
 */
export const ROLE_META: Record<Role, { label: string; tone: Tone; note: string }> = {
  owner: { label: 'Owner', tone: 'amber', note: ROLE_NOTES.owner },
  admin: { label: 'Admin', tone: 'blue', note: ROLE_NOTES.admin },
  member: { label: 'Member', tone: 'accent', note: ROLE_NOTES.member },
  viewer: { label: 'Viewer', tone: 'muted', note: ROLE_NOTES.viewer },
};

/** The provider an account signs in with, as a label. */
export const PROVIDER_META: Record<NonNullable<User['provider']>, string> = {
  local: 'Local account',
  clerk: 'Clerk',
  oauth: 'OAuth',
};

export const USER_SORTS: ReadonlyArray<{ value: UserSort; label: string }> = [
  { value: 'name', label: 'Sort: Name' },
  { value: 'role', label: 'Sort: Role' },
  { value: 'last-active', label: 'Sort: Last active' },
];

/**
 * Capabilities that grant access to something sensitive, and why.
 *
 * Every key is a real member of `ROLE_CAPABILITIES` (pinned by a test): a table
 * naming a capability the catalogue does not have would highlight nothing and read
 * as though the matrix were incomplete.
 */
export const RISKY_CAPABILITIES: Record<string, string> = {
  'Cloud inference': 'Sends prompts off this machine',
  'Model management': 'Can delete and replace models',
  'Manage integrations': 'Can connect external accounts',
  'Manage settings': 'Changes studio-wide settings',
  'Manage users': 'Can change anyone’s access',
  'Manage license': 'Can change or remove the licence',
};

/** Roles a risky capability should not be granted to without a reason. */
export const NON_ADMIN_ROLES: readonly Role[] = ['member', 'viewer'];

/**
 * The audit log's families, and the event types each claims.
 *
 * The types are the ones the server actually writes — `auth.*` from the auth route,
 * `users.*`/`roles.*`/`organizations.*` from the generic CRUD and the users route,
 * and `security.updated` from the policy route. A test pins that every type here is
 * one the server emits, so a family cannot silently become a filter that matches
 * nothing.
 */
export const AUDIT_FAMILIES: ReadonlyArray<{ value: AuditFamily; label: string; types: readonly string[] }> = [
  { value: 'all', label: 'All', types: [] },
  { value: 'signin', label: 'Sign-ins', types: ['auth.login.succeeded', 'auth.logout'] },
  { value: 'failed', label: 'Failed', types: ['auth.login.failed', 'auth.login.blocked'] },
  {
    value: 'access',
    label: 'Roles & settings',
    types: [
      'roles.created',
      'roles.updated',
      'roles.deleted',
      'security.updated',
      'users.updated',
      'organizations.created',
      'organizations.updated',
      'organizations.deleted',
    ],
  },
  { value: 'invite', label: 'Invites', types: ['users.created'] },
  { value: 'session', label: 'Sessions & tokens', types: ['users.sessions.revoked', 'auth.password.changed'] },
];

/**
 * A readable label for an event type.
 *
 * Derived from the type string rather than looked up, so a type this table has not
 * been taught still renders with a sensible name instead of disappearing — the rule
 * the Activity panel's `typeMeta` follows.
 */
export function auditLabel(type: string): string {
  const known: Record<string, string> = {
    'auth.login.succeeded': 'Signed in',
    'auth.login.failed': 'Failed sign-in',
    'auth.login.blocked': 'Sign-in blocked',
    'auth.logout': 'Signed out',
    'auth.register': 'Account created',
    'auth.password.changed': 'Password changed',
    'security.updated': 'Security policy',
    'users.created': 'User created',
    'users.updated': 'User updated',
    'users.deleted': 'User removed',
    'users.sessions.revoked': 'Sessions revoked',
    'roles.created': 'Role created',
    'roles.updated': 'Role updated',
    'roles.deleted': 'Role deleted',
    'organizations.created': 'Organization created',
    'organizations.updated': 'Organization updated',
    'organizations.deleted': 'Organization deleted',
  };
  if (known[type]) return known[type];
  const tail = type.split('.').pop() ?? type;
  return tail.replace(/[._-]+/g, ' ').replace(/^\w/, (character) => character.toUpperCase());
}

/** The values the security tab's selects offer, from the shared limits. */
export const SECURITY_OPTIONS = {
  sessionTtlDays: SECURITY_POLICY_LIMITS.sessionTtlDays,
  inviteExpiryDays: SECURITY_POLICY_LIMITS.inviteExpiryDays,
  passwordMinLength: {
    min: SECURITY_POLICY_LIMITS.minPasswordLength,
    max: SECURITY_POLICY_LIMITS.maxPasswordLength,
  },
  maxLockoutAttempts: SECURITY_POLICY_LIMITS.maxLockoutAttempts,
} as const;
