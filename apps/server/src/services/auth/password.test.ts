import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH } from './password.js';

describe('password hashing', () => {
  it('round-trips a password', () => {
    const stored = hashPassword('hunter2correcthorse');
    expect(stored.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('hunter2correcthorse', stored)).toBe(true);
  });

  it('salts each hash so equal passwords differ', () => {
    const a = hashPassword('samepassword');
    const b = hashPassword('samepassword');
    expect(a).not.toBe(b);
    expect(verifyPassword('samepassword', a)).toBe(true);
    expect(verifyPassword('samepassword', b)).toBe(true);
  });

  it('rejects the wrong password', () => {
    const stored = hashPassword('correct-password');
    expect(verifyPassword('wrong-password', stored)).toBe(false);
  });

  it('returns false for malformed stored values', () => {
    expect(verifyPassword('x', '')).toBe(false);
    expect(verifyPassword('x', 'not-a-hash')).toBe(false);
    expect(verifyPassword('x', 'scrypt$1$1$1$zz')).toBe(false);
  });

  it('throws when hashing an empty password', () => {
    expect(() => hashPassword('')).toThrow();
    expect(() => hashPassword('' as unknown as string)).toThrow();
  });

  it('exposes a sane minimum length constant', () => {
    expect(MIN_PASSWORD_LENGTH).toBeGreaterThanOrEqual(6);
  });
});
