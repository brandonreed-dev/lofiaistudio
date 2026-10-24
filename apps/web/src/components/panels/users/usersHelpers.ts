import type { Organization, OrganizationMember, Role, RoleDefinition, User } from '@lofiaistudio/shared';
import { ROLE_NAMES, inviteExpired } from '@lofiaistudio/shared';
import type {
  AccessCheck,
  BulkPlan,
  InviteParseResult,
  OrganizationRow,
  RoleMatrixRow,
  UserFilters,
  UserRow,
  UserSort,
  UsersKpis,
} from './types';

/**
 * The Users console's pure derivations.
 *
 * Every figure here is counted from the rows the panel actually holds: no session
 * count is invented, an invitation's expiry is read from its stored stamp, and a
 * "last active admin" is a fact about the current list rather than a stored flag.
 * The components only wire state into these functions (see
 * `docs/panel-refactor-pattern.md`).
 */

/** The admin roles, matching the server's own guard. */
const ADMIN_ROLES: readonly Role[] = ['owner', 'admin'];

/** `AL` for "Ada Lovelace" — the avatar fallback. */
export function userInitials(name: string): string {
  const initials = name
    .split(/[\s.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0] ?? '')
    .join('');
  return initials.toUpperCase() || '?';
}

function isActiveAdmin(user: User): boolean {
  return user.status === 'active' && ADMIN_ROLES.includes(user.role);
}

/** True when no *other* active admin exists, so this row must not lose the role. */
export function isLastActiveAdmin(user: User, users: readonly User[]): boolean {
  if (!isActiveAdmin(user)) return false;
  return users.filter((other) => other.id !== user.id && isActiveAdmin(other)).length === 0;
}

/** How many accounts hold each role, for the matrix headers. */
export function roleCounts(users: readonly User[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const user of users) counts[user.role] = (counts[user.role] ?? 0) + 1;
  return counts;
}

/** The organizations an account belongs to, resolved from the membership rows. */
export function organizationsForUser(
  userId: string,
  members: readonly OrganizationMember[],
  organizations: readonly Organization[],
): Organization[] {
  const ids = new Set(members.filter((member) => member.userId === userId).map((member) => member.orgId));
  return organizations.filter((organization) => ids.has(organization.id));
}

/**
 * Assemble the rows the table renders.
 *
 * Done once, at the root, so the table, the bulk bar and the access checks read the
 * same facts rather than each recomputing them (and disagreeing at the edges).
 */
export function buildUserRows(
  users: readonly User[],
  members: readonly OrganizationMember[],
  organizations: readonly Organization[],
  signedInUserId: string | null | undefined,
): UserRow[] {
  return users.map((user) => ({
    user,
    organizations: organizationsForUser(user.id, members, organizations),
    isSelf: Boolean(signedInUserId) && user.id === signedInUserId,
    isLastActiveAdmin: isLastActiveAdmin(user, users),
    invitationExpired: user.status === 'invited' && inviteExpired(user.inviteExpiresAt),
  }));
}

/** The organizations tab's cards, with each one's members resolved. */
export function buildOrganizationRows(
  organizations: readonly Organization[],
  members: readonly OrganizationMember[],
  users: readonly User[],
): OrganizationRow[] {
  return organizations.map((organization) => ({
    organization,
    members: members
      .filter((member) => member.orgId === organization.id)
      .map((member) => users.find((user) => user.id === member.userId))
      .filter((user): user is User => Boolean(user)),
  }));
}

