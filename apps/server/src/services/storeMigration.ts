import { copyFileSync, existsSync, renameSync, statSync, unlinkSync } from 'fs';
import { join } from 'path';
import {
  DATABASE_FILE_NAME,
  KEY_FILE_NAME,
  LEGACY_STORE_FILE_NAME,
  databaseDir,
  defaultDataDir,
  ensureDir,
  isLocationOverridden,
} from './paths.js';
import { createLogger } from '../services/logger.js';

const logger = createLogger('store-migration');

/**
 * One-time relocation of the store out of `~/.lofiaistudio` into the
 * per-platform `env-paths` data directory (see `services/paths.ts`).
 *
 * Rules, in order:
 *  - **Never run when the location was explicitly configured.** An override
 *    means the caller (tests, the integration harness, Docker, a power user)
 *    already chose where the store lives; migrating would be surprising and, in
 *    the test case, would copy a real 30 MB store into every tmp dir.
 *  - **Never overwrite an existing target file.** A file already at the new
 *    location is authoritative; only missing files are brought across. This also
 *    makes the migration idempotent.
 *  - **Never delete the originals.** They are copied, not moved, so the change is
 *    always recoverable and a user can inspect both.
 *
 * The store file and its encryption key travel together: the key decrypts what
 * is *in* the store, so leaving it behind would orphan every stored API key.
 */

/** Files that belong to the store and therefore relocate with it. */
export const STORE_FILES = [LEGACY_STORE_FILE_NAME, KEY_FILE_NAME] as const;

export interface MigrationResult {
  /** True when at least one file was copied to the new location. */
  migrated: boolean;
  from: string;
  to: string;
  /** Names of the files actually copied. */
  files: string[];
  /** Why nothing was copied (useful for logs and tests). */
  skippedReason?: string;
}

export interface MigrateOptions {
  /** Defaults to `defaultDataDir()` (`~/.lofiaistudio`). */
  sourceDir?: string;
  /** Defaults to `databaseDir()` (the env-paths data dir). */
  targetDir?: string;
  /** Defaults to `isLocationOverridden()`. */
  overridden?: boolean;
  log?: (message: string) => void;
}

function safeUnlink(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    /* best effort */
  }
}

/**
 * Move the store to the configured location if it is not there yet.
 * Safe to call on every boot.
 */
export function migrateLegacyStore(options: MigrateOptions = {}): MigrationResult {
  const sourceDir = options.sourceDir ?? defaultDataDir();
  const targetDir = options.targetDir ?? databaseDir();
  const overridden = options.overridden ?? isLocationOverridden();
  const log = options.log ?? ((message: string) => logger.info(message));

  const base = { from: sourceDir, to: targetDir, files: [] as string[] };
  const skip = (skippedReason: string): MigrationResult => ({ ...base, migrated: false, skippedReason });

  if (overridden) return skip('store location was explicitly configured');
  if (sourceDir === targetDir) return skip('source and target are the same directory');

  // Once the SQLite store exists the JSON is historical. Without this the legacy
  // JSON would be re-copied from the old location on every start after the
  // one-time import archived it — a pointless 30 MB copy per boot.
  if (existsSync(join(targetDir, DATABASE_FILE_NAME))) {
    return skip('store already migrated to SQLite');
  }

  const pending = STORE_FILES.filter(
    (name) => existsSync(join(sourceDir, name)) && !existsSync(join(targetDir, name)),
  );
  if (pending.length === 0) {
    return skip('nothing to move (already migrated, or no legacy store)');
  }

  ensureDir(targetDir);

  const files: string[] = [];
  for (const name of pending) {
    const from = join(sourceDir, name);
    const staging = join(targetDir, `${name}.migrating`);

    // Copy to a staging name and rename into place: a crash mid-copy must not
    // leave a truncated file that the next boot mistakes for a real one.
    try {
      copyFileSync(from, staging);
      if (statSync(staging).size !== statSync(from).size) {
        throw new Error(`size mismatch after copy (${name})`);
      }
    } catch (error) {
      safeUnlink(staging);
      throw new Error(
        `Could not migrate ${name} from ${sourceDir} to ${targetDir}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    renameSync(staging, join(targetDir, name));
    files.push(name);
  }

  log(
    `Moved ${files.join(', ')} from ${sourceDir} to ${targetDir}. ` +
      'The originals were left in place and can be deleted once you are happy with the new location.',
  );

  return { ...base, migrated: true, files };
}
