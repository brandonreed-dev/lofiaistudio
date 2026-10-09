import { createHash } from 'crypto';

/**
 * Test-only helper: write a secret the way the pre-Step-1 code did.
 *
 * `services/cloudKeys.ts` used to XOR the plaintext against a keystream derived
 * solely from `CLOUD_ENCRYPTION_KEY`, storing an unused 16-byte IV alongside the
 * payload as `base64(hexIv + ':' + base64(xorBytes))`. Keeping one faithful copy
 * of that algorithm here lets tests build realistic legacy fixtures for the
 * migration path without reimplementing the scheme per file.
 *
 * The `iv` bytes are arbitrary: the old implementation never used them.
 */
export function legacyEncryptSecret(text: string, key: string): string {
  const iv = Buffer.alloc(16, 7);
  const keystream = createHash('sha256').update(key).digest().toString('hex');
  let result = '';
  for (let i = 0; i < text.length; i++) {
    result += String.fromCharCode(text.charCodeAt(i) ^ keystream.charCodeAt(i % keystream.length));
  }
  return Buffer.from(`${iv.toString('hex')}:${Buffer.from(result).toString('base64')}`).toString('base64');
}