/** Search, role, status and organization, applied as AND. */
export function filterUsers(rows: readonly UserRow[], filters: UserFilters): UserRow[] {
  const query = filters.search.trim().toLowerCase();
  return rows.filter((row) => {
    const { user } = row;
    if (query) {
      const haystack = `${user.name} ${user.email} ${user.role}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (filters.role && user.role !== filters.role) return false;
    if (filters.status !== 'all' && user.status !== filters.status) return false;
    if (filters.organizationId && !row.organizations.some((org) => org.id === filters.organizationId)) return false;
    return true;
  });
}

/** Sort the rows. Ties fall back to the name so the order is stable. */
export function sortUsers(rows: readonly UserRow[], sort: UserSort): UserRow[] {
  const byName = (a: UserRow, b: UserRow) => a.user.name.localeCompare(b.user.name);
  const sorted = [...rows];
  if (sort === 'name') return sorted.sort(byName);
  if (sort === 'role') {
    return sorted.sort((a, b) => ROLE_NAMES.indexOf(a.user.role) - ROLE_NAMES.indexOf(b.user.role) || byName(a, b));
  }
  // "Last active": never-signed-in accounts sort last rather than first, because
  // `lastActive` is absent for an invitation and treating that as "now" would put
  // the accounts nobody has used at the top.
  return sorted.sort((a, b) => {
    const left = a.user.lastActive ? Date.parse(a.user.lastActive) : 0;
    const right = b.user.lastActive ? Date.parse(b.user.lastActive) : 0;
    return right - left || byName(a, b);
  });
}

/**
 * The five KPI figures plus the organization count.
 *
 * `sessions` is `null` — not `0` — while the read has not answered, so the card can
 * say "—" instead of claiming there are no sessions.
 */
export function usersKpis(
  users: readonly User[],
  organizations: readonly Organization[],
  sessions: number | null,
): UsersKpis {
  return {
    total: users.length,
    active: users.filter((user) => user.status === 'active').length,
    invited: users.filter((user) => user.status === 'invited').length,
    disabled: users.filter((user) => user.status === 'disabled').length,
    sessions,
    organizations: organizations.length,
  };
}

/** Capabilities an ordinary member should never hold without a decision. */
const ADMIN_ONLY_CAPABILITIES: readonly string[] = ['Manage users', 'Manage license', 'Manage settings'];

/**
 * The access-health checks.
 *
 * **Only checks the app can actually evaluate.** The design mock also asks whether
 * admins use two-factor sign-in and whether invitations expire; this build has no
 * 2FA and no invitation-expiry *policy* the server enforces, so those are reported
 * as absent in the panel rather than drawn as a permanent red line nobody can fix
 * (`docs/context/users.md`).
 *
 * A failing check offers an action only when there is something real to do.
 */
export function accessChecks(users: readonly User[], roles: readonly RoleDefinition[]): AccessCheck[] {
  const checks: AccessCheck[] = [];

  const activeOwners = users.filter((user) => user.role === 'owner' && user.status === 'active');
  checks.push({
    id: 'owner',
    ok: activeOwners.length > 0,
    title: 'An Owner is assigned',
    detail:
      activeOwners.length > 0
        ? `${activeOwners[0]!.name} holds the owner role.`
        : 'Nobody holds the owner role, so ownership cannot be transferred.',
    ...(activeOwners.length === 0 ? { action: { label: 'Assign an owner', kind: 'assign-owner' as const } } : {}),
  });

  const memberRole = roles.find((role) => role.name === 'member');
  const memberGranted = memberRole
    ? ADMIN_ONLY_CAPABILITIES.filter((capability) => memberRole.permissions[capability])
    : [];
  checks.push({
    id: 'least-privilege',
    ok: memberGranted.length === 0,
    title: 'Member role is least-privilege',
    detail: memberRole
      ? memberGranted.length === 0
        ? 'Members cannot manage users, settings or the licence.'
        : `Members can currently: ${memberGranted.join(', ').toLowerCase()}.`
      : 'No member role is stored, so this cannot be judged.',
    ...(memberGranted.length > 0
      ? { action: { label: 'Apply recommended defaults', kind: 'apply-recommended-roles' as const } }
      : {}),
  });

  const unknownRoles = users.filter((user) => !roles.some((role) => role.name === user.role));
  checks.push({
    id: 'roles',
    ok: unknownRoles.length === 0,
    title: 'Every account holds a known role',
    detail:
      unknownRoles.length === 0
        ? 'All roles are in the stored catalogue.'
        : `${unknownRoles.length} account${unknownRoles.length === 1 ? '' : 's'} hold a role the matrix does not describe.`,
    ...(unknownRoles.length > 0 ? { action: { label: 'Open the matrix', kind: 'open-roles' as const } } : {}),
  });

  const expired = users.filter((user) => user.status === 'invited' && inviteExpired(user.inviteExpiresAt));
  checks.push({
    id: 'invitations',
    ok: expired.length === 0,
    title: 'No expired invitations',
    detail:
      expired.length === 0
        ? 'Every pending invitation is still valid.'
        : `${expired.length} invitation${expired.length === 1 ? '' : 's'} passed their expiry — remove them or invite again.`,
    ...(expired.length > 0 ? { action: { label: 'Review invitations', kind: 'review-invitations' as const } } : {}),
  });

  return checks;
}

/** The matrix's columns, with each role's account count. */
export function roleMatrixRows(roles: readonly RoleDefinition[], users: readonly User[]): RoleMatrixRow[] {
  const counts = roleCounts(users);
  return roles.map((role) => ({ role, users: counts[role.name] ?? 0 }));
}

/** "expires in 6 days" / "expired 2 days ago" for an invitation. */
export function describeInvitation(user: User, now: Date = new Date()): string {
  if (user.status !== 'invited') return '';
  if (!user.inviteExpiresAt) return 'No expiry set';
  const delta = Date.parse(user.inviteExpiresAt) - now.getTime();
  const days = Math.round(Math.abs(delta) / 86_400_000);
  const unit = days === 1 ? 'day' : 'days';
  if (delta < 0) return `Expired ${days} ${unit} ago`;
  if (days === 0) return 'Expires today';
  return `Expires in ${days} ${unit}`;
}

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Parse the invite box.
 *
 * Addresses are split on commas, semicolons and whitespace (so a pasted column
 * works), and each is classified rather than silently dropped: an invalid entry is
 * reported, and an address that already has an account is reported with the state
 * it is in, because "already in this studio" and "already invited" need different
 * actions from the person looking at the screen.
 */
export function parseInviteEmails(text: string, users: readonly User[]): InviteParseResult {
  const entries = text
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);

  const valid: string[] = [];
  const invalid: string[] = [];
  const duplicates: InviteParseResult['duplicates'] = [];

  for (const entry of entries) {
    if (!EMAIL_PATTERN.test(entry)) {
      invalid.push(entry);
      continue;
    }
    const existing = users.find((user) => user.email.toLowerCase() === entry.toLowerCase());
    if (existing) {
      duplicates.push({ email: existing.email, status: existing.status });
      continue;
    }
    if (!valid.some((address) => address.toLowerCase() === entry.toLowerCase())) valid.push(entry);
  }

  return { valid, invalid, duplicates };
}

/**
 * What a bulk action may do, and what it must refuse.
 *
 * The two rules mirror the server's guard (`userWriteGuards.ts`), which is the
 * boundary; this is the courtesy that lets the toolbar disable a control with the
 * reason instead of failing the whole batch with a 400.
 */
export function planBulk(rows: readonly UserRow[]): BulkPlan {
  const allowed: UserRow[] = [];
  const blocked: BulkPlan['blocked'] = [];
  for (const row of rows) {
    if (row.isSelf) {
      blocked.push({ row, reason: 'You cannot change your own access.' });
      continue;
    }
    if (row.isLastActiveAdmin) {
      blocked.push({ row, reason: 'That is the last active owner or admin.' });
      continue;
    }
    allowed.push(row);
  }
  return { allowed, blocked };
}
