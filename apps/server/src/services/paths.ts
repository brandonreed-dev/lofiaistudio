import { existsSync, mkdirSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

/**
 * Single source of truth for the Studio's on-disk directories.
 *
 * Resolution order for the config dir:
 *  1. `LOFIAISTUDIO_CONFIG_DIR` — the explicit override. Load-bearing: the
 *     server test suite and the integration harness point it at a tmpdir, and
 *     operators use it to relocate the whole store.
 *  2. `~/.lofiaistudio` — the historical default.
 *
 * Resolution is **lazy** (functions rather than module-level constants) for two
 * reasons: a caller that sets the env var after import still gets the right
 * directory, and the per-platform `env-paths` default + one-time migration can
 * be slotted in as a single change here (Step 2) without touching call sites.
 */

/** Name of the historical directory under the user's home. */
const LEGACY_DIR_NAME = '.lofiaistudio';

/** Absolute path to the Studio config dir (store, keys, outputs). */
export function configDir(): string {
  const override = process.env.LOFIAISTUDIO_CONFIG_DIR?.trim();
  if (override) return override;
  return join(homedir(), LEGACY_DIR_NAME);
}

/** Absolute path to the store file (JSON today, SQLite after Step 5). */
export function dbPath(): string {
  return join(configDir(), 'lofiaistudio.json');
}

/** Absolute path to the generated-media root. */
export function outputsDir(): string {
  return join(configDir(), 'outputs');
}

/**
 * Default root for managed model weights of a modality.
 *
 * This is only the default: a user-configured models dir (Step 2, stored in
 * settings so weights can live on a larger drive) overrides it at the call site.
 */
export function defaultModelsDir(modality: string): string {
  return join(configDir(), 'models', modality);
}

/** Create `dir` (recursively) if it does not exist, and return it. */
export function ensureDir(dir: string): string {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}
