import { readFileSync, readdirSync, statSync } from 'node:fs';
import { craftAppDefinition, newId } from '@lofiaistudio/shared';
import { readOnlyCraftApps, type CraftToolAccess } from '../../agentTools/craftTools.js';
import { activityRepository, craftAppRepository } from '../repositories/index.js';
import { createLogger } from '../logger.js';
import { createCraftClient } from './craftClient.js';
import { discoverCraftCli, readCraftInstance, type CraftDiscoveryDeps } from './craftDiscovery.js';
import { craftEnabled, createCraftRegistry, type CraftRegistry, type CraftSessionDeps } from './craftRegistry.js';
import { spawnCraftTransport } from './craftTransport.js';

const log = createLogger('craft');

/**
 * The Craft integration, wired to the real world.
 *
 * `craftRegistry.ts` holds the state machine and takes every outside effect as a dependency; this
 * module supplies the real ones — the same split `services/runtimes/index.ts` and
 * `services/channels/index.ts` use. Importing the singleton from a route is the norm here
 * (`activityRepository`, `modelDownloadManager`), so the route needs no new plumbing in `app.ts`.
 *
 * **Nothing starts at boot.** A session opens when it is asked for and closes on an idle timer or at
 * shutdown; `stopCraftSessions` is what makes the second half true.
 */

/** The real filesystem, narrowed to the three questions discovery asks. */
export const craftDiscoveryDeps: CraftDiscoveryDeps = {
  // A folder named `photocraft-cli.exe` would spawn-fail; only a file is an install.
  exists: (path) => {
    try {
      return statSync(path).isFile();
    } catch {
      return false;
    }
  },
  readFile: (path) => {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return undefined;
    }
  },
  listDir: (dir) => {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  },
};

/**
 * The real dependencies, shared by the registry and by the routes.
 *
 * Exported because the route must answer "is it installed?" and "is the app publishing a port?"
 * from the **same** answers the registry used — a second copy of the discovery logic in the route
 * is how a row reads "not installed" while a session is running.
 */
export const craftServerDeps: Omit<CraftSessionDeps, 'isEnabled'> = {
  readConfig: (id) => craftAppRepository.list().find((row) => row.id === id),
  locate: (id, config) => {
    const stored = config?.cliPath?.trim();
    return stored ? stored : discoverCraftCli(id, craftDiscoveryDeps);
  },
  instance: (id) => {
    const instance = readCraftInstance(id, craftDiscoveryDeps);
    // The token stops here: the route reports `bridgeAvailable` and never this value.
    return instance ? { port: instance.port, token: instance.token } : undefined;
  },
  createTransport: (cliPath, argv) => spawnCraftTransport(cliPath, argv),
  createClient: (transport) => createCraftClient(transport),
};

export const craftRegistry: CraftRegistry = createCraftRegistry({
  ...craftServerDeps,
  isEnabled: () => craftEnabled(),
  /**
   * One Activity row per tool call.
   *
   * Written here — the one choke point both the route and an agent call go through — so no surface
   * forgets it. It carries the app, the tool, whether it worked and a measured duration; **never the
   * arguments**, because an argument can be a document path and these rows are stored and rendered.
   */
  onCall: (call) => {
    const name = craftAppDefinition(call.appId)?.name ?? call.appId;
    const seconds = Math.max(0, call.durationMs);
    activityRepository.add({
      id: newId(),
      type: 'craft.tool.called',
      title: `${name}: ${call.tool}`,
      message: call.ok
        ? `Ran ${call.tool} in ${Math.round(seconds)} ms.`
        : `${call.tool} failed: ${call.error ?? 'the app reported an error'}`,
      tone: call.ok ? 'green' : 'red',
      status: call.ok ? 'success' : 'error',
      durationMs: seconds,
      entityType: 'integrations',
      entityId: call.appId,
      createdAt: new Date().toISOString(),
    });
  },
});

/** Close every session. Called from `shutdown()` before the HTTP server closes. */
export async function stopCraftSessions(): Promise<void> {
  await craftRegistry.disposeAll();
}

/**
 * The Craft access a surface with **no approver** gets: enabled apps with a live session, narrowed to
 * their reading tools.
 *
 * `undefined` rather than an empty list when there is nothing to offer, so a caller's spread
 * (`...(craft ? { craftApps, craftCall } : {})`) leaves the tool surface byte-for-byte as it was.
 *
 * **A failed directory read is no Craft tools, not a failed run.** A room turn or a scheduled task
 * must not fail because the craft config could not be read — the same rule the panel follows when one
 * source is unreachable.
 */
export function craftReadOnlyAccess(): CraftToolAccess | undefined {
  try {
    const apps = readOnlyCraftApps(craftRegistry.agentApps());
    if (apps.length === 0) return undefined;
    return {
      apps,
      call: (appId, tool, args) => craftRegistry.callTool(appId, tool, args),
    };
  } catch (error) {
    log.warn(`Could not read the Craft directory: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

export { craftEnabled, CRAFT_ENV_VAR } from './craftRegistry.js';
export type { CraftRegistry, CraftSessionDeps } from './craftRegistry.js';
