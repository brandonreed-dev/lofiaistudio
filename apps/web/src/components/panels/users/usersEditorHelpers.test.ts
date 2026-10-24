import { describe, expect, it } from 'vitest';
import type { Organization, OrganizationMember, User } from '@lofiaistudio/shared';
import { DEFAULT_SECURITY_POLICY } from '@lofiaistudio/shared';
import {
  membershipPlan,
  organizationDraftDirty,
  organizationDraftFrom,
  organizationPatchFromDraft,
  securityDraftChanges,
  slugify,
  userDraftDirty,
  userDraftFrom,
  userPatchFromDraft,
} from './usersEditorHelpers';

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

const USER = user({ id: 'u1', name: 'Ada', email: 'ada@example.com', role: 'member' });

const MEMBERSHIPS: OrganizationMember[] = [
  { id: 'm1', orgId: 'o1', userId: 'u1', role: 'member', joinedAt: '2026-01-01T00:00:00.000Z' },
  { id: 'm2', orgId: 'o2', userId: 'u2', role: 'member', joinedAt: '2026-01-01T00:00:00.000Z' },
];

const ORGANIZATION: Organization = {
  id: 'o1',
  name: 'Internal',
  slug: 'internal',
  createdBy: 'u1',
  memberCount: 1,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('userDraftFrom', () => {
  it('seeds the profile and this account’s organizations only', () => {
    const draft = userDraftFrom(USER, MEMBERSHIPS);
    expect(draft).toEqual({
      name: 'Ada',
      email: 'ada@example.com',
      role: 'member',
      status: 'active',
      organizationIds: ['o1'],
    });
  });
});

describe('userPatchFromDraft', () => {
  it('sends only the fields that changed', () => {
    const draft = { ...userDraftFrom(USER, MEMBERSHIPS), name: 'Ada Lovelace' };
    expect(userPatchFromDraft(draft, USER)).toEqual({ name: 'Ada Lovelace' });
  });

  it('is empty when nothing changed, so a save can be skipped', () => {
    expect(userPatchFromDraft(userDraftFrom(USER, MEMBERSHIPS), USER)).toEqual({});
  });

  it('trims the values it sends', () => {
    const draft = { ...userDraftFrom(USER, MEMBERSHIPS), name: '  Ada  ', email: ' ada@example.com ' };
    expect(userPatchFromDraft(draft, USER)).toEqual({});
  });

  it('carries a role and a status change', () => {
    const draft = { ...userDraftFrom(USER, MEMBERSHIPS), role: 'admin' as const, status: 'disabled' as const };
    expect(userPatchFromDraft(draft, USER)).toEqual({ role: 'admin', status: 'disabled' });
  });
});

describe('userDraftDirty', () => {
  it('is false for an untouched draft', () => {
    expect(userDraftDirty(userDraftFrom(USER, MEMBERSHIPS), USER, MEMBERSHIPS)).toBe(false);
  });

  it('is true for an edited field', () => {
    expect(userDraftDirty({ ...userDraftFrom(USER, MEMBERSHIPS), role: 'viewer' }, USER, MEMBERSHIPS)).toBe(true);
  });

  it('is true for a membership change, even with no field edited', () => {
    const draft = { ...userDraftFrom(USER, MEMBERSHIPS), organizationIds: ['o1', 'o2'] };
    expect(userDraftDirty(draft, USER, MEMBERSHIPS)).toBe(true);
  });

  it('ignores the order of the organization list', () => {
    const draft = { ...userDraftFrom(USER, MEMBERSHIPS), organizationIds: ['o1'] };
    expect(userDraftDirty(draft, USER, MEMBERSHIPS)).toBe(false);
  });
});

describe('slugify', () => {
  it('makes a URL-safe slug', () => {
    expect(slugify('Internal Team')).toBe('internal-team');
    expect(slugify('  Clients & Partners!  ')).toBe('clients-partners');
    expect(slugify('Already-slugged')).toBe('already-slugged');
  });
});

describe('membershipPlan', () => {
  it('names the organizations to join and the memberships to drop', () => {
    const plan = membershipPlan('u1', ['o2', 'o3'], MEMBERSHIPS);
    expect(plan.add).toEqual(['o2', 'o3']);
    expect(plan.removeMemberIds).toEqual(['m1']);
  });

  it('is empty when nothing changed', () => {
    expect(membershipPlan('u1', ['o1'], MEMBERSHIPS)).toEqual({ add: [], removeMemberIds: [] });
  });

  it('never touches another account’s memberships', () => {
    // `m2` belongs to u2 and must not appear in either half.
    const plan = membershipPlan('u1', [], MEMBERSHIPS);
    expect(plan.removeMemberIds).toEqual(['m1']);
  });
});

describe('organization drafts', () => {
  it('seeds from the record', () => {
    expect(organizationDraftFrom(ORGANIZATION)).toEqual({ name: 'Internal', slug: 'internal', status: 'active' });
  });

  it('sends only what changed', () => {
    const draft = { ...organizationDraftFrom(ORGANIZATION), status: 'suspended' as const };
    expect(organizationPatchFromDraft(draft, ORGANIZATION)).toEqual({ status: 'suspended' });
  });

  it('re-derives the slug when the name changes and the slug was not edited', () => {
    const draft = { ...organizationDraftFrom(ORGANIZATION), name: 'Client Work' };
    expect(organizationPatchFromDraft(draft, ORGANIZATION)).toEqual({ name: 'Client Work', slug: 'client-work' });
  });

  it('respects a slug the user edited', () => {
    const draft = { ...organizationDraftFrom(ORGANIZATION), name: 'Client Work', slug: 'custom-slug' };
    expect(organizationPatchFromDraft(draft, ORGANIZATION)).toEqual({ name: 'Client Work', slug: 'custom-slug' });
  });

  it('is clean for an untouched draft', () => {
    const draft = organizationDraftFrom(ORGANIZATION);
    expect(organizationDraftDirty(draft, ORGANIZATION)).toBe(false);
    expect(organizationDraftDirty({ ...draft, name: 'Renamed' }, ORGANIZATION)).toBe(true);
  });
});

describe('securityDraftChanges', () => {
  it('is empty when nothing changed', () => {
    expect(securityDraftChanges(DEFAULT_SECURITY_POLICY, { ...DEFAULT_SECURITY_POLICY })).toEqual([]);
  });

  it('uses the shared wording, so the panel and the audit row agree', () => {
    expect(securityDraftChanges(DEFAULT_SECURITY_POLICY, { ...DEFAULT_SECURITY_POLICY, sessionTtlDays: 7 })).toEqual([
      'Session length 30 → 7 days',
    ]);
  });
});
