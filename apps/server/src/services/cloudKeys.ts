import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { getKeyProvider } from './keyProvider.js';

/**
 * Encryption at rest for stored cloud-provider credentials.
 *
 * **Format** — `enc:v1:<iv>.<authTag>.<ciphertext>`, each part base64:
 * AES-256-GCM with a 12-byte nonce, keyed by `KeyProvider`
 * (env override -> OS keychain -> `0600` file). The explicit version prefix
 * means the format can be migrated again later without guessing.
 *
 * **Legacy values** — anything *without* the `enc:v1:` prefix was written by the
 * original XOR-obfuscation scheme, which derived its keystream solely from
 * `CLOUD_ENCRYPTION_KEY` and ignored the IV it stored. Those remain readable so
 * existing installs keep working; `migrateCiphertext()` upgrades them in place
 * (the cloud-provider registry does this on first use).
 *
 * Extracted from `routes/api/cloudProviders.ts` so the WS server and other
 * services can build a cloud adapter registry without importing a route module.
 */

/** Version prefix for the current (AES-256-GCM) format. */
const V1_PREFIX = 'enc:v1:';

/** GCM nonce length; 12 bytes is the recommended size. */
const IV_BYTES = 12;

/** The historical hardcoded default, still required to read legacy values. */
const LEGACY_DEFAULT_KEY = 'lofiaistudio-default-key-change-in-production';

/**
 * The data-encryption key, resolved lazily (not at import time) so a caller
 * that sets `CLOUD_ENCRYPTION_KEY` before first use still gets that key.
 */
function dataKey(): Buffer {
  return getKeyProvider().getKey();
}

/** Encrypt a secret into the versioned `enc:v1:` format. */
export function encrypt(text: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', dataKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${V1_PREFIX}${iv.toString('base64')}.${tag.toString('base64')}.${ciphertext.toString('base64')}`;
}

/**
 * Decrypt a stored secret. Returns `''` for malformed input, for a value
 * encrypted under a different key, and for tampered ciphertext (the GCM auth
 * tag fails) — callers treat an empty key as "not configured".
 */
export function decrypt(encoded: string): string {
  if (!encoded) return '';
  if (encoded.startsWith(V1_PREFIX)) return decryptV1(encoded.slice(V1_PREFIX.length));
  return decryptLegacy(encoded);
}

/** True when `value` predates the versioned AES-256-GCM format. */
export function isLegacyCiphertext(value: string): boolean {
  return Boolean(value) && !value.startsWith(V1_PREFIX);
}

/**
 * Re-encrypt a stored value when it is still in the legacy format; otherwise
 * return it unchanged. Returns the original when a legacy value cannot be read
 * (e.g. it was written under a different key), so nothing is ever destroyed.
 */
export function migrateCiphertext(value: string): string {
  if (!isLegacyCiphertext(value)) return value;
  const plaintext = decryptLegacy(value);
  if (!plaintext) return value;
  return encrypt(plaintext);
}

function decryptV1(payload: string): string {
  try {
    const [ivB64, tagB64, dataB64] = payload.split('.');
    if (!ivB64 || !tagB64 || dataB64 === undefined) return '';
    const decipher = createDecipheriv('aes-256-gcm', dataKey(), Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    // Wrong key, tampered ciphertext, or a GCM auth-tag mismatch.
    return '';
  }
}

/** Read a value written by the pre-refactor XOR scheme. */
function decryptLegacy(encoded: string): string {
  try {
    const decoded = Buffer.from(encoded, 'base64').toString();
    const [ivHex, encryptedB64] = decoded.split(':');
    if (!ivHex || !encryptedB64) return '';
    const keystream = legacyKeystream();
    const encrypted = Buffer.from(encryptedB64, 'base64').toString();
    let result = '';
    for (let i = 0; i < encrypted.length; i++) {
      result += String.fromCharCode(encrypted.charCodeAt(i) ^ keystream.charCodeAt(i % keystream.length));
    }
    return result;
  } catch {
    return '';
  }
}

/** The legacy scheme's keystream: sha256 hex of the env key or its old default. */
function legacyKeystream(): string {
  const key = process.env.CLOUD_ENCRYPTION_KEY || LEGACY_DEFAULT_KEY;
  return createHash('sha256').update(key).digest().toString('hex');
}
