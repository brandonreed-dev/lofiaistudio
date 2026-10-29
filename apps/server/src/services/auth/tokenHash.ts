import { createHash } from 'crypto';

/**
 * SHA-256 of a raw credential.
 *
 * Its own module because three credential types now store hashes rather than secrets — sessions,
 * personal API tokens and password-reset codes — and importing it from `sessions.js` meant a test
 * that stubbed the session module also stubbed the hash function out from under the other two.
 * Hashing is not a session concern; it is what any credential at rest is reduced to.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
