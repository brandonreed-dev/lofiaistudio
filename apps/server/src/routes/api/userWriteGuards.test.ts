import { describe, expect, it } from 'vitest';
import type { SecurityPolicy, User } from '@lofiaistudio/shared';
import { DEFAULT_SECURITY_POLICY } from '@lofiaistudio/shared';
import {
  USER_STATUSES,
  lastAdminProblem,
  prepareUserCreate,
  remainingActiveAdmins,
  selfWriteProblem,
  userWriteProblem,
} from './userWriteGuards.js';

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

const owner = user({ id: 'owner', role: 'owner' });
const admin = user({ id: 'admin', role: 'admin' });
const member = user({ id: 'member', role: 'member' });

describe('remainingActiveAdmins', () => {
  it('counts the other active owners and admins', () => {
    expect(remainingActiveAdmins([owner, admin, member], owner)).toBe(1);
    expect(remainingActiveAdmins([owner, member], owner)).toBe(0);
  });

  it('does not count a disabled or invited admin', () => {
    expect(remainingActiveAdmins([owner, user({ id: 'off', role: 'admin', status: 'disabled' })], owner)).toBe(0);
    expect(remainingActiveAdmins([owner, user({ id: 'inv', role: 'admin', status: 'invited' })], owner)).toBe(0);
  });
});

describe('lastAdminProblem', () => {
  const users = [owner, admin, member];

  it('allows removing an admin while another remains', () => {
    expect(lastAdminProblem('deleted', admin, undefined, users)).toBeUndefined();
  });

  it('refuses removing the last active admin', () => {
    expect(lastAdminProblem('deleted', owner, undefined, [owner, member])).toMatch(/last active owner or admin/);
  });

  it('refuses demoting the last active admin', () => {
    expect(lastAdminProblem('updated', user({ id: 'owner', role: 'member' }), owner, [owner, member])).toMatch(
      /last active owner or admin/,
    );
  });

  it('refuses disabling the last active admin', () => {
    expect(
      lastAdminProblem('updated', user({ id: 'owner', role: 'owner', status: 'disabled' }), owner, [owner, member]),
    ).toMatch(/last active owner or admin/);
  });

  it('allows a write that does not stop the row being an admin', () => {
    // A rename keeps the role and the status, so nothing is lost.
    expect(
      lastAdminProblem('updated', user({ id: 'owner', role: 'owner', name: 'Renamed' }), owner, users),
    ).toBeUndefined();
    // Promoting a member is not a loss either.
    expect(lastAdminProblem('updated', user({ id: 'member', role: 'admin' }), member, users)).toBeUndefined();
  });

  it('says nothing about a row that was never an active admin', () => {
    expect(lastAdminProblem('deleted', member, undefined, [member])).toBeUndefined();
    expect(lastAdminProblem('updated', user({ id: 'member', role: 'member' }), member, [member])).toBeUndefined();
  });

  it('counts a create as neutral', () => {
    expect(lastAdminProblem('created', member, undefined, users)).toBeUndefined();
  });
});

describe('selfWriteProblem', () => {
  it('refuses removing or disabling your own account', () => {
    expect(selfWriteProblem('owner', 'deleted', owner)).toMatch(/cannot remove your own account/);
    expect(selfWriteProblem('owner', 'updated', user({ id: 'owner', status: 'disabled' }))).toMatch(
      /cannot disable your own account/,
    );
  });

  it('allows editing your own account in other ways', () => {
    // Demoting yourself is the last-admin rule's business, not this one's.
    expect(selfWriteProblem('owner', 'updated', user({ id: 'owner', name: 'New name' }))).toBeUndefined();
  });

  it('says nothing when the caller is not signed in, or is writing somebody else', () => {
    expect(selfWriteProblem(undefined, 'deleted', owner)).toBeUndefined();
    expect(selfWriteProblem('admin', 'deleted', owner)).toBeUndefined();
  });
});

describe('userWriteProblem', () => {
  it('accepts every role and status the app knows', () => {
    for (const role of ['owner', 'admin', 'member', 'viewer'] as const) {
      expect(userWriteProblem({ role })).toBeUndefined();
    }
    for (const status of USER_STATUSES) {
      expect(userWriteProblem({ status })).toBeUndefined();
    }
  });

  it('refuses a role or status outside the unions', () => {
    expect(userWriteProblem({ role: 'superuser' })).toMatch(/role must be one of/);
    expect(userWriteProblem({ status: 'suspended' })).toMatch(/status must be one of/);
  });

  it('judges an update against the row it would produce', () => {
    // A patch that touches neither field is fine even for an odd stored row…
    expect(userWriteProblem({ name: 'Renamed' }, user({ id: 'u1' }))).toBeUndefined();
    // …and a patch that does name a bad value is still refused.
    expect(userWriteProblem({ role: 'nope' }, owner)).toMatch(/role must be one of/);
  });

  it('accepts an empty body (the generic schema already required a name on create)', () => {
    expect(userWriteProblem({})).toBeUndefined();
  });
});

describe('prepareUserCreate', () => {
  const policy: SecurityPolicy = { ...DEFAULT_SECURITY_POLICY, inviteExpiryDays: 7 };
  const NOW = new Date('2026-01-01T00:00:00.000Z');

  it('stamps an invitation from the policy, not from the caller', () => {
    const prepared = prepareUserCreate(
      { email: 'a@example.com', status: 'invited', inviteExpiresAt: '2099-01-01T00:00:00.000Z' },
      policy,
      NOW,
    );
    expect(prepared.inviteExpiresAt).toBe('2026-01-08T00:00:00.000Z');
  });

  it('strips an expiry from a row that is not an invitation', () => {
    const prepared = prepareUserCreate(
      { email: 'a@example.com', status: 'active', inviteExpiresAt: '2099-01-01T00:00:00.000Z' },
      policy,
      NOW,
    );
    expect('inviteExpiresAt' in prepared).toBe(false);
  });

  it('leaves the rest of the body alone', () => {
    const prepared = prepareUserCreate({ email: 'a@example.com', name: 'Ada', status: 'invited' }, policy, NOW);
    expect(prepared).toMatchObject({ email: 'a@example.com', name: 'Ada', status: 'invited' });
  });
});
