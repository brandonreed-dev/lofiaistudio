import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import {
  craftAppDefinition,
  newId,
  type CraftAppId,
  type CraftSessionInfo,
  type CraftToolScope,
} from '@lofiaistudio/shared';
import { readOnlyCraftApps, type CraftToolAccess } from '../../agentTools/craftTools.js';
import type { CraftAgentApp } from './craftRegistry.js';
import { craftAppsForAgent } from './agentCraftAccess.js';
import { activityRepository, craftAppRepository } from '../repositories/index.js';
import { createLogger } from '../logger.js';
import { createCraftClient } from './craftClient.js';
import { craftDefaultRoot } from './defaults.js';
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
  /**
   * The default grant root, under the Studio's configured outputs folder.
   *
   * The session dependency creates it because a CLI that refuses a missing output directory would
   * otherwise turn a helpful default into a failed Connect. A create failure is left for the CLI to
   * report — the folder may already exist, or the app may create it itself.
   */
  defaultRoot: (id) => {
    const root = craftDefaultRoot(id);
    if (root) {
      try {
        mkdirSync(root, { recursive: true });
      } catch {
        // The app's own error is the actionable one; a missing folder is not a reason to refuse to try.
      }
    }
    return root;
  },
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
 * `craftAppIds` is the agent's own grant. An array restricts the list; `undefined` keeps the legacy
 * behaviour (every ready app), and `[]` means none. Rooms, schedules and workflow nodes used to pass
 * nothing, which meant an agent granted no apps still received every ready app's read tools.
 *
 * `undefined` rather than an empty list when there is nothing to offer, so a caller's spread
 * (`...(craft ? { craftApps, craftCall } : {})`) leaves the tool surface byte-for-byte as it was.
 *
 * **A failed directory read is no Craft tools, not a failed run.** A room turn or a scheduled task
 * must not fail because the craft config could not be read — the same rule the panel follows when one
 * source is unreachable.
 */
export function craftReadOnlyAccess(craftAppIds?: string[]): CraftToolAccess | undefined {
  try {
    const apps = readOnlyCraftApps(craftAppsForAgent(craftRegistry.agentApps(), craftAppIds));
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

/** One integration an agent asked for but cannot call this turn, with the reason to relay. */
export interface UnavailableCraftApp {
  id: string;
  name: string;
  reason: string;
}

export interface CraftAccessReport {
  ready: CraftAgentApp[];
  unavailable: UnavailableCraftApp[];
}

/** The sentence an app's state earns, in the order a user would hit the causes. */
function craftUnavailableReason(state: CraftSessionInfo): string {
  if (state.state === 'connecting') return 'still starting — try again in a moment.';
  if (state.state === 'error') return state.lastError?.trim() || 'it did not start.';
  return 'enabled but not connected. Press Connect in Integrations → Craft Suite (bridge mode needs the desktop app running; headless does not).';
}

/**
 * The Craft apps an agent may call, and the ones it asked for but cannot.
 *
 * **Array semantics are the allow-list's:** `undefined` keeps the legacy behaviour and reads only the
 * registry's ready apps (no directory scan, no process spawns); an explicit array is inspected app by
 * app; `[]` is a deliberate "none".
 *
 * With `ensure: true`, an explicit grant is opened before the tool list is built. That is what makes
 * "enabled + granted" enough for an agent: the session no longer has to be left open by a human, and
 * the idle close after ten minutes is repaired by the next turn. The Studio still does not spawn all
 * 17 apps because a model might want one — only the apps a person granted to *this* agent.
 *
 * A failure is a reason, never a throw: an unavailable integration must not fail the chat.
 */
export async function craftAccessForAgent(
  craftAppIds?: string[],
  options: { ensure?: boolean } = {},
): Promise<CraftAccessReport> {
  if (craftAppIds === undefined) {
    return { ready: craftRegistry.agentApps(), unavailable: [] };
  }

  const ready: CraftAgentApp[] = [];
  const unavailable: UnavailableCraftApp[] = [];
  if (craftAppIds.length === 0) return { ready, unavailable };

  if (!craftRegistry.available()) {
    for (const id of craftAppIds) {
      const def = craftAppDefinition(id);
      unavailable.push({
        id,
        name: def?.name ?? id,
        reason: `the ArtCraft integration is off. Set ${'LOFIAISTUDIO_CRAFT'}=1 and restart the server.`,
      });
    }
    return { ready, unavailable };
  }

  for (const id of craftAppIds) {
    const def = craftAppDefinition(id);
    if (!def) {
      unavailable.push({ id, name: id, reason: 'not an ArtCraft app this build knows.' });
      continue;
    }
    const appId = id as CraftAppId;
    const config = craftServerDeps.readConfig(appId);
    if (!config?.enabled) {
      unavailable.push({ id, name: def.name, reason: 'not enabled in Integrations → Craft Suite.' });
      continue;
    }
    if (!craftServerDeps.locate(appId, config)) {
      unavailable.push({ id, name: def.name, reason: 'not installed on this machine.' });
      continue;
    }

    let state = craftRegistry.state(appId);
    // A ready session needs nothing. `connecting` is left alone: a second connect would only return
    // the same in-flight state, and reporting "still starting" is honest.
    if (options.ensure && state.state !== 'ready' && state.state !== 'connecting') {
      try {
        state = await craftRegistry.connect(appId);
      } catch (error) {
        unavailable.push({
          id,
          name: def.name,
          reason: error instanceof Error ? error.message : String(error),
        });
        continue;
      }
    }

    if (state.state === 'ready') {
      ready.push({
        id: appId,
        name: def.name,
        allowedTools: config.allowedTools as CraftToolScope,
        tools: craftRegistry.tools(appId),
      });
    } else {
      unavailable.push({ id, name: def.name, reason: craftUnavailableReason(state) });
    }
  }

  return { ready, unavailable };
}

export { craftEnabled, CRAFT_ENV_VAR } from './craftRegistry.js';
export type { CraftRegistry, CraftSessionDeps } from './craftRegistry.js';
