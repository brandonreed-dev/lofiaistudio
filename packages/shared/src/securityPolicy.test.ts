import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SECURITY_POLICY,
  SECURITY_POLICY_LIMITS,
  emailDomain,
  emailDomainAllowed,
  inviteExpired,
  inviteExpiryFrom,
  normalizeEmailDomain,
  resolveSecurityPolicy,
  securityPolicyChanges,
  securityPolicyProblem,
  sessionTtlMs,
} from './securityPolicy.js';
import type { SecurityPolicy } from './types/security.js';

/** A policy that differs from the defaults in every field, for round-trip tests. */
const CUSTOM: SecurityPolicy = {
  passwordMinLength: 14,
  passwordRequireMix: true,
  sessionTtlDays: 7,
  lockoutAttempts: 5,
  lockoutMinutes: 30,
  inviteExpiryDays: 1,
  allowedEmailDomains: ['example.com', 'studio.dev'],
};

describe('DEFAULT_SECURITY_POLICY', () => {
  it('reproduces the behaviour this build had before the policy was storable', () => {
    // These are the values the hard-coded constants held: an 8-character
    // minimum, no mix rule, a 30-day session, no lock-out, a 7-day invitation
    // and any domain. Changing one changes what an untouched install does.
    expect(DEFAULT_SECURITY_POLICY).toEqual({
      passwordMinLength: 8,
      passwordRequireMix: false,
      sessionTtlDays: 30,
      lockoutAttempts: 0,
      lockoutMinutes: 15,
      inviteExpiryDays: 7,
      allowedEmailDomains: [],
    });
  });

  it('is a valid policy by its own validator', () => {
    expect(securityPolicyProblem(DEFAULT_SECURITY_POLICY)).toBeUndefined();
    expect(securityPolicyProblem(CUSTOM)).toBeUndefined();
  });

  it('never lets a policy make the app weaker than it shipped', () => {
    // The mock offers a 6-character minimum; 8 is the floor this build already
    // enforces, so the validator refuses anything below it.
    expect(SECURITY_POLICY_LIMITS.minPasswordLength).toBe(DEFAULT_SECURITY_POLICY.passwordMinLength);
    expect(securityPolicyProblem({ ...DEFAULT_SECURITY_POLICY, passwordMinLength: 6 })).toBeTruthy();
  });
});

describe('securityPolicyProblem', () => {
  it('rejects a non-object', () => {
    for (const value of [null, undefined, 42, 'nope', []]) {
      expect(securityPolicyProblem(value)).toBeTruthy();
    }
  });

  it('rejects each field independently', () => {
    const cases: Array<[string, Partial<SecurityPolicy>, RegExp]> = [
      ['passwordMinLength below the floor', { passwordMinLength: 7 }, /passwordMinLength/],
      ['passwordMinLength above the cap', { passwordMinLength: 65 }, /passwordMinLength/],
      ['a fractional length', { passwordMinLength: 12.5 }, /passwordMinLength/],
      ['a non-boolean mix', { passwordRequireMix: 'false' as unknown as boolean }, /passwordRequireMix/],
      ['an unlisted session length', { sessionTtlDays: 3 }, /sessionTtlDays/],
      ['a negative lock-out', { lockoutAttempts: -1 }, /lockoutAttempts/],
      ['too many lock-out attempts', { lockoutAttempts: 21 }, /lockoutAttempts/],
      ['a zero lock-out window', { lockoutMinutes: 0 }, /lockoutMinutes/],
      ['an unlisted invite expiry', { inviteExpiryDays: 14 }, /inviteExpiryDays/],
      ['a non-list domain field', { allowedEmailDomains: 'example.com' as unknown as string[] }, /allowedEmailDomains/],
      ['a non-string domain', { allowedEmailDomains: [7 as unknown as string] }, /allowedEmailDomains/],
      ['an empty domain entry', { allowedEmailDomains: ['  '] }, /allowedEmailDomains/],
    ];
    for (const [label, patch, pattern] of cases) {
      expect(securityPolicyProblem({ ...DEFAULT_SECURITY_POLICY, ...patch }), label).toMatch(pattern);
    }
  });

  it('accepts lock-out being switched off with a window still set', () => {
    // `lockoutAttempts: 0` means "no lock-out"; the window is inert rather than
    // invalid, so switching the feature off does not require clearing the field.
    expect(
      securityPolicyProblem({ ...DEFAULT_SECURITY_POLICY, lockoutAttempts: 0, lockoutMinutes: 60 }),
    ).toBeUndefined();
  });
});

