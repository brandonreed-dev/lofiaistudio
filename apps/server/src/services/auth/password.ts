import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';

/**
 * Local password hashing (wallet-style, no external deps) using Node's
 * built-in scrypt. Stored format:
 *
 *   scrypt$N$r$p$saltHex$hashHex
 *
 * scrypt parameters follow the libsodium "interactive" profile (N=2^15,
 * r=8, p=1); these are deliberately modest so login stays snappy on local
 * hardware while still being computationally expensive to brute-force.
 */

const PREFIX = 'scrypt';
// N=2^14 with r=8 keeps memory usage at 128*N*r = 16 MiB, under Node's
// default scrypt maxmem (32 MiB) while remaining expensive to brute-force.
const N = 16384; // 2^14
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

export function hashPassword(password: string): string {
  if (!password || typeof password !== 'string') {
    throw new Error('A non-empty password is required');
  }
  const salt = randomBytes(SALT_BYTES);
  const hash = scryptSync(password, salt, KEY_LENGTH, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return [PREFIX, N, R, P, salt.toString('hex'), hash.toString('hex')].join('$');
}

/** Constant-ish-time verification of a password against a stored hash. */
export function verifyPassword(password: string, stored: string): boolean {
  try {
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== PREFIX) return false;
    const [, n, r, p, saltHex, hashHex] = parts as [string, string, string, string, string, string];
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    const actual = scryptSync(password, salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: 64 * 1024 * 1024,
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Minimum-length guard used by register / password-change handlers. */
export { MIN_PASSWORD_LENGTH } from '@lofiaistudio/shared';
