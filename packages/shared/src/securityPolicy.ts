// ============================================
// Security policy: defaults, limits and validation
// ============================================
//
// The Studio's password/session/invitation rules used to be three hard-coded
// constants (`MIN_PASSWORD_LENGTH`, `SESSION_TTL_MS`, the invitation's implicit
// "never expires"). They are now stored and enforced, and this module is the one
// place that knows their defaults, their legal range and how to tell a caller
// what is wrong with a proposed value — read by the server's `/api/security`
// route, the auth handlers, and the Users panel's Security tab.

import type { SecurityPolicy } from './types/security.js';

/**
 * What a stored policy may contain.
 *
 * The password floor is **8**, not the design mock's 6: 8 is what this build
 * already enforces, and a security policy must not be able to make the app
 * weaker than it shipped.
 */
export const SECURITY_POLICY_LIMITS = {
  minPasswordLength: 8,
  maxPasswordLength: 64,
  /** Session lifetimes the UI offers. A value outside this set is refused. */
  sessionTtlDays: [1, 7, 30, 90],
  /** `0` means "no lock-out". */
  maxLockoutAttempts: 20,
  minLockoutMinutes: 1,
  maxLockoutMinutes: 1440,
  inviteExpiryDays: [1, 7, 30],
} as const;

/**
 * The defaults — identical to the behaviour this build had before the policy
 * was storable, so nothing changes until somebody edits it.
 */
export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  passwordMinLength: 8,
  passwordRequireMix: false,
  sessionTtlDays: 30,
  lockoutAttempts: 0,
  lockoutMinutes: 15,
  inviteExpiryDays: 7,
  allowedEmailDomains: [],
};

/** Normalise one domain entry: trimmed, lowercased, without a leading `@`. */
export function normalizeEmailDomain(value: string): string {
  return value.trim().toLowerCase().replace(/^@+/, '');
}

/** The domain part of an address, lowercased — `''` when it is not an address. */
export function emailDomain(address: string): string {
  const at = address.trim().toLowerCase().lastIndexOf('@');
  return at === -1
    ? ''
    : address
        .trim()
        .toLowerCase()
        .slice(at + 1);
}

/**
 * Whether an address may register under this policy.
 *
 * A blank list allows any domain (the default), so an install that never opens
 * the Security tab is unaffected. A subdomain of an allowed domain counts.
 */
