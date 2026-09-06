import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AppSettings, ApiResponse } from '@lofiaistudio/shared';
import { dbOperations } from '../../db/index.js';

/**
 * Application settings routes.
 *
 * Mounted at `/settings`, so the public paths are
 * `GET /api/settings` and `PUT /api/settings`.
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

  // Update settings
  router.put('/', async (req: Request, res: Response) => {
    try {
      const current = dbOperations.getSetting<AppSettings>('app')!;
      const settings = { ...current, ...(req.body as Partial<AppSettings>) };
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
