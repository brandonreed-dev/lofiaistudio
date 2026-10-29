import { Router } from 'express';
import { createApiRouteHelpers } from './context.js';
import { bundleDir } from '../../services/bundleDir.js';
import { readSeedState } from '../../seed/seedReconciler.js';

/**
 * What the bundle did, as a read.
 *
 * The seed pass runs at boot and has no panel of its own: a default that was skipped, or one that
 * was left alone because somebody edited it, is a fact about the install that needs to be findable.
 * `lastRun` is what the importer wrote, so a Studio that has not booted since a bundle change still
 * reports the last real pass rather than an empty one.
 */
export function createSeedRouter(): Router {
  const router = Router();
  const { respond } = createApiRouteHelpers(router);

  router.get('/', (_req, res) => {
    const state = readSeedState();
    respond(res, {
      /** False when bundling is off or there is no bundle to read. */
      enabled: Boolean(bundleDir()),
      dir: bundleDir(),
      report: state.lastRun ?? null,
    });
  });

  return router;
}