export function emailDomainAllowed(address: string, policy: SecurityPolicy): boolean {
  const allowed = policy.allowedEmailDomains.map(normalizeEmailDomain).filter(Boolean);
  if (allowed.length === 0) return true;
  const domain = emailDomain(address);
  if (!domain) return false;
  return allowed.some((entry) => domain === entry || domain.endsWith(`.${entry}`));
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isOneOf(value: unknown, options: readonly number[]): value is number {
  return typeof value === 'number' && options.includes(value);
}

/**
 * A fresh copy of the defaults.
 *
 * `allowedEmailDomains` is copied rather than shared: `{ ...DEFAULT_SECURITY_POLICY }`
 * is a *shallow* copy, so the array would be the same reference the constant holds
 * and a caller pushing a domain would mutate the default for every later call —
 * which is exactly what this module's own test caught.
 */
function defaultPolicy(): SecurityPolicy {
  return { ...DEFAULT_SECURITY_POLICY, allowedEmailDomains: [] };
}

/**
 * A readable reason a proposed policy is unacceptable, or `undefined` when it is
 * fine.
 *
 * The rules exist so the panel can never store what the server would refuse to
 * act on: a password floor below what this build already enforces, a session
 * length of zero (which would expire every session the moment it was created),
 * a lock-out window with no lock-out, or a domain list that is not a list.
 */
export function securityPolicyProblem(policy: unknown): string | undefined {
  if (typeof policy !== 'object' || policy === null || Array.isArray(policy)) {
    return 'security policy must be an object';
  }
  const record = policy as Record<string, unknown>;
  const { minPasswordLength, maxPasswordLength, maxLockoutAttempts, minLockoutMinutes, maxLockoutMinutes } =
    SECURITY_POLICY_LIMITS;

  if (!isIntegerInRange(record.passwordMinLength, minPasswordLength, maxPasswordLength)) {
    return `passwordMinLength must be an integer between ${minPasswordLength} and ${maxPasswordLength}`;
  }
  if (typeof record.passwordRequireMix !== 'boolean') {
    return 'passwordRequireMix must be a boolean';
  }
  if (!isOneOf(record.sessionTtlDays, SECURITY_POLICY_LIMITS.sessionTtlDays)) {
    return `sessionTtlDays must be one of: ${SECURITY_POLICY_LIMITS.sessionTtlDays.join(', ')}`;
  }
  if (!isIntegerInRange(record.lockoutAttempts, 0, maxLockoutAttempts)) {
    return `lockoutAttempts must be an integer between 0 and ${maxLockoutAttempts} (0 disables lock-out)`;
  }
  if (!isIntegerInRange(record.lockoutMinutes, minLockoutMinutes, maxLockoutMinutes)) {
    return `lockoutMinutes must be an integer between ${minLockoutMinutes} and ${maxLockoutMinutes}`;
  }
  if (!isOneOf(record.inviteExpiryDays, SECURITY_POLICY_LIMITS.inviteExpiryDays)) {
    return `inviteExpiryDays must be one of: ${SECURITY_POLICY_LIMITS.inviteExpiryDays.join(', ')}`;
  }
  if (!Array.isArray(record.allowedEmailDomains)) {
    return 'allowedEmailDomains must be a list of domains';
  }
  for (const entry of record.allowedEmailDomains) {
    if (typeof entry !== 'string') return 'allowedEmailDomains must be a list of domains';
    if (!normalizeEmailDomain(entry)) return 'allowedEmailDomains cannot contain an empty entry';
  }
  return undefined;
}

/**
 * The effective policy: the stored one merged over the defaults.
 *
 * Every field is coerced independently and falls back to its default when the
 * stored value is missing or malformed, so a hand-edited store cannot leave the
 * app with a `NaN` password floor or an `undefined` session length. This is the
 * read path; `securityPolicyProblem` is the write path.
 */
export function resolveSecurityPolicy(stored: unknown): SecurityPolicy {
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return defaultPolicy();
  const record = stored as Record<string, unknown>;
  const { minPasswordLength, maxPasswordLength, maxLockoutAttempts, minLockoutMinutes, maxLockoutMinutes } =
    SECURITY_POLICY_LIMITS;

  const domains = Array.isArray(record.allowedEmailDomains)
    ? record.allowedEmailDomains
        .filter((entry): entry is string => typeof entry === 'string')
        .map(normalizeEmailDomain)
        .filter(Boolean)
    : [];

  return {
    passwordMinLength: isIntegerInRange(record.passwordMinLength, minPasswordLength, maxPasswordLength)
      ? record.passwordMinLength
      : DEFAULT_SECURITY_POLICY.passwordMinLength,
    passwordRequireMix:
      typeof record.passwordRequireMix === 'boolean'
        ? record.passwordRequireMix
        : DEFAULT_SECURITY_POLICY.passwordRequireMix,
    sessionTtlDays: isOneOf(record.sessionTtlDays, SECURITY_POLICY_LIMITS.sessionTtlDays)
      ? record.sessionTtlDays
      : DEFAULT_SECURITY_POLICY.sessionTtlDays,
    lockoutAttempts: isIntegerInRange(record.lockoutAttempts, 0, maxLockoutAttempts)
      ? record.lockoutAttempts
      : DEFAULT_SECURITY_POLICY.lockoutAttempts,
    lockoutMinutes: isIntegerInRange(record.lockoutMinutes, minLockoutMinutes, maxLockoutMinutes)
      ? record.lockoutMinutes
      : DEFAULT_SECURITY_POLICY.lockoutMinutes,
    inviteExpiryDays: isOneOf(record.inviteExpiryDays, SECURITY_POLICY_LIMITS.inviteExpiryDays)
      ? record.inviteExpiryDays
      : DEFAULT_SECURITY_POLICY.inviteExpiryDays,
    allowedEmailDomains: domains,
  };
}

/** The session lifetime in milliseconds, for `createSession`. */
export function sessionTtlMs(policy: SecurityPolicy): number {
  return policy.sessionTtlDays * 24 * 60 * 60 * 1000;
}

/** The moment an invitation created now would expire, as an ISO string. */
export function inviteExpiryFrom(now: Date, policy: SecurityPolicy): string {
  return new Date(now.getTime() + policy.inviteExpiryDays * 24 * 60 * 60 * 1000).toISOString();
}

/** True when an invitation stamped with `inviteExpiresAt` has lapsed. */
export function inviteExpired(inviteExpiresAt: string | undefined, now: Date = new Date()): boolean {
  if (!inviteExpiresAt) return false;
  const expiry = Date.parse(inviteExpiresAt);
  return Number.isFinite(expiry) && expiry < now.getTime();
}

/**
 * A human summary of what changed between two policies, one line per field.
 *
 * Shared because two readers need the same words and must not drift: the
 * server's `security.updated` audit row (so the log says what was changed, not
 * just that something was) and the Security tab's unsaved-changes bar. An empty
 * list means nothing changed, which is also what decides whether a save happens
 * at all.
 */
export function securityPolicyChanges(before: SecurityPolicy, after: SecurityPolicy): string[] {
  const changes: string[] = [];
  if (before.passwordMinLength !== after.passwordMinLength) {
    changes.push(`Password minimum ${before.passwordMinLength} → ${after.passwordMinLength}`);
  }
  if (before.passwordRequireMix !== after.passwordRequireMix) {
    changes.push(
      `Require a password mix: ${before.passwordRequireMix ? 'on' : 'off'} → ${after.passwordRequireMix ? 'on' : 'off'}`,
    );
  }
  if (before.sessionTtlDays !== after.sessionTtlDays) {
    changes.push(`Session length ${before.sessionTtlDays} → ${after.sessionTtlDays} days`);
  }
  if (before.lockoutAttempts !== after.lockoutAttempts) {
    changes.push(
      after.lockoutAttempts === 0
        ? 'Lock-out disabled'
        : `Lock-out ${before.lockoutAttempts} → ${after.lockoutAttempts} attempts`,
    );
  }
  if (before.lockoutMinutes !== after.lockoutMinutes) {
    changes.push(`Lock-out window ${before.lockoutMinutes} → ${after.lockoutMinutes} minutes`);
  }
  if (before.inviteExpiryDays !== after.inviteExpiryDays) {
    changes.push(`Invitation expiry ${before.inviteExpiryDays} → ${after.inviteExpiryDays} days`);
  }
  const beforeDomains = [...before.allowedEmailDomains].sort().join(', ') || 'any domain';
  const afterDomains = [...after.allowedEmailDomains].sort().join(', ') || 'any domain';
  if (beforeDomains !== afterDomains) {
    changes.push(`Allowed domains: ${beforeDomains} → ${afterDomains}`);
  }
  return changes;
}
