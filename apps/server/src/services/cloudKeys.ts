import { createHash, randomBytes } from 'crypto';

/**
 * API-key obfuscation at rest for stored cloud provider credentials.
 *
 * Extracted from `routes/api/cloudProviders.ts` so the WS server and other
 * services can build a cloud adapter registry without importing a route module.
 */
const ENCRYPTION_KEY = process.env.CLOUD_ENCRYPTION_KEY || 'lofiaistudio-default-key-change-in-production';

export function encrypt(text: string): string {
  const iv = randomBytes(16);
  const cipher = createHash('sha256').update(ENCRYPTION_KEY).digest();
  // Simple XOR-based obfuscation (not true encryption, but prevents plaintext in DB)
  const key = cipher.toString('hex');
  let result = '';
  for (let i = 0; i < text.length; i++) {
    result += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  }
  return Buffer.from(iv.toString('hex') + ':' + Buffer.from(result).toString('base64')).toString('base64');
}

export function decrypt(encoded: string): string {
  try {
    const decoded = Buffer.from(encoded, 'base64').toString();
    const [ivHex, encryptedB64] = decoded.split(':');
    if (!ivHex || !encryptedB64) return '';
    const cipher = createHash('sha256').update(ENCRYPTION_KEY).digest();
    const key = cipher.toString('hex');
    const encrypted = Buffer.from(encryptedB64, 'base64').toString();
    let result = '';
    for (let i = 0; i < encrypted.length; i++) {
      result += String.fromCharCode(encrypted.charCodeAt(i) ^ key.charCodeAt(i % key.length));
    }
    return result;
  } catch {
    return '';
  }
}
