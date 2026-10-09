import { createHash, randomBytes } from 'crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { dirname } from 'path';
import { encryptionKeyPath, ensureDir } from './paths.js';

/**
 * Where the AES-256-GCM data-encryption key (DEK) comes from.
 *
 * The Studio has to work on three very different machines, so the key is
 * resolved through a provider chain instead of a single hardcoded constant:
 *
 *  1. `EnvKeyProvider`      — `CLOUD_ENCRYPTION_KEY` (Docker / hosted / CI).
 *  2. `KeychainKeyProvider` — the OS credential store via `@napi-rs/keyring`
 *                             (macOS Keychain, Windows Credential Manager,
 *                             Linux Secret Service).
 *  3. `FileKeyProvider`     — a random key in a `0600` file under the config dir
 *                             (headless Linux, no keychain, locked store).
 *
 * The first provider that can supply a key wins; providers that cannot are
 * skipped. A provider that *has* a key but finds it corrupt throws a hard error
 * rather than deriving a different key (which would silently make every stored
 * secret undecryptable).
 */

/** Every key is 32 raw bytes (AES-256). */
export const KEY_BYTES = 32;

/** Env var holding the operator-supplied key/passphrase. */
export const ENV_KEY_NAME = 'CLOUD_ENCRYPTION_KEY';

/** File name of the generated key inside the config dir. */
export const KEY_FILE_NAME = 'encryption.key';

/**
 * Raised by a provider that cannot supply a key on this machine. The chain
 * treats it as "try the next provider"; any other error is fatal.
 */
export class KeyProviderUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KeyProviderUnavailableError';
  }
}

export interface KeyProvider {
  /** Stable identifier, used in logs/diagnostics. */
  readonly name: string;
  /** The 32-byte key, creating it when the provider owns a store. */
  getKey(): Buffer;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Decode a stored key, refusing anything that is not exactly 32 bytes. */
function decodeKey(encoded: string, source: string): Buffer {
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== KEY_BYTES) {
    throw new Error(`Encryption key from ${source} is not ${KEY_BYTES} bytes (got ${key.length}).`);
  }
  return key;
}

/**
 * Key from `CLOUD_ENCRYPTION_KEY`. A passphrase is stretched with SHA-256: this
 * is an operator/server secret rather than a user password, so a fast KDF is
 * appropriate (the keychain and file providers supply full-entropy keys).
 */
export class EnvKeyProvider implements KeyProvider {
  readonly name = 'env';

  constructor(private readonly variable: string = ENV_KEY_NAME) {}

  getKey(): Buffer {
    const secret = process.env[this.variable]?.trim();
    if (!secret) {
      throw new KeyProviderUnavailableError(`${this.variable} is not set`);
    }
    return createHash('sha256').update(secret).digest();
  }
}

/** Minimal shape of a `@napi-rs/keyring` `Entry` (keeps the native type out of our surface). */
export interface KeyringEntry {
  getPassword(): string | null;
  setPassword(password: string): void;
}

export type KeyringEntryConstructor = new (
  service: string,
  account: string,
  options?: unknown,
) => KeyringEntry;

/** Service/account names the DEK is filed under in the OS credential store. */
export const KEYRING_SERVICE = 'lofiaistudio';
export const KEYRING_ACCOUNT = 'cloud-encryption-key';

/**
 * Lazy CommonJS load.
 *
 * `@napi-rs/keyring` is a native addon published as per-platform *optional*
 * dependencies, so a static import would make the whole server fail to boot on
 * a platform without a prebuilt binary. Requiring it on demand (the package
 * ships a CJS entry) lets the chain fall through to the file provider instead.
 */
function loadKeyringEntry(): KeyringEntryConstructor {
  const require = createRequire(import.meta.url);
  const mod = require('@napi-rs/keyring') as { Entry?: unknown };
  if (typeof mod?.Entry !== 'function') {
    throw new KeyProviderUnavailableError('@napi-rs/keyring does not export Entry');
  }
  return mod.Entry as KeyringEntryConstructor;
}

/**
 * Key stored in the OS credential store (macOS Keychain, Windows Credential
 * Manager, Linux Secret Service).
 *
 * On Linux the store is pinned to `secret-service` on purpose: the library's
 * default auto-fallback is the kernel keyutils store, which is *in-memory* and
 * does not survive a reboot — using it would silently make every stored key
 * undecryptable after a restart. Pinning means an unavailable Secret Service
 * throws, and the chain falls through to the file provider.
 */
