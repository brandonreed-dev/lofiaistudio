import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ENV_KEY_NAME,
  EnvKeyProvider,
  FileKeyProvider,
  KEY_BYTES,
  KeyProviderUnavailableError,
  KeychainKeyProvider,
  getKeyProvider,
  resetKeyProvider,
  selectKeyProvider,
  type KeyProvider,
  type KeyringEntry,
  type KeyringEntryConstructor,
} from './keyProvider.js';

/**
 * `services/keyProvider.ts` is the security-critical key chain. These tests use
 * injected fakes for the OS credential store so they never touch the real
 * Windows Credential Manager / Keychain — `loadEntry` is the seam.
 */

/** In-memory stand-in for `@napi-rs/keyring`'s `Entry`. */
class FakeEntry implements KeyringEntry {
  static store: { password: string | null } = { password: null };
  static writes: string[] = [];

  constructor(
    readonly service: string,
    readonly account: string,
    readonly options?: unknown,
  ) {}

  getPassword(): string | null {
    return FakeEntry.store.password;
  }

  setPassword(password: string): void {
    FakeEntry.store.password = password;
    FakeEntry.writes.push(password);
  }
}

/** An entry whose backing store is locked/unreadable. */
class LockedEntry implements KeyringEntry {
  constructor(_service: string, _account: string, _options?: unknown) {}
  getPassword(): string | null {
    throw new Error('store is locked');
  }
  setPassword(): void {
    throw new Error('store is locked');
  }
}

const loaderFor = (ctor: KeyringEntryConstructor) => () => ctor;

