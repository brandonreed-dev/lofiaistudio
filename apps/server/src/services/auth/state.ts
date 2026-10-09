import { settingsRepository } from '../repositories/index.js';

/**
 * Auth is opt-in and local-first: the app is fully open until the first
 * account is created, then sign-in is enforced app-wide. State lives in
 * `settings.auth.enabled` so single-user installs can keep running exactly
 * as before with zero sign-in friction.
 */

export const AUTH_SETTING_KEY = 'auth.enabled';

export function isAuthEnabled(): boolean {
  return settingsRepository.get<boolean>(AUTH_SETTING_KEY) === true;
}

export function setAuthEnabled(enabled: boolean): void {
  settingsRepository.set(AUTH_SETTING_KEY, enabled);
}
