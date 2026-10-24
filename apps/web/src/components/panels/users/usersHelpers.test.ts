import { describe, expect, it } from 'vitest';
import type { Organization, OrganizationMember, RoleDefinition, User } from '@lofiaistudio/shared';
import { defaultRolePermissions } from '@lofiaistudio/shared';
import {
  accessChecks,
  buildOrganizationRows,
  buildUserRows,
  describeInvitation,
  filterUsers,
  isLastActiveAdmin,
  organizationsForUser,
  parseInviteEmails,
  planBulk,
  roleCounts,
  roleMatrixRows,
  sortUsers,
  userInitials,
  usersKpis,
} from './usersHelpers';
import type { UserFilters } from './types';

const NOW = new Date('2026-06-01T00:00:00.000Z');

/** An ISO stamp `days` from the real clock — invitations are judged against it. */
function daysFromNow(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

function user(overrides: Partial<User> & Pick<User, 'id'>): User {
  return {
    email: `${overrides.id}@example.com`,
    name: overrides.id,
    role: 'member',
    status: 'active',
    provider: 'local',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const OWNER = user({ id: 'owner', name: 'Ada Owner', role: 'owner', lastActive: '2026-05-30T00:00:00.000Z' });
const ADMIN = user({ id: 'admin', name: 'Bea Admin', role: 'admin', lastActive: '2026-05-31T00:00:00.000Z' });
const MEMBER = user({ id: 'member', name: 'Cara Member', role: 'member' });
// Relative to the real clock: `inviteExpired` compares against `Date.now()`, so a
// fixed date would drift in and out of "expired" as the calendar moves.
const INVITED = user({ id: 'invited', name: 'Dan Invited', status: 'invited', inviteExpiresAt: daysFromNow(7) });
const DISABLED = user({ id: 'disabled', name: 'Eve Disabled', status: 'disabled' });

const ORGANIZATIONS: Organization[] = [
  {
    id: 'o1',
    name: 'Internal',
    slug: 'internal',
    createdBy: 'owner',
    memberCount: 2,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'o2',
    name: 'Clients',
    slug: 'clients',
    createdBy: 'owner',
    memberCount: 1,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const MEMBERS: OrganizationMember[] = [
  { id: 'm1', orgId: 'o1', userId: 'owner', role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' },
  { id: 'm2', orgId: 'o1', userId: 'member', role: 'member', joinedAt: '2026-01-01T00:00:00.000Z' },
  { id: 'm3', orgId: 'o2', userId: 'owner', role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' },
];

function role(name: RoleDefinition['name'], permissions = defaultRolePermissions(name)): RoleDefinition {
  return {
    id: `role-${name}`,
    name,
    description: `${name} role`,
    permissions,
    builtIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

const ALL_ROLES = [role('owner'), role('admin'), role('member'), role('viewer')];

const FILTERS: UserFilters = { search: '', role: '', status: 'all', organizationId: '', sort: 'name' };

describe('userInitials', () => {
  it('takes up to two initials', () => {
    expect(userInitials('Ada Lovelace')).toBe('AL');
    expect(userInitials('brandonreed.dev')).toBe('BD');
    expect(userInitials('Prince')).toBe('P');
  });

  it('never renders nothing', () => {
    expect(userInitials('   ')).toBe('?');
  });
});

describe('isLastActiveAdmin', () => {
  it('is true only for the only active admin', () => {
    expect(isLastActiveAdmin(OWNER, [OWNER, MEMBER])).toBe(true);
    expect(isLastActiveAdmin(OWNER, [OWNER, ADMIN, MEMBER])).toBe(false);
  });

  it('is false for a non-admin, and for a disabled admin', () => {
    expect(isLastActiveAdmin(MEMBER, [MEMBER])).toBe(false);
    expect(isLastActiveAdmin(user({ id: 'off', role: 'admin', status: 'disabled' }), [MEMBER])).toBe(false);
  });

  it('counts an invited admin as not yet able to administer', () => {
    const invitedAdmin = user({ id: 'inv-admin', role: 'admin', status: 'invited' });
    expect(isLastActiveAdmin(OWNER, [OWNER, invitedAdmin])).toBe(true);
  });
});

describe('roleCounts / roleMatrixRows', () => {
  const users = [OWNER, ADMIN, MEMBER, MEMBER];

  it('counts accounts per role', () => {
    expect(roleCounts(users)).toEqual({ owner: 1, admin: 1, member: 2 });
  });

  it('gives every stored role a column, with a real zero', () => {
    const rows = roleMatrixRows(ALL_ROLES, users);
    expect(rows.map((row) => row.role.name)).toEqual(['owner', 'admin', 'member', 'viewer']);
    expect(rows.find((row) => row.role.name === 'viewer')!.users).toBe(0);
  });
});

describe('organizationsForUser / buildOrganizationRows', () => {
  it('resolves an account’s organizations from the memberships', () => {
    expect(organizationsForUser('owner', MEMBERS, ORGANIZATIONS).map((org) => org.name)).toEqual([
      'Internal',
      'Clients',
    ]);
    expect(organizationsForUser('admin', MEMBERS, ORGANIZATIONS)).toEqual([]);
  });

  it('resolves each organization’s members', () => {
    const rows = buildOrganizationRows(ORGANIZATIONS, MEMBERS, [OWNER, MEMBER]);
    expect(rows[0]!.members.map((member) => member.name)).toEqual(['Ada Owner', 'Cara Member']);
    expect(rows[1]!.members.map((member) => member.name)).toEqual(['Ada Owner']);
  });

  it('ignores a membership whose account no longer exists', () => {
    const orphaned: OrganizationMember[] = [
      ...MEMBERS,
      { id: 'm9', orgId: 'o1', userId: 'deleted-user', role: 'member', joinedAt: '2026-01-01T00:00:00.000Z' },
    ];
    const rows = buildOrganizationRows(ORGANIZATIONS, orphaned, [OWNER]);
    expect(rows[0]!.members).toHaveLength(1);
  });
});

describe('buildUserRows', () => {
  const rows = buildUserRows([OWNER, ADMIN, MEMBER], MEMBERS, ORGANIZATIONS, 'admin');

  it('marks the signed-in account', () => {
    expect(rows.find((row) => row.user.id === 'admin')!.isSelf).toBe(true);
    expect(rows.find((row) => row.user.id === 'owner')!.isSelf).toBe(false);
  });

  it('marks the last active admin', () => {
    const single = buildUserRows([OWNER, MEMBER], MEMBERS, ORGANIZATIONS, null);
    expect(single.find((row) => row.user.id === 'owner')!.isLastActiveAdmin).toBe(true);
    expect(rows.find((row) => row.user.id === 'owner')!.isLastActiveAdmin).toBe(false);
  });

  it('marks an expired invitation from its stored stamp', () => {
    const lapsed = user({ id: 'lapsed', status: 'invited', inviteExpiresAt: daysFromNow(-1) });
    const built = buildUserRows([INVITED, lapsed], [], [], null);
    expect(built.find((row) => row.user.id === 'invited')!.invitationExpired).toBe(false);
    expect(built.find((row) => row.user.id === 'lapsed')!.invitationExpired).toBe(true);
  });

  it('treats an invitation with no expiry as not expired', () => {
    const built = buildUserRows([user({ id: 'no-expiry', status: 'invited' })], [], [], null);
    expect(built[0]!.invitationExpired).toBe(false);
  });
});

describe('filterUsers', () => {
  const rows = buildUserRows([OWNER, ADMIN, MEMBER, INVITED, DISABLED], MEMBERS, ORGANIZATIONS, null);

  it('searches the name and the address', () => {
    expect(filterUsers(rows, { ...FILTERS, search: 'cara' })).toHaveLength(1);
    expect(filterUsers(rows, { ...FILTERS, search: 'MEMBER@' })).toHaveLength(1);
    expect(filterUsers(rows, { ...FILTERS, search: 'nobody' })).toHaveLength(0);
  });

  it('filters by role, status and organization as AND', () => {
    expect(filterUsers(rows, { ...FILTERS, role: 'owner' }).map((row) => row.user.id)).toEqual(['owner']);
    expect(filterUsers(rows, { ...FILTERS, status: 'invited' }).map((row) => row.user.id)).toEqual(['invited']);
    expect(filterUsers(rows, { ...FILTERS, organizationId: 'o2' }).map((row) => row.user.id)).toEqual(['owner']);
    // Combined: an owner in the Clients organization, but only while active.
    expect(filterUsers(rows, { ...FILTERS, role: 'owner', organizationId: 'o2', status: 'disabled' })).toHaveLength(0);
  });

  it('treats a blank search as no filter rather than matching nothing', () => {
    expect(filterUsers(rows, { ...FILTERS, search: '   ' })).toHaveLength(rows.length);
  });
});

describe('sortUsers', () => {
  const rows = buildUserRows([OWNER, ADMIN, MEMBER, INVITED], MEMBERS, ORGANIZATIONS, null);

  it('sorts by name', () => {
    expect(sortUsers(rows, 'name').map((row) => row.user.id)).toEqual(['owner', 'admin', 'member', 'invited']);
  });

  it('sorts by role in the app’s own order', () => {
    expect(sortUsers(rows, 'role').map((row) => row.user.role)).toEqual(['owner', 'admin', 'member', 'member']);
  });

  it('sorts by last active, with never-signed-in accounts last', () => {
    // `lastActive` is absent for an invitation; treating that as "now" would put
    // the account nobody has used at the top.
    expect(sortUsers(rows, 'last-active').map((row) => row.user.id)).toEqual(['admin', 'owner', 'member', 'invited']);
  });

  it('does not mutate the input', () => {
    const before = rows.map((row) => row.user.id);
    sortUsers(rows, 'role');
    expect(rows.map((row) => row.user.id)).toEqual(before);
  });
});

describe('usersKpis', () => {
  it('counts each state, and reports sessions as null when unread', () => {
    expect(usersKpis([OWNER, ADMIN, MEMBER, INVITED, DISABLED], ORGANIZATIONS, null)).toEqual({
      total: 5,
      active: 3,
      invited: 1,
      disabled: 1,
      sessions: null,
      organizations: 2,
    });
  });

  it('reports a real zero for sessions once the read has answered', () => {
    expect(usersKpis([OWNER], ORGANIZATIONS, 0).sessions).toBe(0);
  });
});

describe('describeInvitation', () => {
  it('counts down to the stored expiry', () => {
    expect(
      describeInvitation(user({ id: 'i', status: 'invited', inviteExpiresAt: '2026-06-08T00:00:00.000Z' }), NOW),
    ).toBe('Expires in 7 days');
    expect(
      describeInvitation(user({ id: 'i', status: 'invited', inviteExpiresAt: '2026-06-02T00:00:00.000Z' }), NOW),
    ).toBe('Expires in 1 day');
  });

  it('says when an invitation has lapsed', () => {
    expect(
      describeInvitation(user({ id: 'i', status: 'invited', inviteExpiresAt: '2026-05-30T00:00:00.000Z' }), NOW),
    ).toBe('Expired 2 days ago');
  });

  it('says so when no expiry is stored, and nothing at all for an active account', () => {
    expect(describeInvitation(user({ id: 'i', status: 'invited' }), NOW)).toBe('No expiry set');
    expect(describeInvitation(OWNER, NOW)).toBe('');
  });
});

describe('accessChecks', () => {
  it('passes every check for a healthy studio', () => {
    const checks = accessChecks([OWNER, ADMIN, MEMBER, INVITED], ALL_ROLES);
    expect(checks.every((check) => check.ok)).toBe(true);
    // A passing check never offers a fix.
    expect(checks.every((check) => check.action === undefined)).toBe(true);
  });

  it('flags a studio with no owner, and offers to assign one', () => {
    const checks = accessChecks([ADMIN, MEMBER], ALL_ROLES);
    const owner = checks.find((check) => check.id === 'owner')!;
    expect(owner.ok).toBe(false);
    expect(owner.action).toEqual({ label: 'Assign an owner', kind: 'assign-owner' });
  });

  it('treats a disabled owner as no owner', () => {
    const checks = accessChecks([user({ id: 'o', role: 'owner', status: 'disabled' })], ALL_ROLES);
    expect(checks.find((check) => check.id === 'owner')!.ok).toBe(false);
  });

  it('flags a member role that has grown admin capabilities', () => {
    const loose = [
      role('owner'),
      role('admin'),
      role('member', { ...defaultRolePermissions('member'), 'Manage users': true, 'Manage license': true }),
      role('viewer'),
    ];
    const check = accessChecks([OWNER, MEMBER], loose).find((entry) => entry.id === 'least-privilege')!;
    expect(check.ok).toBe(false);
    expect(check.detail).toMatch(/manage users, manage license/);
    expect(check.action?.kind).toBe('apply-recommended-roles');
  });

  it('says it cannot judge the member role when none is stored', () => {
    const check = accessChecks([OWNER], [role('owner')]).find((entry) => entry.id === 'least-privilege')!;
    expect(check.ok).toBe(true);
    expect(check.detail).toMatch(/cannot be judged/);
  });

  it('flags an account holding a role the matrix does not describe', () => {
    const check = accessChecks([OWNER, user({ id: 'ghost', role: 'viewer' })], [role('owner')]).find(
      (entry) => entry.id === 'roles',
    )!;
    expect(check.ok).toBe(false);
    expect(check.action?.kind).toBe('open-roles');
  });

  it('flags expired invitations', () => {
    const lapsed = user({ id: 'lapsed', status: 'invited', inviteExpiresAt: daysFromNow(-1) });
    const check = accessChecks([OWNER, lapsed], ALL_ROLES).find((entry) => entry.id === 'invitations')!;
    expect(check.ok).toBe(false);
    expect(check.action?.kind).toBe('review-invitations');
  });

  it('does not draw a check for a rule the app cannot evaluate', () => {
    // 2FA coverage and an invitation-expiry *policy* have no data behind them, so
    // they are absent rather than permanently failing.
    const ids = accessChecks([OWNER], ALL_ROLES).map((check) => check.id);
    expect(ids).toEqual(['owner', 'least-privilege', 'roles', 'invitations']);
  });
});

describe('parseInviteEmails', () => {
  const users = [OWNER, INVITED];

  it('splits on commas, semicolons and whitespace', () => {
    const parsed = parseInviteEmails('a@example.com, b@example.com; c@example.com\nd@example.com', users);
    expect(parsed.valid).toEqual(['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com']);
  });

  it('reports what it could not use rather than dropping it silently', () => {
    const parsed = parseInviteEmails('not-an-email, ok@example.com', users);
    expect(parsed.invalid).toEqual(['not-an-email']);
    expect(parsed.valid).toEqual(['ok@example.com']);
  });

  it('reports an address that already has an account, with its state', () => {
    const parsed = parseInviteEmails('owner@example.com, invited@example.com', users);
    expect(parsed.duplicates).toEqual([
      { email: 'owner@example.com', status: 'active' },
      { email: 'invited@example.com', status: 'invited' },
    ]);
    expect(parsed.valid).toEqual([]);
  });

  it('matches an existing account case-insensitively, and de-duplicates the input', () => {
    const parsed = parseInviteEmails('OWNER@example.com new@example.com NEW@example.com', users);
    expect(parsed.duplicates).toEqual([{ email: 'owner@example.com', status: 'active' }]);
    expect(parsed.valid).toEqual(['new@example.com']);
  });

  it('returns empty lists for empty input', () => {
    expect(parseInviteEmails('   ', users)).toEqual({ valid: [], invalid: [], duplicates: [] });
  });
});

describe('planBulk', () => {
  const rows = buildUserRows([OWNER, MEMBER], MEMBERS, ORGANIZATIONS, 'owner');

  it('allows the accounts a bulk action may touch', () => {
    expect(planBulk([rows[1]!]).allowed.map((row) => row.user.id)).toEqual(['member']);
  });

  it('refuses your own account, with the reason', () => {
    const plan = planBulk(rows);
    expect(plan.allowed.map((row) => row.user.id)).toEqual(['member']);
    expect(plan.blocked[0]!.reason).toMatch(/your own access/);
  });

  it('refuses the last active admin, with the reason', () => {
    const single = buildUserRows([OWNER, MEMBER], MEMBERS, ORGANIZATIONS, null);
    const plan = planBulk([single[0]!]);
    expect(plan.allowed).toHaveLength(0);
    expect(plan.blocked[0]!.reason).toMatch(/last active owner or admin/);
  });
});