describe('services/keyProvider', () => {
  const originalEnvKey = process.env[ENV_KEY_NAME];

  beforeEach(() => {
    FakeEntry.store = { password: null };
    FakeEntry.writes = [];
  });

  afterEach(() => {
    if (originalEnvKey === undefined) delete process.env[ENV_KEY_NAME];
    else process.env[ENV_KEY_NAME] = originalEnvKey;
    resetKeyProvider();
  });

  describe('EnvKeyProvider', () => {
    it('is unavailable when the env var is not set', () => {
      delete process.env[ENV_KEY_NAME];
      expect(() => new EnvKeyProvider().getKey()).toThrow(KeyProviderUnavailableError);
    });

    it('is unavailable when the env var is blank', () => {
      process.env[ENV_KEY_NAME] = '   ';
      expect(() => new EnvKeyProvider().getKey()).toThrow(KeyProviderUnavailableError);
    });

    it('stretches the secret to a 32-byte key', () => {
      process.env[ENV_KEY_NAME] = 'a-server-side-secret';
      expect(new EnvKeyProvider().getKey()).toHaveLength(KEY_BYTES);
    });

    it('is deterministic per secret and differs across secrets', () => {
      process.env[ENV_KEY_NAME] = 'one';
      const one = new EnvKeyProvider().getKey();
      const again = new EnvKeyProvider().getKey();
      process.env[ENV_KEY_NAME] = 'two';
      const two = new EnvKeyProvider().getKey();

      expect(one.equals(again)).toBe(true);
      expect(one.equals(two)).toBe(false);
    });
  });

  describe('FileKeyProvider', () => {
    let root: string;

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'lofiai-keyprovider-'));
    });

    afterEach(() => {
      rmSync(root, { recursive: true, force: true });
    });

    it('creates a key file under the config dir and returns 32 bytes', () => {
      const keyPath = join(root, 'nested', 'encryption.key');
      expect(existsSync(keyPath)).toBe(false);

      const key = new FileKeyProvider(keyPath).getKey();

      expect(key).toHaveLength(KEY_BYTES);
      expect(existsSync(keyPath)).toBe(true);
      expect(readFileSync(keyPath, 'utf-8')).toBe(key.toString('base64'));
    });

    it('returns the persisted key on later calls (stable across restarts)', () => {
      const keyPath = join(root, 'encryption.key');
      const first = new FileKeyProvider(keyPath).getKey();
      const second = new FileKeyProvider(keyPath).getKey();
      expect(second.equals(first)).toBe(true);
    });

    it('treats a truncated key file as a hard error, not as unavailable', () => {
      const keyPath = join(root, 'encryption.key');
      writeFileSync(keyPath, Buffer.from('too-short').toString('base64'), 'utf-8');

      let thrown: unknown;
      try {
        new FileKeyProvider(keyPath).getKey();
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(Error);
      expect(thrown).not.toBeInstanceOf(KeyProviderUnavailableError);
      expect(String((thrown as Error).message)).toContain('32 bytes');
    });

    it('treats an empty key file as a hard error', () => {
      const keyPath = join(root, 'encryption.key');
      writeFileSync(keyPath, '   \n', 'utf-8');
      expect(() => new FileKeyProvider(keyPath).getKey()).toThrow(/empty/i);
    });
  });

  describe('KeychainKeyProvider', () => {
    it('is unavailable when the native module cannot be loaded', () => {
      const provider = new KeychainKeyProvider(() => {
        throw new Error('Cannot find module @napi-rs/keyring');
      });
      expect(() => provider.getKey()).toThrow(KeyProviderUnavailableError);
    });

    it('is unavailable when the credential store is locked', () => {
      const provider = new KeychainKeyProvider(loaderFor(LockedEntry));
      expect(() => provider.getKey()).toThrow(KeyProviderUnavailableError);
    });

    it('generates and stores a 32-byte key when the store is empty', () => {
      const provider = new KeychainKeyProvider(loaderFor(FakeEntry));

      const key = provider.getKey();

      expect(key).toHaveLength(KEY_BYTES);
      expect(FakeEntry.store.password).toBe(key.toString('base64'));
      expect(FakeEntry.writes).toEqual([key.toString('base64')]);
    });

    it('files the key under the Studio service/account names', () => {
      let seen: { service: string; account: string } | undefined;
      class CapturingEntry extends FakeEntry {
        constructor(service: string, account: string, options?: unknown) {
          super(service, account, options);
          seen = { service, account };
        }
      }

      new KeychainKeyProvider(loaderFor(CapturingEntry as unknown as KeyringEntryConstructor)).getKey();

      expect(seen).toEqual({ service: 'lofiaistudio', account: 'cloud-encryption-key' });
    });

    it('returns an existing key without rewriting it', () => {
      const existing = Buffer.alloc(KEY_BYTES, 9);
      FakeEntry.store.password = existing.toString('base64');

      const key = new KeychainKeyProvider(loaderFor(FakeEntry)).getKey();

      expect(key.equals(existing)).toBe(true);
      expect(FakeEntry.writes).toEqual([]);
    });

    it('treats a corrupt stored value as a hard error (never silently falls through)', () => {
      FakeEntry.store.password = Buffer.from('way-too-short').toString('base64');

      let thrown: unknown;
      try {
        new KeychainKeyProvider(loaderFor(FakeEntry)).getKey();
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(Error);
      expect(thrown).not.toBeInstanceOf(KeyProviderUnavailableError);
      expect(String((thrown as Error).message)).toContain('32 bytes');
    });
  });

  describe('selectKeyProvider', () => {
    const unavailable = (name: string): KeyProvider => ({
      name,
      getKey: () => {
        throw new KeyProviderUnavailableError(`${name} unavailable`);
      },
    });
    const usable = (name: string, key = Buffer.alloc(KEY_BYTES, 3)): KeyProvider => ({
      name,
      getKey: () => key,
    });

    it('skips unavailable providers and picks the first usable one', () => {
      expect(selectKeyProvider([unavailable('env'), unavailable('keychain'), usable('file')]).name).toBe('file');
    });

    it('prefers an earlier provider when it is usable', () => {
      expect(selectKeyProvider([usable('env'), usable('file')]).name).toBe('env');
    });

    it('throws when every provider is unavailable', () => {
      expect(() => selectKeyProvider([unavailable('env'), unavailable('keychain')])).toThrow(
        /No encryption key provider/,
      );
    });

    it('propagates a hard error instead of skipping that provider', () => {
      const broken: KeyProvider = {
        name: 'broken',
        getKey: () => {
          throw new Error('key file is corrupt');
        },
      };
      expect(() => selectKeyProvider([broken, usable('file')])).toThrow(/corrupt/);
    });
  });

  describe('getKeyProvider', () => {
    it('prefers the env provider when CLOUD_ENCRYPTION_KEY is set', () => {
      process.env[ENV_KEY_NAME] = 'operator-supplied-key';
      resetKeyProvider();
      expect(getKeyProvider().name).toBe('env');
    });

    it('memoizes the resolved provider', () => {
      process.env[ENV_KEY_NAME] = 'operator-supplied-key';
      resetKeyProvider();
      expect(getKeyProvider()).toBe(getKeyProvider());
    });
  });
});
