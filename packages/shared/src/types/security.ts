// ============================================
// Security Policy Types
// ============================================

/**
 * The Studio's stored security policy.
 *
 * Every field is **enforced** somewhere, which is the rule the settings record
 * states in as many words (`types/settings.ts`: "a field nothing reads is not a
 * setting, it is a stored intention"). The enforcement points are:
 *
 * | Field | Read by |
 * | --- | --- |
 * | `passwordMinLength`, `passwordRequireMix` | `passwordProblem` in the shared package, used by `POST /api/auth/register`, `PUT /api/auth/password` and the sign-in / change-password forms |
 * | `sessionTtlDays` | `services/auth/sessions.createSession` — **newly created** sessions only |
 * | `lockoutAttempts`, `lockoutMinutes` | the login handler (`failedLoginAttempts` / `lockedUntil` on the stored user) |
 * | `inviteExpiryDays` | `POST /api/users` (stamps `User.inviteExpiresAt`) and the register route's message |
 * | `allowedEmailDomains` | `POST /api/auth/register` — a blank list allows any domain |
 *
 * The defaults reproduce the behaviour this build had before the policy was
 * storable (8-character minimum, no mix requirement, 30-day sessions, no
 * lock-out, 7-day invitations, any domain), so an install that never opens the
 * Security tab behaves exactly as it did.
 */
export interface SecurityPolicy {
  /** Minimum length for a locally-set password. */
  passwordMinLength: number;
  /**
   * Require at least one letter, one number and one symbol.
   *
   * Off by default, deliberately: every password an existing install already
   * uses was accepted without it, and turning it on by default would reject the
   * next sign-in of a password the app itself set.
   */
  passwordRequireMix: boolean;
  /** Lifetime of a newly created session, in days. */
  sessionTtlDays: number;
  /** Failed sign-in attempts before an account is locked; `0` disables lock-out. */
  lockoutAttempts: number;
  /** How long a locked account stays locked, in minutes. */
  lockoutMinutes: number;
  /** How long an unclaimed invitation stays valid, in days. */
  inviteExpiryDays: number;
  /**
   * Addresses allowed to register a new account. Empty means any domain.
   *
   * Applies to **public registration only** — an owner/admin may still invite
   * any address, which is what an allowlist is for (it governs self-service
   * sign-up, not who an admin may add).
   */
  allowedEmailDomains: string[];
}
