import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KEY_FILE_NAME, DATABASE_FILE_NAME, LEGACY_STORE_FILE_NAME } from './paths.js';
import { migrateLegacyStore } from './storeMigration.js';

/**
 * `migrateLegacyStore` relocates the store (and its encryption key) out of
 * `~/.lofiaistudio` into the env-paths data dir. It must be safe on every boot:
 * never overwrite a newer file, never delete the originals, never run when the
 * location was explicitly configured, and never touch multi-GB media.
 *
 * Source and target are injected so the tests never read the real home dir.
 */
describe('services/storeMigration', () => {
  let root: string;
  let sourceDir: string;
  let targetDir: string;
  const silent = () => {};

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'lofiai-store-migration-'));
    sourceDir = join(root, 'legacy');
    targetDir = join(root, 'new');
    mkdirSync(sourceDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('copies the store and its key to the new location', () => {
    writeFileSync(join(sourceDir, LEGACY_STORE_FILE_NAME), '{"agents":[]}', 'utf-8');
    writeFileSync(join(sourceDir, KEY_FILE_NAME), 'a2V5', 'utf-8');

    const result = migrateLegacyStore({ sourceDir, targetDir, overridden: false, log: silent });

    expect(result.migrated).toBe(true);
    expect(result.files.sort()).toEqual([KEY_FILE_NAME, LEGACY_STORE_FILE_NAME].sort());
    expect(readFileSync(join(targetDir, LEGACY_STORE_FILE_NAME), 'utf-8')).toBe('{"agents":[]}');
    expect(readFileSync(join(targetDir, KEY_FILE_NAME), 'utf-8')).toBe('a2V5');
  });

  it('leaves the originals in place', () => {
    writeFileSync(join(sourceDir, LEGACY_STORE_FILE_NAME), '{"agents":[]}', 'utf-8');

    migrateLegacyStore({ sourceDir, targetDir, overridden: false, log: silent });

    expect(existsSync(join(sourceDir, LEGACY_STORE_FILE_NAME))).toBe(true);
  });

  it('leaves no staging files behind', () => {
    writeFileSync(join(sourceDir, LEGACY_STORE_FILE_NAME), '{"agents":[]}', 'utf-8');

    migrateLegacyStore({ sourceDir, targetDir, overridden: false, log: silent });

    expect(existsSync(join(targetDir, `${LEGACY_STORE_FILE_NAME}.migrating`))).toBe(false);
  });

  it('does not touch media directories (models/outputs stay put)', () => {
    writeFileSync(join(sourceDir, LEGACY_STORE_FILE_NAME), '{}', 'utf-8');
    mkdirSync(join(sourceDir, 'models', 'text'), { recursive: true });
    writeFileSync(join(sourceDir, 'models', 'text', 'big.gguf'), 'weights', 'utf-8');
    mkdirSync(join(sourceDir, 'outputs'), { recursive: true });

    migrateLegacyStore({ sourceDir, targetDir, overridden: false, log: silent });

    expect(existsSync(join(targetDir, 'models'))).toBe(false);
    expect(existsSync(join(targetDir, 'outputs'))).toBe(false);
    // ...and the originals are untouched.
    expect(existsSync(join(sourceDir, 'models', 'text', 'big.gguf'))).toBe(true);
  });

  it('is idempotent — a second run copies nothing', () => {
    writeFileSync(join(sourceDir, LEGACY_STORE_FILE_NAME), '{}', 'utf-8');

    expect(migrateLegacyStore({ sourceDir, targetDir, overridden: false, log: silent }).migrated).toBe(true);
    const second = migrateLegacyStore({ sourceDir, targetDir, overridden: false, log: silent });

    expect(second.migrated).toBe(false);
    expect(second.skippedReason).toMatch(/nothing to move/);
  });

  it('never overwrites a file that already exists at the new location', () => {
    writeFileSync(join(sourceDir, LEGACY_STORE_FILE_NAME), '{"old":true}', 'utf-8');
    mkdirSync(targetDir, { recursive: true });
    writeFileSync(join(targetDir, LEGACY_STORE_FILE_NAME), '{"new":true}', 'utf-8');

    const result = migrateLegacyStore({ sourceDir, targetDir, overridden: false, log: silent });

    expect(result.migrated).toBe(false);
    expect(readFileSync(join(targetDir, LEGACY_STORE_FILE_NAME), 'utf-8')).toBe('{"new":true}');
  });

  it('still copies a missing key when the store is already migrated', () => {
    writeFileSync(join(sourceDir, KEY_FILE_NAME), 'legacy-key', 'utf-8');
    mkdirSync(targetDir, { recursive: true });
    writeFileSync(join(targetDir, LEGACY_STORE_FILE_NAME), '{"new":true}', 'utf-8');

    const result = migrateLegacyStore({ sourceDir, targetDir, overridden: false, log: silent });

    expect(result.migrated).toBe(true);
    expect(result.files).toEqual([KEY_FILE_NAME]);
    expect(readFileSync(join(targetDir, KEY_FILE_NAME), 'utf-8')).toBe('legacy-key');
  });

  it('skips entirely when the location was explicitly configured', () => {
    writeFileSync(join(sourceDir, LEGACY_STORE_FILE_NAME), '{}', 'utf-8');

    const result = migrateLegacyStore({ sourceDir, targetDir, overridden: true, log: silent });

    expect(result.migrated).toBe(false);
    expect(result.skippedReason).toMatch(/explicitly configured/);
    expect(existsSync(targetDir)).toBe(false);
  });

  it('skips when the store has already been migrated to SQLite', () => {
    writeFileSync(join(sourceDir, LEGACY_STORE_FILE_NAME), '{}', 'utf-8');
    mkdirSync(targetDir, { recursive: true });
    writeFileSync(join(targetDir, DATABASE_FILE_NAME), '', 'utf-8');

    const result = migrateLegacyStore({ sourceDir, targetDir, overridden: false, log: silent });

    expect(result.migrated).toBe(false);
    expect(result.skippedReason).toMatch(/already migrated to SQLite/);
    // The JSON is left where it is rather than copied again.
    expect(existsSync(join(targetDir, LEGACY_STORE_FILE_NAME))).toBe(false);
  });

  it('skips when source and target are the same directory', () => {
    writeFileSync(join(sourceDir, LEGACY_STORE_FILE_NAME), '{}', 'utf-8');

    const result = migrateLegacyStore({ sourceDir, targetDir: sourceDir, overridden: false, log: silent });

    expect(result.migrated).toBe(false);
    expect(result.skippedReason).toMatch(/same directory/);
  });

  it('skips when there is no legacy store', () => {
    const result = migrateLegacyStore({ sourceDir, targetDir, overridden: false, log: silent });

    expect(result.migrated).toBe(false);
    expect(result.skippedReason).toMatch(/nothing to move/);
  });

  it('fails loudly (without corrupting the target) when the copy cannot complete', () => {
    writeFileSync(join(sourceDir, LEGACY_STORE_FILE_NAME), '{}', 'utf-8');
    const fileAsDir = join(root, 'not-a-directory');
    writeFileSync(fileAsDir, 'x', 'utf-8');

    expect(() => migrateLegacyStore({ sourceDir, targetDir: fileAsDir, overridden: false, log: silent })).toThrow(
      /Could not migrate/,
    );
  });
});