export class KeychainKeyProvider implements KeyProvider {
  readonly name = 'keychain';
  private cached?: Buffer;

  constructor(private readonly loadEntry: () => KeyringEntryConstructor = loadKeyringEntry) {}

  getKey(): Buffer {
    if (this.cached) return this.cached;

    const entry = this.openEntry();
    const existing = this.readPassword(entry);

    if (existing) {
      // Decoding happens *outside* the availability handling on purpose: a
      // corrupt stored value must be a hard error rather than a silent
      // fall-through to the file provider, which would generate a new key and
      // orphan every secret already encrypted with the old one.
      this.cached = decodeKey(existing, 'OS keychain');
      return this.cached;
    }

    const key = randomBytes(KEY_BYTES);
    this.writePassword(entry, key);
    this.cached = key;
    return key;
  }

  private openEntry(): KeyringEntry {
    try {
      const Entry = this.loadEntry();
      // Linux is pinned to Secret Service: the library's default fallback is
      // the kernel keyutils store, which is in-memory and does not survive a
      // reboot.
      return new Entry(KEYRING_SERVICE, KEYRING_ACCOUNT, { linux: { store: 'secret-service' } });
    } catch (error) {
      if (error instanceof KeyProviderUnavailableError) throw error;
      throw new KeyProviderUnavailableError(`OS keychain unavailable: ${messageOf(error)}`);
    }
  }

  private readPassword(entry: KeyringEntry): string | null {
    try {
      return entry.getPassword();
    } catch (error) {
      throw new KeyProviderUnavailableError(`Could not read from the OS keychain: ${messageOf(error)}`);
    }
  }

  private writePassword(entry: KeyringEntry, key: Buffer): void {
    try {
      entry.setPassword(key.toString('base64'));
    } catch (error) {
      throw new KeyProviderUnavailableError(`Could not write to the OS keychain: ${messageOf(error)}`);
    }
  }
}

/**
 * Key in a `0600` file beside the store. This is the fallback that always works,
 * including on headless Linux and inside containers without a keychain. It sits
 * next to the store on purpose: the key decrypts what is *in* the store, so the
 * two must travel together.
 */
export class FileKeyProvider implements KeyProvider {
  readonly name = 'file';

  constructor(private readonly filePath: string = encryptionKeyPath()) {}

  getKey(): Buffer {
    if (existsSync(this.filePath)) {
      const raw = readFileSync(this.filePath, 'utf-8').trim();
      if (!raw) {
        throw new Error(`Encryption key file is empty: ${this.filePath}`);
      }
      return decodeKey(raw, `key file ${this.filePath}`);
    }

    const key = randomBytes(KEY_BYTES);
    ensureDir(dirname(this.filePath));
    writeFileSync(this.filePath, key.toString('base64'), { mode: 0o600 });
    try {
      // Windows ignores POSIX mode bits, so this is best-effort there.
      chmodSync(this.filePath, 0o600);
    } catch {
      /* Filesystem does not support POSIX permissions. */
    }
    return key;
  }
}

/**
 * Pick the first provider that can supply a key. `Unavailable` providers are
 * skipped; any other failure is fatal (a corrupt key must not be papered over).
 */
export function selectKeyProvider(providers: KeyProvider[]): KeyProvider {
  for (const provider of providers) {
    try {
      provider.getKey();
      return provider;
    } catch (error) {
      if (error instanceof KeyProviderUnavailableError) continue;
      throw error;
    }
  }
  throw new Error(
    `No encryption key provider is available (tried: ${providers.map((p) => p.name).join(', ')}).`,
  );
}

let cachedProvider: KeyProvider | null = null;

/** The process-wide provider: env override -> OS keychain -> `0600` file. */
export function getKeyProvider(): KeyProvider {
  if (!cachedProvider) {
    cachedProvider = selectKeyProvider([
      new EnvKeyProvider(),
      new KeychainKeyProvider(),
      new FileKeyProvider(),
    ]);
  }
  return cachedProvider;
}

/** Test seam: forget the memoized provider. */
export function resetKeyProvider(): void {
  cachedProvider = null;
}
