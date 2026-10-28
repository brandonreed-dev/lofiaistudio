import { describe, expect, it } from 'vitest';
import { MIN_PASSWORD_LENGTH, emailProblem, passwordMixProblem, passwordProblem } from './authPolicy.js';
import { DEFAULT_SECURITY_POLICY } from './securityPolicy.js';
import type { SecurityPolicy } from './types/security.js';

const STRICT: SecurityPolicy = { ...DEFAULT_SECURITY_POLICY, passwordMinLength: 12, passwordRequireMix: true };

describe('MIN_PASSWORD_LENGTH', () => {
  it('is the policy default, so a caller with no policy still agrees with the server', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(DEFAULT_SECURITY_POLICY.passwordMinLength);
  });
});

describe('passwordProblem', () => {
  it('requires a non-empty password', () => {
    expect(passwordProblem('')).toBe('A password is required');
    expect(passwordProblem(undefined)).toBe('A password is required');
    expect(passwordProblem(42)).toBe('A password is required');
  });

  it('names the effective minimum, not a hard-coded one', () => {
    expect(passwordProblem('short', STRICT)).toBe('Password must be at least 12 characters');
    expect(passwordProblem('short', DEFAULT_SECURITY_POLICY)).toBe('Password must be at least 8 characters');
  });

  it('accepts a password that meets the default policy', () => {
    // Every existing install's password must keep working: the default policy
    // has no mix rule, so letters-and-digits is enough.
    expect(passwordProblem('password123')).toBeUndefined();
  });

  it('applies the mix rule only when the policy asks for it', () => {
    // 12 characters, so the length rule is satisfied and the mix rule is what
    // refuses it.
    expect(passwordProblem('password1234', STRICT)).toBe('Password must include a letter, a number and a symbol');
    expect(passwordProblem('Password123!', STRICT)).toBeUndefined();
  });
});

describe('emailProblem', () => {
  it('requires a non-empty string', () => {
    expect(emailProblem(undefined)).toBe('A valid email address is required');
    expect(emailProblem(42)).toBe('A valid email address is required');
    expect(emailProblem('')).toBe('A valid email address is required');
    expect(emailProblem('   ')).toBe('A valid email address is required');
  });

  it('accepts an address with a local part, a domain and a dot', () => {
    expect(emailProblem('brandon@example.com')).toBeUndefined();
    // The form trims before validating, so a pasted address with padding is accepted.
    expect(emailProblem('  brandon@example.com  ')).toBeUndefined();
    expect(emailProblem('first.last+tag@mail.example.co.uk')).toBeUndefined();
  });

  it('refuses a shape the sign-in form could never use', () => {
    expect(emailProblem('brandon')).toMatch(/valid email/);
    expect(emailProblem('brandon@example')).toMatch(/valid email/);
    expect(emailProblem('@example.com')).toMatch(/valid email/);
    expect(emailProblem('brandon@.com')).toMatch(/valid email/);
    expect(emailProblem('brand on@example.com')).toMatch(/valid email/);
    expect(emailProblem('two@at@example.com')).toMatch(/valid email/);
  });
});

describe('passwordMixProblem', () => {
  it('is satisfied by any password when the mix is not required', () => {
    expect(passwordMixProblem('aaaaaaaa')).toBeUndefined();
  });

  it('needs a letter, a number and a symbol', () => {
    expect(passwordMixProblem('abcdefgh', STRICT)).toMatch(/letter, a number and a symbol/);
    expect(passwordMixProblem('12345678', STRICT)).toMatch(/letter, a number and a symbol/);
    expect(passwordMixProblem('abcdefg1', STRICT)).toMatch(/letter, a number and a symbol/);
    expect(passwordMixProblem('abcdefg!', STRICT)).toMatch(/letter, a number and a symbol/);
    expect(passwordMixProblem('abcdef1!', STRICT)).toBeUndefined();
  });
});
