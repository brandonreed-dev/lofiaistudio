import { Router } from 'express';
import type { Request, Response } from 'express';
import { isAbsolute } from 'path';
import type { AppSettings } from '@lofiaistudio/shared';
import { RUNTIME_PROCESS_LIMITS, SUPERVISABLE_SERVICE_IDS } from '@lofiaistudio/shared';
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
const SETTINGS_KEYS = ['theme', 'customTheme', 'runtimes', 'modelsDir', 'outputDir', 'runtimeProcesses'] as const;

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

const RUNTIME_KEYS = ['ollama', 'comfyui', 'unsloth', 'unslothApiKey', 'qwen3Audio', 'openaiCompatible'] as const;

const PROCESS_KEYS = ['command', 'cwd', 'autoStart', 'restartOnCrash', 'healthIntervalSec'] as const;

const THEMES: readonly AppSettings['theme'][] = ['light', 'dark', 'system'];

/** The services a process config may name — the supervisable half of `RUNTIME_SERVICES`. */
const SUPERVISABLE_IDS: readonly string[] = [...SUPERVISABLE_SERVICE_IDS];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The stored record, reduced to the keys the **write** path accepts.
 *
 * Both halves of this route have to agree: a body `PUT` would refuse must never be served by `GET`. They
 * did not, and the two together could lock a user out of saving at all — the Servers panel spreads the
 * `runtimes` object it read (it must: `PUT` merges shallowly, so sending one key would drop the others),
 * so a store holding a runtime key from an older build echoed it back on **every** save and the validator
 * answered `runtimes has no field "whisper"` no matter what the user edited.
 *
 * Reducing on read rather than on write keeps the write path strict (a typo is still refused instead of
 * being silently dropped) while making the round trip closed. The stale key stays in the store, where it
 * costs nothing and nothing reads it.
 */
function servedSettings(settings: AppSettings): AppSettings {
  const known = new Set<string>(RUNTIME_KEYS);
  const runtimes = Object.fromEntries(
    Object.entries(settings.runtimes ?? {}).filter(([key, value]) => known.has(key) && typeof value === 'string'),
  );

  // Same rule for the supervised services: a service id Studio no longer knows cannot be re-saved either,
  // and the Settings panel writes that block the same way.
  let runtimeProcesses = settings.runtimeProcesses;
  if (runtimeProcesses) {
    const services = new Set<string>(SUPERVISABLE_IDS);
    runtimeProcesses = Object.fromEntries(
      Object.entries(runtimeProcesses).filter(([service]) => services.has(service)),
    ) as AppSettings['runtimeProcesses'];
  }

  return {
    ...settings,
    runtimes: runtimes as AppSettings['runtimes'],
    ...(runtimeProcesses ? { runtimeProcesses } : {}),
  };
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

  if ('customTheme' in body && body.customTheme !== null) {
    const custom = body.customTheme;
    if (!isRecord(custom)) return 'customTheme must be an object or null';
    const extra = Object.keys(custom).filter((key) => key !== 'accent');
    if (extra.length > 0) return `customTheme has no field "${extra[0]}" (allowed: accent)`;
    if (typeof custom.accent !== 'string' || !HEX_COLOUR.test(custom.accent)) {
      return 'customTheme.accent must be a 6-digit hex colour';
    }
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

  if ('runtimeProcesses' in body) {
    const processes = body.runtimeProcesses;
    if (!isRecord(processes)) return 'runtimeProcesses must be an object';
    for (const [service, config] of Object.entries(processes)) {
      if (!SUPERVISABLE_IDS.includes(service)) {
        return `runtimeProcesses has no service "${service}" (allowed: ${SUPERVISABLE_IDS.join(', ')})`;
      }
      if (!isRecord(config)) return `runtimeProcesses.${service} must be an object`;
      for (const [key, value] of Object.entries(config)) {
        if (!(PROCESS_KEYS as readonly string[]).includes(key)) {
          return `runtimeProcesses.${service} has no field "${key}" (allowed: ${PROCESS_KEYS.join(', ')})`;
        }
        if (key === 'command' || key === 'cwd') {
          if (typeof value !== 'string') return `runtimeProcesses.${service}.${key} must be a string`;
          const max = key === 'command' ? RUNTIME_PROCESS_LIMITS.maxCommandLength : RUNTIME_PROCESS_LIMITS.maxCwdLength;
          if (value.length > max) return `runtimeProcesses.${service}.${key} is longer than ${max} characters`;
          // An empty cwd means "inherit the server's working directory"; a *relative* one
          // would resolve against a directory the user cannot reason about, which is the
          // same rule `modelsDir` follows.
          if (key === 'cwd' && value.trim() !== '' && !isAbsolute(value)) {
            return `runtimeProcesses.${service}.cwd must be an absolute path (or empty)`;
          }
        }
        if (key === 'autoStart' || key === 'restartOnCrash') {
          // A truthy string ("false") would read as *on* to a check like `if (config.autoStart)`,
          // the failure `docs/agents.md` documents for agent capabilities.
          if (typeof value !== 'boolean') return `runtimeProcesses.${service}.${key} must be a boolean`;
        }
        if (key === 'healthIntervalSec') {
          if (typeof value !== 'number' || !Number.isInteger(value)) {
            return `runtimeProcesses.${service}.healthIntervalSec must be an integer`;
          }
          const { minHealthIntervalSec, maxHealthIntervalSec } = RUNTIME_PROCESS_LIMITS;
          if (value < minHealthIntervalSec || value > maxHealthIntervalSec) {
            return `runtimeProcesses.${service}.healthIntervalSec must be between ${minHealthIntervalSec} and ${maxHealthIntervalSec}`;
          }
        }
      }
    }
  }

  return undefined;
}

export function createSettingsRouter(): Router {
  const router = Router();

  // Get settings
  router.get('/', async (_req: Request, res: Response) => {
    try {
      // Reduced on the way out, so the panel can spread this object back into a PUT (see
      // `servedSettings`).
      respond(res, servedSettings(appSettingsRepository.get()!));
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
      respond(res, servedSettings(settings));
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Unknown error');
    }
  });

  return router;
}
