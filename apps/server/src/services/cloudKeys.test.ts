import { createHash } from 'crypto';
import { describe, expect, it } from 'vitest';

/**
 * Characterization tests for the cloud-key cipher.
 *
 * `services/cloudKeys.ts` is replaced in Step 1 with AES-256-GCM via a
 * `KeyProvider`. These tests pin the two contracts Step 1 must keep:
 *
 *  1. `encrypt`/`decrypt` round-trip arbitrary strings, and `decrypt` is
 *     defensive (returns `''` rather than throwing on malformed input).
 *  2. **Legacy readability** — every value already stored on disk was written
 *     with the pre-refactor XOR scheme, so `decrypt` must keep reading that
 *     format (Step 1 re-encrypts on read to the versioned `enc:v1:` format).
 *     `legacyEncrypt` below is a faithful copy of the old algorithm; if the
 *     migration contract ever breaks, the last test in this file fails.
 */

const TEST_KEY = 'unit-test-encryption-key';

// The module captures CLOUD_ENCRYPTION_KEY at import time, so set it first.
process.env.CLOUD_ENCRYPTION_KEY = TEST_KEY;

const { encrypt, decrypt } = await import('./cloudKeys.js');

/** Faithful reimplementation of the pre-Step-1 XOR obfuscation scheme. */
function legacyEncrypt(text: string, key: string): string {
  const iv = Buffer.alloc(16, 7); // any 16 bytes; the old scheme never used it
  const keystream = createHash('sha256').update(key).digest().toString('hex');
  let result = '';
  for (let i = 0; i < text.length; i++) {
    result += String.fromCharCode(text.charCodeAt(i) ^ keystream.charCodeAt(i % keystream.length));
  }
  return Buffer.from(`${iv.toString('hex')}:${Buffer.from(result).toString('base64')}`).toString('base64');
}

describe('cloudKeys', () => {
  it('round-trips a secret', () => {
    const secret = 'sk-proj-abcdef1234567890';
    expect(decrypt(encrypt(secret))).toBe(secret);
  });

  it('never leaves the plaintext visible in the stored value', () => {
    const secret = 'sk-plaintext-should-not-appear';
    const encoded = encrypt(secret);
    expect(encoded).not.toContain(secret);
    expect(encoded).not.toContain(Buffer.from(secret).toString('base64'));
  });

  it('produces a different ciphertext each time (fresh IV) that still decrypts', () => {
    const secret = 'sk-same-input';
    const first = encrypt(secret);
    const second = encrypt(secret);
    expect(first).not.toBe(second);
    expect(decrypt(first)).toBe(secret);
    expect(decrypt(second)).toBe(secret);
  });

  it('round-trips the empty string without throwing', () => {
    expect(decrypt(encrypt(''))).toBe('');
  });

  it('is defensive: malformed input decrypts to an empty string', () => {
    expect(decrypt('')).toBe('');
    expect(decrypt('not-base64!!')).toBe('');
    expect(decrypt(Buffer.from('no-separator-here').toString('base64'))).toBe('');
    expect(decrypt(Buffer.from('onlyiv:').toString('base64'))).toBe('');
  });

  it('still reads values written by the legacy XOR scheme (migration contract)', () => {
    const legacyValue = legacyEncrypt('sk-legacy-value', TEST_KEY);

    // Sanity-check the fixture really is the old format: base64 of `hexIv:base64`.
    expect(Buffer.from(legacyValue, 'base64').toString()).toMatch(/^[0-9a-f]{32}:/);

    expect(decrypt(legacyValue)).toBe('sk-legacy-value');
  });
});
