import { describe, expect, it } from 'vitest';
import { ROLE_CAPABILITIES, ROLE_NAMES, ROLE_NOTES, SECURITY_POLICY_LIMITS } from '@lofiaistudio/shared';
import {
  AUDIT_FAMILIES,
  NON_ADMIN_ROLES,
  PROVIDER_META,
  RISKY_CAPABILITIES,
  ROLE_META,
  SECURITY_OPTIONS,
  USER_STATUS_META,
  USER_SORTS,
  auditLabel,
} from './usersCatalog';

/**
 * The claim tables, pinned.
 *
 * A capability the catalogue does not have would highlight nothing; an audit family
 * naming an event the server never writes would be a filter that matches nothing;
 * a role without metadata would render as an unlabelled chip. Each of those fails
 * silently in the UI, so they are asserted here instead.
 */

describe('role metadata', () => {
  it('covers every role the app compares against', () => {
    for (const role of ROLE_NAMES) {
      expect(ROLE_META[role]).toBeTruthy();
      // The note is the shared sentence, so the matrix and the table agree.
      expect(ROLE_META[role].note).toBe(ROLE_NOTES[role]);
    }
  });
});

describe('status and provider metadata', () => {
  it('covers the three stored account states', () => {
    expect(Object.keys(USER_STATUS_META).sort()).toEqual(['active', 'disabled', 'invited']);
  });

  it('covers every provider the wire type allows', () => {
    expect(Object.keys(PROVIDER_META).sort()).toEqual(['clerk', 'local', 'oauth']);
  });

  it('offers only real sort axes', () => {
    expect(USER_SORTS.map((sort) => sort.value)).toEqual(['name', 'role', 'last-active']);
  });
});

describe('RISKY_CAPABILITIES', () => {
  it('names only capabilities the matrix actually has', () => {
    for (const capability of Object.keys(RISKY_CAPABILITIES)) {
      expect(ROLE_CAPABILITIES).toContain(capability);
    }
  });

  it('explains why each one is sensitive', () => {
    for (const reason of Object.values(RISKY_CAPABILITIES)) expect(reason.length).toBeGreaterThan(10);
  });

  it('treats member and viewer as the non-admin roles', () => {
    expect(NON_ADMIN_ROLES).toEqual(['member', 'viewer']);
  });
});

describe('AUDIT_FAMILIES', () => {
  /** Every event type the server writes for the Users console. */
  const EMITTED = [
    'auth.login.succeeded',
    'auth.login.failed',
    'auth.login.blocked',
    'auth.logout',
    'auth.register',
    'auth.password.changed',
    'security.updated',
    'users.created',
    'users.updated',
    'users.deleted',
    'users.sessions.revoked',
    'roles.created',
    'roles.updated',
    'roles.deleted',
    'organizations.created',
    'organizations.updated',
    'organizations.deleted',
  ];

  it('names only events the server emits', () => {
    for (const family of AUDIT_FAMILIES) {
      for (const type of family.types) expect(EMITTED).toContain(type);
    }
  });

  it('claims each event at most once, and covers every family but All', () => {
    const claimed = AUDIT_FAMILIES.flatMap((family) => family.types);
    expect(new Set(claimed).size).toBe(claimed.length);
    expect(AUDIT_FAMILIES.filter((family) => family.types.length === 0).map((family) => family.value)).toEqual(['all']);
  });

  it('offers a readable label for every family', () => {
    for (const family of AUDIT_FAMILIES) expect(family.label).toBeTruthy();
  });
});

describe('auditLabel', () => {
  it('uses a written label for the types it knows', () => {
    expect(auditLabel('auth.login.succeeded')).toBe('Signed in');
    expect(auditLabel('security.updated')).toBe('Security policy');
  });

  it('derives one for a type it has not been taught, so nothing disappears', () => {
    expect(auditLabel('users.invited.again')).toBe('Again');
    expect(auditLabel('something_custom')).toBe('Something custom');
  });
});

describe('SECURITY_OPTIONS', () => {
  it('comes from the shared limits, so the form cannot offer a value the server refuses', () => {
    expect(SECURITY_OPTIONS.sessionTtlDays).toEqual(SECURITY_POLICY_LIMITS.sessionTtlDays);
    expect(SECURITY_OPTIONS.inviteExpiryDays).toEqual(SECURITY_POLICY_LIMITS.inviteExpiryDays);
    expect(SECURITY_OPTIONS.passwordMinLength).toEqual({
      min: SECURITY_POLICY_LIMITS.minPasswordLength,
      max: SECURITY_POLICY_LIMITS.maxPasswordLength,
    });
  });
});
