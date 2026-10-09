import { Router } from 'express';
import type { Request, Response } from 'express';
import { isAbsolute } from 'path';
import type { AppSettings, ApiResponse, StoragePathsInfo } from '@lofiaistudio/shared';
import { dbOperations } from '../../db/index.js';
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
      const response: ApiResponse<AppSettings> = {
        success: true,
        data: dbOperations.getSetting<AppSettings>('app')!,
      };
      res.json(response);
    } catch (error) {
      const response: ApiResponse<null> = {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
      res.status(500).json(response);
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
    const response: ApiResponse<StoragePathsInfo> = {
      success: true,
      data: {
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
      },
    };
    res.json(response);
  });

  // Update settings
  router.put('/', async (req: Request, res: Response) => {
    try {
      const current = dbOperations.getSetting<AppSettings>('app')!;
      const patch = req.body as Partial<AppSettings>;

      // A relative models path would resolve against the server's working
      // directory, which a user cannot reason about — require an absolute path.
      // An empty string means "go back to the default".
      if (patch.modelsDir !== undefined) {
        const trimmed = String(patch.modelsDir).trim();
        if (trimmed && !isAbsolute(trimmed)) {
          const invalid: ApiResponse<null> = {
            success: false,
            error: 'modelsDir must be an absolute path (for example D:\\lofi-models)',
          };
          return res.status(400).json(invalid);
        }
        patch.modelsDir = trimmed || undefined;
      }

      const settings = { ...current, ...patch };
      dbOperations.setSetting('app', settings);
      const response: ApiResponse<AppSettings> = {
        success: true,
        data: settings,
      };
      res.json(response);
    } catch (error) {
      const response: ApiResponse<null> = {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
      res.status(500).json(response);
    }
  });

  return router;
}
