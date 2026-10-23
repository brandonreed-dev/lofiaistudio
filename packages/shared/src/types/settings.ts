// ============================================
// Settings Types
// ============================================

import type { CloudProviderConfig } from './modality.js';

/**
 * The Studio's own settings record.
 *
 * Every field here is **read by something**: `runtimes` by the adapter registry,
 * `modelsDir` by `services/modelsDir`, `theme` by the web shell. A field nothing
 * reads is not a setting, it is a stored intention — which is why the old
 * `defaultParams` block is gone (see `docs/settings.md`): it was written by the
 * Settings panel and read by nothing, because each generator panel seeds its own
 * parameters from the shared `DEFAULT_*_PARAMS` constants.
 */
export interface AppSettings {
  runtimes: {
    ollama?: string;
    comfyui?: string;
    /** Unsloth Desktop local API (OpenAI-compatible; default :8888). */
    unsloth?: string;
    /** `sk-unsloth-…` key created in the Unsloth app (optional on keyless installs). */
    unslothApiKey?: string;
    qwen3Audio?: string;
  };
  outputDir: string;
  /**
   * Root for managed model weights (`models/text`, `models/audio`, …).
   *
   * Unset means `<media root>/models` (i.e. `~/.lofiaistudio/models`). Point it
   * at another drive to keep multi-GB weights off the system disk and out of
   * the store's backups.
   */
  modelsDir?: string;
  theme: 'light' | 'dark' | 'system';
  cloudProviders: CloudProviderConfig[];
}

/**
 * Where the Studio keeps things on disk.
 *
 * The two roots are independent on purpose: the store is small, changes
 * constantly and is worth backing up on its own, while the media root can hold
 * multi-GB model weights that are better left out of those backups.
 *
 * This is **reported, not stored**: the data directory cannot be a setting
 * inside the store, because the store lives in the directory being located.
 * Both roots are configured through environment variables (see `envVars`).
 */
export interface StoragePathsInfo {
  /** Root for models, outputs, uploads and workflows. Defaults to `~/.lofiaistudio`. */
  dataDir: string;
  /** Directory holding the store file and its encryption key (per-platform data dir). */
  databaseDir: string;
  /** The default media root, shown when the user has overridden it. */
  defaultDataDir: string;
  /** The default store directory (from `env-paths`), shown when overridden. */
  defaultDatabaseDir: string;
  /** Absolute path to the store file. */
  storePath: string;
  /** Absolute path to the encryption-key file (kept beside the store). */
  encryptionKeyPath: string;
  /** Absolute path to generated media. */
  outputsDir: string;
  /** Effective root for managed model weights (models/text, models/audio, …). */
  modelsDir: string;
  /** The default models root, shown when the user has pointed it elsewhere. */
  defaultModelsDir: string;
  /** True when an environment variable pins the location (legacy migration is skipped). */
  overridden: boolean;
  /** Names of the environment variables that control each root. */
  envVars: {
    data: string;
    database: string;
    master: string;
  };
}
