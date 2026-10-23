import { Router } from 'express';
import type { Request, Response } from 'express';
import { isAbsolute } from 'path';
import type { AppSettings } from '@lofiaistudio/shared';
import {
  dataDir,
  databaseDir,
  dbPath,
  defaultDataDir,
  defaultDatabaseDir,
  defaultModelsRoot,
  encryptionKeyPath,
  isLocationOverridden,
  outputsDir,
} from '../../services/paths.js';
import { modelsRoot } from '../../services/modelsDir.js';
import { appSettingsRepository } from '../../services/repositories/index.js';
import { fail, respond } from './context.js';

/**
 * Application settings routes.
 *
 * Mounted at `/settings`, so the public paths are
 * `GET /api/settings`, `PUT /api/settings` and `GET /api/settings/storage-paths`.
 *
 * `PUT` merges (`{ ...current, ...patch }`), so a partial patch is the normal
 * shape. That is also why it is validated: without a guard the body is trusted
 * end to end, and a client — or an imported config JSON — can write a `theme`
 * outside the union, a non-string endpoint, or an unknown key that then sits in
 * the record for ever. The validator refuses what the Settings panel could not
 * render, which is the rule every other write surface in this app follows
 * (`docs/agents.md`, `docs/jobs.md`, `docs/tasks-board.md`).
 */

/** The keys this route accepts. Anything else is refused rather than stored. */
const SETTINGS_KEYS = ['theme', 'runtimes', 'modelsDir', 'outputDir'] as const;

const RUNTIME_KEYS = ['ollama', 'comfyui', 'unsloth', 'unslothApiKey', 'qwen3Audio'] as const;

const THEMES: readonly AppSettings['theme'][] = ['light', 'dark', 'system'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate a settings patch.
 *
 * Two rules are deliberately **not** enforced:
 *
 * - **A runtime endpoint's URL shape.** `new URL('localhost:11434')` throws, and
 *   refusing it here would block saving a section the user is midway through
 *   editing — and would reject values already in an existing store, because the
 *   panel writes `runtimes` wholesale. A scheme-less endpoint cannot be fetched
 *   anyway, and the panel's *Test* action is what reports that.
 * - **`outputDir` emptiness.** The server resolves the real default; the panel
 *   does not edit this field, so there is nothing to coerce.
 */
function validateSettingsPatch(body: Record<string, unknown>): string | undefined {
  const unknownKeys = Object.keys(body).filter((key) => !(SETTINGS_KEYS as readonly string[]).includes(key));
  if (unknownKeys.length > 0) {
    return `Unsupported setting${unknownKeys.length === 1 ? '' : 's'}: ${unknownKeys.join(', ')}. Allowed: ${SETTINGS_KEYS.join(', ')}.`;
  }

  if ('theme' in body && !THEMES.includes(body.theme as AppSettings['theme'])) {
    return `theme must be one of: ${THEMES.join(', ')}`;
  }

  if ('runtimes' in body) {
    const runtimes = body.runtimes;
    if (!isRecord(runtimes)) return 'runtimes must be an object';
    for (const [key, value] of Object.entries(runtimes)) {
      if (!(RUNTIME_KEYS as readonly string[]).includes(key)) {
        return `runtimes has no field "${key}" (allowed: ${RUNTIME_KEYS.join(', ')})`;
      }
      if (typeof value !== 'string') return `runtimes.${key} must be a string`;
    }
  }

  if ('modelsDir' in body && typeof body.modelsDir !== 'string') return 'modelsDir must be a string';
  if ('outputDir' in body && typeof body.outputDir !== 'string') return 'outputDir must be a string';

  return undefined;
}

export function createSettingsRouter(): Router {
  const router = Router();

  // Get settings
  router.get('/', async (_req: Request, res: Response) => {
    try {
      respond(res, appSettingsRepository.get()!);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Unknown error');
    }
  });

  /**
   * Report where the Studio keeps things on disk.
   *
   * Read-only by design: the data directory cannot be a stored setting, because
   * the store lives inside the directory being located. It is configured with
   * environment variables, and the panel surfaces both the resolved paths and
   * the variable names that control them.
   */
  router.get('/storage-paths', (_req: Request, res: Response) => {
    respond(res, {
      dataDir: dataDir(),
      databaseDir: databaseDir(),
      defaultDataDir: defaultDataDir(),
      defaultDatabaseDir: defaultDatabaseDir(),
      storePath: dbPath(),
      encryptionKeyPath: encryptionKeyPath(),
      outputsDir: outputsDir(),
      modelsDir: modelsRoot(),
      defaultModelsDir: defaultModelsRoot(),
      overridden: isLocationOverridden(),
      envVars: {
        data: 'LOFIAISTUDIO_DATA_DIR',
        database: 'LOFIAISTUDIO_DB_DIR',
        master: 'LOFIAISTUDIO_CONFIG_DIR',
      },
    });
  });

  // Update settings
  router.put('/', async (req: Request, res: Response) => {
    try {
      if (!isRecord(req.body)) return fail(res, 'settings must be a JSON object', 400);

      const problem = validateSettingsPatch(req.body);
      if (problem) return fail(res, problem, 400);

      const current = appSettingsRepository.get()!;
      const patch = req.body as Partial<AppSettings>;

      // A relative models path would resolve against the server's working
      // directory, which a user cannot reason about — require an absolute path.
      // An empty string means "go back to the default".
      const clearsModelsDir = patch.modelsDir !== undefined && String(patch.modelsDir).trim() === '';
      if (patch.modelsDir !== undefined) {
        const trimmed = String(patch.modelsDir).trim();
        if (trimmed && !isAbsolute(trimmed)) {
          return fail(res, 'modelsDir must be an absolute path (for example D:\\lofi-models)', 400);
        }
        if (trimmed) patch.modelsDir = trimmed;
        else delete patch.modelsDir;
      }

      const settings = { ...current, ...patch };
      // Clearing has to remove the key from the stored settings — dropping it from
      // the patch alone would leave the previous value in place, and
      // `exactOptionalPropertyTypes` rules out the `modelsDir: undefined` form.
      if (clearsModelsDir) delete settings.modelsDir;
      appSettingsRepository.save(settings);
      respond(res, settings);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Unknown error');
    }
  });

  return router;
}
