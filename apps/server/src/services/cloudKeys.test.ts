import { createCipheriv, createHash, randomBytes } from 'crypto';
import { describe, expect, it } from 'vitest';
import { legacyEncryptSecret } from '../test-utils/legacyCipher.js';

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
 *     `legacyEncryptSecret` in `test-utils/` is a faithful copy of the old
 *     algorithm; if the migration contract ever breaks, that test fails.
 */

const TEST_KEY = 'unit-test-encryption-key';

// The module captures CLOUD_ENCRYPTION_KEY at import time, so set it first.
process.env.CLOUD_ENCRYPTION_KEY = TEST_KEY;

const { encrypt, decrypt, isLegacyCiphertext, migrateCiphertext } = await import('./cloudKeys.js');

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
    const legacyValue = legacyEncryptSecret('sk-legacy-value', TEST_KEY);

    // Sanity-check the fixture really is the old format: base64 of `hexIv:base64`.
    expect(Buffer.from(legacyValue, 'base64').toString()).toMatch(/^[0-9a-f]{32}:/);

    expect(decrypt(legacyValue)).toBe('sk-legacy-value');
  });

  describe('AES-256-GCM format (enc:v1)', () => {
    it('writes the versioned enc:v1: format', () => {
      const encoded = encrypt('sk-versioned');
      expect(encoded.startsWith('enc:v1:')).toBe(true);
      expect(encoded.slice('enc:v1:'.length).split('.')).toHaveLength(3);
    });

    it('detects tampering via the GCM auth tag', () => {
      const encoded = encrypt('sk-tamper');
      const body = encoded.slice('enc:v1:'.length);
      const [iv, tag, data] = body.split('.');
      const flipped = `${data.startsWith('A') ? 'B' : 'A'}${data.slice(1)}`;

      expect(decrypt(`enc:v1:${iv}.${tag}.${flipped}`)).toBe('');
    });

    it('refuses a payload encrypted under a different key', () => {
      const otherKey = createHash('sha256').update('a-different-key').digest();
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', otherKey, iv);
      const ciphertext = Buffer.concat([cipher.update('sk-other-key', 'utf8'), cipher.final()]);
      const payload = `enc:v1:${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${ciphertext.toString('base64')}`;

      expect(decrypt(payload)).toBe('');
    });

    it('treats a truncated v1 payload as unreadable rather than throwing', () => {
      expect(decrypt('enc:v1:')).toBe('');
      expect(decrypt('enc:v1:onlyiv')).toBe('');
      expect(decrypt('enc:v1:iv.tag')).toBe('');
    });
  });

  describe('legacy detection and migration', () => {
    it('classifies which values still need migrating', () => {
      expect(isLegacyCiphertext(legacyEncryptSecret('sk-old', TEST_KEY))).toBe(true);
      expect(isLegacyCiphertext(encrypt('sk-new'))).toBe(false);
      expect(isLegacyCiphertext('')).toBe(false);
    });

    it('re-encrypts a legacy value into the versioned format', () => {
      const migrated = migrateCiphertext(legacyEncryptSecret('sk-migrate-me', TEST_KEY));

      expect(migrated.startsWith('enc:v1:')).toBe(true);
      expect(decrypt(migrated)).toBe('sk-migrate-me');
    });

    it('leaves an already-versioned value untouched (idempotent)', () => {
      const modern = encrypt('sk-modern');
      expect(migrateCiphertext(modern)).toBe(modern);
    });

    it('never destroys a value it cannot read', () => {
      expect(migrateCiphertext('not-a-valid-value')).toBe('not-a-valid-value');
      expect(migrateCiphertext('')).toBe('');
    });
  });
});
