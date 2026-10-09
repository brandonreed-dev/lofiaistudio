import envPaths from 'env-paths';
import { existsSync, mkdirSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

/**
 * Single source of truth for every on-disk location.
 *
 * Two *separate* roots, because they have different lifecycles:
 *
 *  1. **Media root** (`dataDir()`) — models, outputs, uploads, workflows.
 *     Defaults to `~/.lofiaistudio`, exactly where existing installs keep them,
 *     so nothing moves for current users. It can be huge (multi-GB weights), so
 *     it is user-configurable and deliberately kept out of the store's backups.
 *
 *  2. **Database dir** (`databaseDir()`) — the store file and its encryption
 *     key. Defaults to the per-platform `env-paths` *data* directory
 *     (`%LOCALAPPDATA%\lofi-ai-studio\Data` on Windows,
 *     `~/.local/share/lofi-ai-studio` on Linux, `~/Library/Application Support`
 *     on macOS), i.e. **outside** the home dotfolder. The store is small,
 *     changes constantly, and is the thing worth backing up on its own — see
 *     `services/storeMigration.ts` for the one-time relocation.
 *
 * Resolution is **lazy** (functions, not constants) so a caller that sets an env
 * var after import still resolves correctly.
 *
 * Precedence, per root:
 *   media:    `LOFIAISTUDIO_DATA_DIR`    -> `LOFIAISTUDIO_CONFIG_DIR` -> `~/.lofiaistudio`
 *   database: `LOFIAISTUDIO_DB_DIR`      -> `LOFIAISTUDIO_CONFIG_DIR` -> env-paths data
 *
 * `LOFIAISTUDIO_CONFIG_DIR` stays the **master override** that pins *both*
 * roots, which is what the test suite, the integration harness and operators
 * rely on for full isolation.
 */

/** Folder name under the user's home that holds user media. */
export const LEGACY_DIR_NAME = '.lofiaistudio';

/** App name used for the per-platform `env-paths` directories. */
export const APP_NAME = 'lofi-ai-studio';

/** SQLite store file name. */
export const DATABASE_FILE_NAME = 'lofiaistudio.db';

/**
 * The pre-SQLite JSON store. Only used for the one-time import (and by the
 * legacy-store relocation in `services/storeMigration.ts`); after the import it
 * is archived beside the database.
 */
export const LEGACY_STORE_FILE_NAME = 'lofiaistudio.json';

/** Encryption-key file name; lives beside the store. */
export const KEY_FILE_NAME = 'encryption.key';

/** Per-platform directories from `env-paths`. */
export function appPaths(): Record<'data' | 'config' | 'cache' | 'log' | 'temp', string> {
  return envPaths(APP_NAME, { suffix: '' });
}

/** `~/.lofiaistudio` — the historical root, still the default for media. */
export function defaultDataDir(): string {
  return join(homedir(), LEGACY_DIR_NAME);
}

/** The per-platform env-paths directory the store lives in by default. */
export function defaultDatabaseDir(): string {
  return appPaths().data;
}

function trimmed(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

/** Master override that pins both roots (tests, integration harness, operators). */
function masterOverride(): string | undefined {
  return trimmed('LOFIAISTUDIO_CONFIG_DIR');
}

/**
 * Root for user media: `models/`, `outputs/`, `uploads/`, `workflows/`.
 * Defaults to `~/.lofiaistudio` so existing installs keep their files.
 */
export function dataDir(): string {
  return trimmed('LOFIAISTUDIO_DATA_DIR') ?? masterOverride() ?? defaultDataDir();
}

/**
 * Directory holding the store file and its encryption key. Defaults to the
 * per-platform `env-paths` data dir, outside the home dotfolder.
 *
 * The key lives beside the store on purpose: it decrypts what is *in* the
 * store, so splitting them risks a store/key mismatch after a partial restore.
 */
export function databaseDir(): string {
  return trimmed('LOFIAISTUDIO_DB_DIR') ?? masterOverride() ?? defaultDatabaseDir();
}

/**
 * True when the location was explicitly configured, in which case the caller has
 * already chosen where things live and the legacy-store migration must not run.
 */
export function isLocationOverridden(): boolean {
  return Boolean(masterOverride() ?? trimmed('LOFIAISTUDIO_DB_DIR'));
}

/** Absolute path to the SQLite store. */
export function dbPath(): string {
  return join(databaseDir(), DATABASE_FILE_NAME);
}

/** Absolute path to the pre-SQLite JSON store (imported once, then archived). */
export function legacyStorePath(): string {
  return join(databaseDir(), LEGACY_STORE_FILE_NAME);
}

/** Absolute path to the encryption-key file. */
export function encryptionKeyPath(): string {
  return join(databaseDir(), KEY_FILE_NAME);
}

/** Absolute path to the generated-media root. */
export function outputsDir(): string {
  return join(dataDir(), 'outputs');
}

/**
 * Default root for managed model weights (`models/text`, `models/audio`, …).
 *
 * This is only the default: the effective root can be overridden per install
 * (env var or the `modelsDir` setting) so multi-GB weights can live on a larger
 * drive and stay out of the store's backups — see `services/modelsDir.ts`.
 */
export function defaultModelsRoot(): string {
  return join(dataDir(), 'models');
}

/** Default directory for one modality's managed weights. */
export function defaultModelsDir(modality: string): string {
  return join(defaultModelsRoot(), modality);
}

/** Create `dir` (recursively) if it does not exist, and return it. */
export function ensureDir(dir: string): string {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}
