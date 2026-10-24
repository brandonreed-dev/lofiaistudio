import { Router } from 'express';
import type { Request, Response } from 'express';
import type { LicenseFacts } from '@lofiaistudio/shared';
import { readLicenseFacts } from '../../services/licenseInfo.js';
import { fail, respond } from './context.js';

/**
 * The build's own licence, as the server can prove it.
 *
 * Read-only, and the only route whose subject is the application rather than the user's
 * work — it exists because the browser cannot read the repository root, and because the
 * panel must not carry a hand-copied MIT text that drifts from the `LICENSE` file. See
 * `docs/license.md`.
 *
 * `readFacts` is injectable so the route test pins the envelope and the failure path while
 * the file reading is tested where it lives (`services/licenseInfo.ts`) — the
 * `createSystemRouter` shape.
 */

export interface LicenseRouterDeps {
  readFacts?: () => LicenseFacts;
}

export function createLicenseRouter(deps: LicenseRouterDeps = {}): Router {
  const router = Router();
  const readFacts = deps.readFacts ?? (() => readLicenseFacts());

  router.get('/', (_req: Request, res: Response) => {
    try {
      respond(res, readFacts());
    } catch (error) {
      fail(res, `Failed to read the licence: ${error instanceof Error ? error.message : String(error)}`);
    }
  });

  return router;
}
