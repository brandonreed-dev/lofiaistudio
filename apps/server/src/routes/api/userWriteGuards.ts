import type { Role, User } from '@lofiaistudio/shared';
import { inviteExpiryFrom, type SecurityPolicy } from '@lofiaistudio/shared';

/**
 * The rules that decide whether a user write may happen.
 *
 * Pure, and separate from the route, because these are the app's two safety rules
 * rather than HTTP plumbing — and because "would this leave the studio with no
 * active owner" is not answerable from a request body. The route supplies the
 * actor and the current user list; everything else is decided here.
 *
 * They are enforced **server-side** on purpose. The panel mirrors both so a
 * control can be disabled with the reason, but a UI guard is a courtesy, not a
 * boundary: the users route is reachable by anything holding an admin session.
 */

/** Roles that hold administrative power. */
const ADMIN_ROLES: readonly Role[] = ['owner', 'admin'];

/** The three stored account states. */
export const USER_STATUSES = ['active', 'invited', 'disabled'] as const;

export type UserStatus = (typeof USER_STATUSES)[number];

function isActiveAdmin(user: Pick<User, 'role' | 'status'>): boolean {
  return user.status === 'active' && ADMIN_ROLES.includes(user.role);
}

/** How many active admins would remain once `target` stops being one. */
export function remainingActiveAdmins(users: readonly User[], target: Pick<User, 'id'>): number {
  return users.filter((user) => user.id !== target.id && isActiveAdmin(user)).length;
}

/**
 * Refuse the write that would leave nobody able to administer the studio.
 *
 * It fires on a delete, a role change away from an admin role, and disabling the
 * account — the three ways an active admin stops being one. `previous` is the row
 * as it was; on a delete there is no patch, so the row being removed is both.
 */
export function lastAdminProblem(
  action: 'created' | 'updated' | 'deleted',
  next: User,
  previous: User | undefined,
  users: readonly User[],
): string | undefined {
  const wasAdmin = isActiveAdmin(previous ?? next);
  if (!wasAdmin) return undefined;

  const stillAdmin = action !== 'deleted' && isActiveAdmin(next);
  if (stillAdmin) return undefined;

  if (remainingActiveAdmins(users, previous ?? next) > 0) return undefined;
  return 'That is the last active owner or admin. Give somebody else the role first.';
}

/**
 * Refuse a write that would lock the caller out of their own studio.
 *
 * Demoting yourself is allowed — the last-admin rule is what makes it safe — but
 * removing or disabling your own account is not, because it cannot be undone from
 * inside the app.
 */
export function selfWriteProblem(
  actorId: string | undefined,
  action: 'created' | 'updated' | 'deleted',
  next: User,
): string | undefined {
  if (!actorId || actorId !== next.id) return undefined;
  if (action === 'deleted') return 'You cannot remove your own account.';
  if (next.status === 'disabled') return 'You cannot disable your own account.';
  return undefined;
}

/**
 * Stamp a create body's server-owned fields.
 *
 * An invited row gets `inviteExpiresAt` from the security policy — **not** from the
 * caller, who is not asked for it and cannot set it. A row that is not an
 * invitation has any expiry stripped, so a client cannot store one by accident.
 */
export function prepareUserCreate(
  record: Record<string, unknown>,
  policy: SecurityPolicy,
  now: Date = new Date(),
): Record<string, unknown> {
  if (record.status !== 'invited') {
    const { inviteExpiresAt: _ignored, ...rest } = record;
    return rest;
  }
  return { ...record, inviteExpiresAt: inviteExpiryFrom(now, policy) };
}

/**
 * Refuse a body the panel could not render.
 *
 * `role` must be one of the four roles the app compares against (`requireRole`,
 * the sidebar's admin gate), and `status` one of the three states — a row outside
 * either union would render as an unlabelled chip and never match a filter.
 */
export function userWriteProblem(record: Record<string, unknown>, existing?: User): string | undefined {
  const next = { ...existing, ...record } as Partial<User>;
  if (next.role !== undefined && !ADMIN_ROLES.concat(['member', 'viewer']).includes(next.role)) {
    return 'role must be one of: owner, admin, member, viewer';
  }
  if (next.status !== undefined && !(USER_STATUSES as readonly string[]).includes(next.status)) {
    return `status must be one of: ${USER_STATUSES.join(', ')}`;
  }
  return undefined;
}
