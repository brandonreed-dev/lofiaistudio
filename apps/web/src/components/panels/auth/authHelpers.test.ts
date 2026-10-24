import { describe, expect, it } from 'vitest';
import { MIN_PASSWORD_LENGTH, type AuthStatus } from '@lofiaistudio/shared';
import { canRegister, credentialsProblem, effectiveMode, modeCopy } from './authHelpers';

const OPEN: AuthStatus = {
  enabled: false,
  hasUsers: false,
  registrationOpen: true,
  passwordMinLength: 8,
  passwordRequireMix: false,
};
const CLOSED: AuthStatus = {
  enabled: true,
  hasUsers: true,
  registrationOpen: false,
  passwordMinLength: 8,
  passwordRequireMix: false,
};

describe('canRegister', () => {
  it('is true only while the server says registration is open', () => {
    expect(canRegister(OPEN)).toBe(true);
    expect(canRegister(CLOSED)).toBe(false);
  });

  it('is false before the status has loaded, so no form is promised prematurely', () => {
    expect(canRegister(null)).toBe(false);
    expect(canRegister(undefined)).toBe(false);
  });
});

describe('effectiveMode', () => {
  it('keeps the requested mode while registration is open', () => {
    expect(effectiveMode('register', true)).toBe('register');
    expect(effectiveMode('login', true)).toBe('login');
  });

  it('falls back to sign-in when registration is closed', () => {
    expect(effectiveMode('register', false)).toBe('login');
    expect(effectiveMode('login', false)).toBe('login');
  });
});

describe('credentialsProblem', () => {
  const valid = { name: 'Ada Lovelace', email: 'ada@example.com', password: 'password123' };

  it('accepts well-formed credentials in both modes', () => {
    expect(credentialsProblem('login', valid)).toBeUndefined();
    expect(credentialsProblem('register', valid)).toBeUndefined();
  });

  it('requires a name only when registering', () => {
    expect(credentialsProblem('register', { ...valid, name: '   ' })).toMatch(/name is required/);
    expect(credentialsProblem('login', { ...valid, name: '' })).toBeUndefined();
  });

  it('rejects a malformed email', () => {
    expect(credentialsProblem('login', { ...valid, email: 'not-an-email' })).toMatch(/valid email/);
    expect(credentialsProblem('login', { ...valid, email: '' })).toMatch(/valid email/);
  });

  it('enforces the shared minimum password length', () => {
    expect(credentialsProblem('login', { ...valid, password: 'short' })).toMatch(
      new RegExp(`at least ${MIN_PASSWORD_LENGTH}`),
    );
    expect(credentialsProblem('login', { ...valid, password: 'x'.repeat(MIN_PASSWORD_LENGTH) })).toBeUndefined();
  });
});

describe('modeCopy', () => {
  it('says the first account turns sign-in on, because that is a side effect', () => {
    expect(modeCopy('register', false).subtitle).toMatch(/turns sign-in on/);
  });

  it('describes a later registration as adding an account', () => {
    expect(modeCopy('register', true).subtitle).toMatch(/another account/);
  });

  it('describes sign-in plainly', () => {
    expect(modeCopy('login', true).title).toBe('Sign in');
  });
});
