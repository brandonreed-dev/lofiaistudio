import { existsSync, mkdtempSync, rmSync } from 'fs';
import { homedir, tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  KEY_FILE_NAME,
  DATABASE_FILE_NAME,
  dataDir,
  databaseDir,
  dbPath,
  defaultDataDir,
  defaultDatabaseDir,
  defaultModelsDir,
  encryptionKeyPath,
  ensureDir,
  isLocationOverridden,
  outputsDir,
} from './paths.js';

/**
 * `services/paths.ts` splits the on-disk locations in two:
 *
 *  - the **media root** (models/outputs/uploads/workflows) stays at
 *    `~/.lofiaistudio` by default, so existing installs do not move, and
 *  - the **database dir** (store + encryption key) defaults to the per-platform
 *    `env-paths` data dir, outside the home dotfolder.
 *
 * `LOFIAISTUDIO_CONFIG_DIR` remains the master override that pins *both* — the
 * test suite and the integration harness depend on that for full isolation.
 */
describe('services/paths', () => {
  const ENV_KEYS = ['LOFIAISTUDIO_CONFIG_DIR', 'LOFIAISTUDIO_DATA_DIR', 'LOFIAISTUDIO_DB_DIR'] as const;
  const original = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

  const clearEnv = () => {
    for (const key of ENV_KEYS) delete process.env[key];
  };

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const value = original[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  describe('defaults', () => {
    it('keeps media at ~/.lofiaistudio', () => {
      clearEnv();

      expect(dataDir()).toBe(join(homedir(), '.lofiaistudio'));
      expect(dataDir()).toBe(defaultDataDir());
      expect(outputsDir()).toBe(join(homedir(), '.lofiaistudio', 'outputs'));
      expect(defaultModelsDir('text')).toBe(join(homedir(), '.lofiaistudio', 'models', 'text'));
    });

    it('moves the store out of the home dotfolder via env-paths', () => {
      clearEnv();

      const database = databaseDir();

      expect(database).toBe(defaultDatabaseDir());
      expect(database.startsWith(join(homedir(), '.lofiaistudio'))).toBe(false);
      expect(database.toLowerCase()).toContain('lofi-ai-studio');
      expect(dbPath()).toBe(join(database, DATABASE_FILE_NAME));
      expect(encryptionKeyPath()).toBe(join(database, KEY_FILE_NAME));
    });

    it('never puts the store inside the media root by default', () => {
      clearEnv();
      expect(dbPath().startsWith(dataDir())).toBe(false);
    });
  });

  describe('overrides', () => {
    it('pins both roots with LOFIAISTUDIO_CONFIG_DIR', () => {
      clearEnv();
      const override = join(tmpdir(), 'lofiai-paths-master');
      process.env.LOFIAISTUDIO_CONFIG_DIR = override;

      expect(dataDir()).toBe(override);
      expect(databaseDir()).toBe(override);
      expect(dbPath()).toBe(join(override, DATABASE_FILE_NAME));
      expect(encryptionKeyPath()).toBe(join(override, KEY_FILE_NAME));
      expect(outputsDir()).toBe(join(override, 'outputs'));
      expect(isLocationOverridden()).toBe(true);
    });

    it('overrides only the media root with LOFIAISTUDIO_DATA_DIR', () => {
      clearEnv();
      const media = join(tmpdir(), 'lofiai-paths-media');
      process.env.LOFIAISTUDIO_DATA_DIR = media;

      expect(dataDir()).toBe(media);
      expect(outputsDir()).toBe(join(media, 'outputs'));
      // The store is untouched, so the migration still applies.
      expect(databaseDir()).toBe(defaultDatabaseDir());
      expect(isLocationOverridden()).toBe(false);
    });

    it('overrides only the store location with LOFIAISTUDIO_DB_DIR', () => {
      clearEnv();
      const store = join(tmpdir(), 'lofiai-paths-store');
      process.env.LOFIAISTUDIO_DB_DIR = store;

      expect(databaseDir()).toBe(store);
      expect(dbPath()).toBe(join(store, DATABASE_FILE_NAME));
      // Media stays at the historical default.
      expect(dataDir()).toBe(join(homedir(), '.lofiaistudio'));
      expect(isLocationOverridden()).toBe(true);
    });

    it('lets the specific override win over the master one', () => {
      process.env.LOFIAISTUDIO_CONFIG_DIR = join(tmpdir(), 'lofiai-paths-master');
      process.env.LOFIAISTUDIO_DATA_DIR = join(tmpdir(), 'lofiai-paths-media');
      process.env.LOFIAISTUDIO_DB_DIR = join(tmpdir(), 'lofiai-paths-store');

      expect(dataDir()).toBe(join(tmpdir(), 'lofiai-paths-media'));
      expect(databaseDir()).toBe(join(tmpdir(), 'lofiai-paths-store'));
    });

    it('ignores empty or whitespace-only overrides', () => {
      clearEnv();
      process.env.LOFIAISTUDIO_DATA_DIR = '   ';
      process.env.LOFIAISTUDIO_DB_DIR = '';

      expect(dataDir()).toBe(join(homedir(), '.lofiaistudio'));
      expect(databaseDir()).toBe(defaultDatabaseDir());
      expect(isLocationOverridden()).toBe(false);
    });
  });

  it('re-reads the env vars on every call (lazy resolution)', () => {
    clearEnv();
    process.env.LOFIAISTUDIO_DATA_DIR = join(tmpdir(), 'lofiai-paths-first');
    expect(dataDir()).toBe(join(tmpdir(), 'lofiai-paths-first'));

    process.env.LOFIAISTUDIO_DATA_DIR = join(tmpdir(), 'lofiai-paths-second');
    expect(dataDir()).toBe(join(tmpdir(), 'lofiai-paths-second'));
  });

  it('ensureDir creates missing directories recursively and is idempotent', () => {
    const root = mkdtempSync(join(tmpdir(), 'lofiai-paths-'));
    const nested = join(root, 'nested', 'deeper');

    expect(existsSync(nested)).toBe(false);
    expect(ensureDir(nested)).toBe(nested);
    expect(existsSync(nested)).toBe(true);
    expect(ensureDir(nested)).toBe(nested);

    rmSync(root, { recursive: true, force: true });
  });
});
