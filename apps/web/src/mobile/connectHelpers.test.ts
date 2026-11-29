import { describe, expect, it } from 'vitest';
import type { AuthStatus } from '@lofiaistudio/shared';
import { connectProblem, connectSummary, tokenProblem } from './connectHelpers';
import type { StudioProbe } from './probe';

const STATUS: AuthStatus = {
  enabled: true,
  hasUsers: true,
  registrationOpen: false,
  passwordMinLength: 8,
  passwordRequireMix: false,
};

const READY: StudioProbe = { ok: true, origin: 'http://studio.local:3001', health: true, status: STATUS };
const NO_ACCOUNT: StudioProbe = {
  ...READY,
  status: { ...STATUS, enabled: false, hasUsers: false, registrationOpen: true },
};

describe('tokenProblem', () => {
  it('accepts a blank field (sign in instead) and a paired token', () => {
    expect(tokenProblem('')).toBeNull();
    expect(tokenProblem('   ')).toBeNull();
    expect(tokenProblem('lofi_abcdefghijklmnop')).toBeNull();
  });

  it('explains a token that is not a paired device token', () => {
    expect(tokenProblem('session-token')).toContain('starts with lofi_');
    expect(tokenProblem('lofi_short')).toContain('too short');
  });
});

describe('connectProblem', () => {
  it('requires a probe first', () => {
    expect(connectProblem(null)).toContain('Test the connection first');
  });

  it('passes through the probe failure', () => {
    expect(connectProblem({ ok: false, origin: 'http://x', health: false, error: 'No Studio answered' })).toBe(
      'No Studio answered',
    );
  });

  it('refuses a Studio whose auth status did not arrive', () => {
    expect(connectProblem({ ok: true, origin: 'http://x', health: true })).toContain('auth status');
  });

  it('names the account requirement instead of letting the user hit a 401', () => {
    expect(connectProblem(NO_ACCOUNT)).toContain('no account yet');
  });

  it('accepts a Studio with an account', () => {
    expect(connectProblem(READY)).toBeNull();
  });
});

describe('connectSummary', () => {
  it('is absent until the Studio is ready', () => {
    expect(connectSummary(null)).toBeNull();
    expect(connectSummary({ ok: false, origin: 'http://x', health: false })).toBeNull();
    expect(connectSummary(NO_ACCOUNT)).toBeNull();
  });

  it('names the Studio and the next step', () => {
    expect(connectSummary(READY)).toContain('http://studio.local:3001');
    expect(connectSummary(READY)).toContain('sign in');
  });

  it('says sign-in is not enforced when the Studio is open', () => {
    const open: StudioProbe = { ...READY, status: { ...STATUS, enabled: false } };
    expect(connectSummary(open)).toContain('not enforced');
  });
});
