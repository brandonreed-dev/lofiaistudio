import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * The two auth settings that decide whether the gate is closed.
 *
 * `auth.enabled` is read **per request** (`requireAdminWhenEnforced`, the WebSocket upgrade,
 * `AuthStatus`) — never captured at boot — which is what makes "registering the owner turns
 * the gates on" true without a restart (S-4 in `docs/refactor/16-security-audit.md`).
 *
 * `security` is the stored policy, read through `resolveSecurityPolicy` so a hand-edited store
 * cannot leave the app with a `NaN` password floor. The recorded bug this pins: the resolver
 * used to *alias* the defaults array, so a caller pushing an allowed domain mutated the
 * default for every later call.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-auth-state-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

let state: typeof import('./state.js');
let policy: typeof import('./securityPolicy.js');
let settingsRepository: typeof import('../repositories/index.js').settingsRepository;

beforeAll(async () => {
  state = await import('./state.js');
  policy = await import('./securityPolicy.js');
  ({ settingsRepository } = await import('../repositories/index.js'));
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

describe('auth state', () => {
  it('is off until something sets it, and reflects the stored flag', () => {
    // The store is a throwaway SQLite file, so the key is genuinely absent here — the state
    // `isAuthEnabled` has to answer `false` for on a fresh install.
    expect(settingsRepository.get(state.AUTH_SETTING_KEY)).toBeUndefined();
    expect(state.isAuthEnabled()).toBe(false);

    state.setAuthEnabled(true);
    expect(state.isAuthEnabled()).toBe(true);

    state.setAuthEnabled(false);
    expect(state.isAuthEnabled()).toBe(false);
  });

  it('treats any non-true stored value as off', () => {
    // A string "true" or a 1 is not the boolean the gate compares against; anything but
    // `true` must fail closed.
    settingsRepository.set(state.AUTH_SETTING_KEY, 'true');
    expect(state.isAuthEnabled()).toBe(false);

    settingsRepository.set(state.AUTH_SETTING_KEY, true);
    expect(state.isAuthEnabled()).toBe(true);
  });
});

describe('the stored security policy', () => {
  it('falls back to the defaults when nothing is stored', () => {
    // Still absent: nothing above writes this key.
    expect(settingsRepository.get(policy.SECURITY_SETTING_KEY)).toBeUndefined();

    const stored = policy.getSecurityPolicy();
    expect(stored.passwordMinLength).toBeGreaterThanOrEqual(8);
    expect(Array.isArray(stored.allowedEmailDomains)).toBe(true);
  });

  it('does not share the defaults array between calls', () => {
    // The recorded bug: `{ ...DEFAULT }` is a shallow copy, so the array was the same
    // reference and one caller's push changed the default for everybody else.
    const first = policy.getSecurityPolicy();
    first.allowedEmailDomains.push('mutated.example');

    expect(policy.getSecurityPolicy().allowedEmailDomains).not.toContain('mutated.example');
  });

  it('coerces a hand-edited store rather than trusting it', () => {
    settingsRepository.set(policy.SECURITY_SETTING_KEY, { passwordMinLength: 'nonsense' });

    const stored = policy.getSecurityPolicy();
    expect(Number.isFinite(stored.passwordMinLength)).toBe(true);
    expect(stored.passwordMinLength).toBeGreaterThanOrEqual(8);
  });

  it('round-trips a saved policy', () => {
    const saved = policy.saveSecurityPolicy({
      ...policy.getSecurityPolicy(),
      passwordMinLength: 12,
      allowedEmailDomains: ['example.com'],
    });

    expect(saved.passwordMinLength).toBe(12);
    expect(policy.getSecurityPolicy().allowedEmailDomains).toEqual(['example.com']);
  });
});
