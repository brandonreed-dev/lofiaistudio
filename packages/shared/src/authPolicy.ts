// ============================================
// Account policy shared by the server and the sign-in UI
// ============================================
//
// The sign-in form's hint, its `minLength`, and the server's guard were three
// independent literals. They live here now, so raising the minimum is one edit
// and the form cannot promise something the server refuses.
//
// The minimum is now the **default** of the stored security policy
// (`securityPolicy.ts`), which an owner/admin can raise from the Users panel's
// Security tab. `passwordProblem` takes the effective policy so the form and the
// server judge a password by the same rule; `MIN_PASSWORD_LENGTH` remains the
// default, and is what a caller with no policy in hand should use.

import type { SecurityPolicy } from './types/security.js';
import { DEFAULT_SECURITY_POLICY } from './securityPolicy.js';

/** The default minimum length of a local account password. */
export const MIN_PASSWORD_LENGTH = DEFAULT_SECURITY_POLICY.passwordMinLength;

/**
 * A readable reason a password fails the mix requirement, or `undefined`.
 *
 * "Mix" means at least one letter, one number and one symbol — the three
 * character classes the Security tab's toggle names. When the policy does not
 * require a mix this is always satisfied, so the rule costs nothing to a caller
 * that does not want it.
 */
export function passwordMixProblem(
  password: string,
  policy: SecurityPolicy = DEFAULT_SECURITY_POLICY,
): string | undefined {
  if (!policy.passwordRequireMix) return undefined;
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include a letter, a number and a symbol';
  }
  return undefined;
}

/** A readable reason a password is unacceptable, or `undefined` when it is fine. */
export function passwordProblem(
  password: unknown,
  policy: SecurityPolicy = DEFAULT_SECURITY_POLICY,
): string | undefined {
  if (typeof password !== 'string' || password.length === 0) return 'A password is required';
  if (password.length < policy.passwordMinLength) {
    return `Password must be at least ${policy.passwordMinLength} characters`;
  }
  return passwordMixProblem(password, policy);
}

/** A readable reason an email address is unacceptable, or `undefined` when it is fine. */
export function emailProblem(email: unknown): string | undefined {
  if (typeof email !== 'string' || !email.trim()) return 'A valid email address is required';
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) ? undefined : 'A valid email address is required';
}