describe('resolveSecurityPolicy', () => {
  it('returns the defaults for a missing or malformed record', () => {
    for (const value of [undefined, null, 'nope', 42, []]) {
      expect(resolveSecurityPolicy(value)).toEqual(DEFAULT_SECURITY_POLICY);
    }
  });

  it('keeps every valid field', () => {
    expect(resolveSecurityPolicy(CUSTOM)).toEqual(CUSTOM);
  });

  it('falls back per field, so one bad value cannot poison the rest', () => {
    const resolved = resolveSecurityPolicy({
      ...CUSTOM,
      passwordMinLength: 2,
      sessionTtlDays: 'forever',
      allowedEmailDomains: [' Example.com ', '@Studio.dev', ''],
    });

    expect(resolved.passwordMinLength).toBe(DEFAULT_SECURITY_POLICY.passwordMinLength);
    expect(resolved.sessionTtlDays).toBe(DEFAULT_SECURITY_POLICY.sessionTtlDays);
    // The other fields are untouched by those two failures.
    expect(resolved.passwordRequireMix).toBe(true);
    expect(resolved.lockoutAttempts).toBe(5);
    // Domains are normalised and the empty entry dropped.
    expect(resolved.allowedEmailDomains).toEqual(['example.com', 'studio.dev']);
  });

  it('does not share the defaults object between calls', () => {
    const first = resolveSecurityPolicy(undefined);
    first.allowedEmailDomains.push('example.com');
    expect(resolveSecurityPolicy(undefined).allowedEmailDomains).toEqual([]);
  });
});

describe('email domains', () => {
  it('normalises an entry', () => {
    expect(normalizeEmailDomain('  @Example.COM ')).toBe('example.com');
    expect(emailDomain('Ada@Example.com')).toBe('example.com');
    expect(emailDomain('not-an-address')).toBe('');
  });

  it('allows any domain when the list is blank', () => {
    expect(emailDomainAllowed('anyone@anywhere.io', DEFAULT_SECURITY_POLICY)).toBe(true);
  });

  it('matches an allowed domain and its subdomains', () => {
    expect(emailDomainAllowed('ada@example.com', CUSTOM)).toBe(true);
    expect(emailDomainAllowed('ada@mail.example.com', CUSTOM)).toBe(true);
    expect(emailDomainAllowed('ada@example.com.evil.io', CUSTOM)).toBe(false);
    expect(emailDomainAllowed('ada@other.io', CUSTOM)).toBe(false);
    expect(emailDomainAllowed('not-an-address', CUSTOM)).toBe(false);
  });
});

describe('session and invitation arithmetic', () => {
  const NOW = new Date('2026-01-01T00:00:00.000Z');

  it('turns days into milliseconds', () => {
    expect(sessionTtlMs(DEFAULT_SECURITY_POLICY)).toBe(30 * 24 * 60 * 60 * 1000);
    expect(sessionTtlMs(CUSTOM)).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('stamps an invitation expiry from the policy', () => {
    expect(inviteExpiryFrom(NOW, CUSTOM)).toBe('2026-01-02T00:00:00.000Z');
  });

  it('reads an invitation as expired only once it has lapsed', () => {
    expect(inviteExpired(undefined, NOW)).toBe(false);
    expect(inviteExpired('2026-01-02T00:00:00.000Z', NOW)).toBe(false);
    expect(inviteExpired('2025-12-31T23:59:59.000Z', NOW)).toBe(true);
    // An unparseable stamp is not evidence of expiry, so the row is kept.
    expect(inviteExpired('not-a-date', NOW)).toBe(false);
  });
});

describe('securityPolicyChanges', () => {
  it('is empty when nothing changed', () => {
    expect(securityPolicyChanges(DEFAULT_SECURITY_POLICY, { ...DEFAULT_SECURITY_POLICY })).toEqual([]);
  });

  it('names each field that moved, and only those', () => {
    const changes = securityPolicyChanges(DEFAULT_SECURITY_POLICY, {
      ...DEFAULT_SECURITY_POLICY,
      passwordMinLength: 12,
      sessionTtlDays: 7,
    });

    expect(changes).toEqual(['Password minimum 8 → 12', 'Session length 30 → 7 days']);
  });

  it('reads a disabled lock-out as disabled, not as "0 attempts"', () => {
    expect(securityPolicyChanges({ ...DEFAULT_SECURITY_POLICY, lockoutAttempts: 5 }, DEFAULT_SECURITY_POLICY)).toEqual([
      'Lock-out disabled',
    ]);
  });

  it('describes the domain list, including returning to "any"', () => {
    expect(securityPolicyChanges(DEFAULT_SECURITY_POLICY, CUSTOM)).toContain(
      'Allowed domains: any domain → example.com, studio.dev',
    );
    expect(securityPolicyChanges(CUSTOM, DEFAULT_SECURITY_POLICY)).toContain(
      'Allowed domains: example.com, studio.dev → any domain',
    );
  });

  it('ignores the order of the domain list', () => {
    const reordered = { ...CUSTOM, allowedEmailDomains: ['studio.dev', 'example.com'] };
    expect(securityPolicyChanges(CUSTOM, reordered)).toEqual([]);
  });
});
