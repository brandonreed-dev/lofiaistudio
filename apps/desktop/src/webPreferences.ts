/**
 * The hardened `webPreferences` table every BrowserWindow is created with.
 *
 * Kept as a pure, typed object (no `electron` import) so the choices are pinned
 * by a unit test instead of living as literals inside `main.ts`. The flags are
 * the set `docs/refactor_old/07-refactor-plan.md` recorded for the Electron
 * roadmap: the renderer is isolated and sandboxed, and it reaches Node only
 * through the single-string bridge the preload exposes.
 */
export interface WebPreferencesSpec {
  contextIsolation: boolean;
  sandbox: boolean;
  nodeIntegration: boolean;
  nodeIntegrationInWorker: boolean;
  webSecurity: boolean;
  allowRunningInsecureContent: boolean;
  preload?: string;
}

export function webPreferences(preload?: string): WebPreferencesSpec {
  return {
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    ...(preload ? { preload } : {}),
  };
}
