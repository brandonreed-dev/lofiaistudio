import type { SecurityPolicy } from '@lofiaistudio/shared';
import { resolveSecurityPolicy } from '@lofiaistudio/shared';
import { settingsRepository } from '../repositories/index.js';

/**
 * The stored security policy.
 *
 * A **keyed setting** (`settings.security`), not a field on the `app` settings
 * record, for two reasons:
 *
 * 1. Ownership. `AppSettings` is the Settings page's record and `PUT
 *    /api/settings` validates what that page could render. A password policy is
 *    written by the Users panel's Security tab, so it lives beside `auth.enabled`
 *    instead — one owner per key, the rule `docs/settings.md` sets out.
 * 2. Gating. `PUT /api/settings` is not auth-gated (it predates the admin
 *    surfaces); a policy that can lower the password floor must be, and
 *    `/api/security` is.
 *
 * The read path coerces every field against `resolveSecurityPolicy`, so a
 * hand-edited store cannot leave the app with a `NaN` password floor; the write
 * path validates with `securityPolicyProblem` in the route.
 */

export const SECURITY_SETTING_KEY = 'security';

/** The effective policy — stored values merged over the defaults. */
export function getSecurityPolicy(): SecurityPolicy {
  return resolveSecurityPolicy(settingsRepository.get<unknown>(SECURITY_SETTING_KEY));
}

/** Store a validated policy and return what was stored (normalised). */
export function saveSecurityPolicy(policy: SecurityPolicy): SecurityPolicy {
  settingsRepository.set(SECURITY_SETTING_KEY, policy);
  return getSecurityPolicy();
}
