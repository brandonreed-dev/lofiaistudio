import { Router } from 'express';
import type { Request, Response } from 'express';
import { isAbsolute } from 'path';
import type { AppSettings, StoragePathsInfo } from '@lofiaistudio/shared';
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
 */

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
