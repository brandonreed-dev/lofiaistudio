import { Router } from 'express';
import type { Request, Response } from 'express';
import {
  CRAFT_APP_IDS,
  craftAppDefinition,
  craftAppConfigProblem,
  craftToolNeedsApproval,
  defaultCraftAppConfig,
  isCraftAppId,
  type CraftAppConfig,
  type CraftAppId,
  type CraftAppState,
  type CraftAppsResponse,
} from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import { craftRegistry, craftServerDeps, type CraftRegistry } from '../../services/craft/index.js';
import { craftDefaultRoot } from '../../services/craft/defaults.js';
import { craftGrantsProblem } from '../../services/craft/craftRoots.js';
import { craftAppRepository } from '../../services/repositories/index.js';
import { dataDir, databaseDir } from '../../services/paths.js';
import { createLogger } from '../../services/logger.js';

const log = createLogger('craft');

/**
 * The Craft integration's control surface.
 *
 * Mounted at `/craft`, so the public paths are `GET /craft/apps`, `PUT /craft/apps/:id`,
 * `POST /craft/apps/:id/{connect,disconnect}`, `GET /craft/apps/:id/tools` and
 * `POST /craft/apps/:id/tools/:tool`.
 *
 * Four rules shape it:
 *
 * 1. **`GET /apps` answers 200 with `enabled: false`** rather than 503. The panel is a directory of
 *    17 apps; it must render the rows and say why they are inert — the
 *    `GET /api/runtimes/supervisor` shape, not an empty screen.
 * 2. **Every mutation is 503 while the flag is off.** Nothing is written, spawned or called.
 * 3. **A refusal is the status that matches the cause**: 404 unknown app or tool, 400 a config the
 *    app cannot honour, 409 a tool that needs approval / an app that cannot start, 502 the app itself
 *    refused or failed.
 * 4. **No token ever leaves the server.** `bridgeAvailable` is a boolean; the port and token from
 *    `instance.json` stay in the registry, and the argv it reports has the token redacted.
 */

/**
 * Directories a grant must never contain: the media root and the store/key directory.
 *
 * `outputsDir()` is deliberately **not** here. It is the Studio's generated-media folder, not a
 * credential store, and it is the default grant root — a grant to it does not contain the data root
 * (which holds models/uploads/workflows as well) or the database directory.
 */
const PROTECTED_PATHS = [dataDir(), databaseDir()];

export interface CraftRouterDeps {
  registry?: CraftRegistry;
  readConfig?: (id: CraftAppId) => CraftAppConfig | undefined;
  writeConfig?: (config: CraftAppConfig) => void;
  /** Where the CLI is. Honours a stored override, then discovery. */
  locate?: (id: CraftAppId, config: CraftAppConfig | undefined) => string | undefined;
  /** Whether the desktop app is publishing a control port. Never returns the token to the caller. */
  instance?: (id: CraftAppId) => { port: number; token: string } | undefined;
  isEnabled?: () => boolean;
  protectedPaths?: readonly string[];
}

export function createCraftRouter(deps: CraftRouterDeps = {}): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);
  const registry = deps.registry ?? craftRegistry;
  const readConfig = deps.readConfig ?? ((id: CraftAppId) => craftAppRepository.list().find((row) => row.id === id));
  const writeConfig = deps.writeConfig ?? ((config: CraftAppConfig) => void craftAppRepository.add(config));
  const locate = deps.locate ?? craftServerDeps.locate;
  const instance = deps.instance ?? craftServerDeps.instance;
  const isEnabled = deps.isEnabled ?? (() => registry.available());
  const protectedPaths = deps.protectedPaths ?? PROTECTED_PATHS;

  /** One row, exactly as the panel renders it. */
  function appState(id: CraftAppId): CraftAppState {
    const config = readConfig(id) ?? null;
    const cliPath = locate(id, config ?? undefined);
    const defaultRoot = craftDefaultRoot(id);
    return {
      id,
      installed: Boolean(cliPath),
      ...(cliPath ? { cliPath } : {}),
      config,
      session: registry.state(id),
      bridgeAvailable: Boolean(instance(id)),
      ...(defaultRoot ? { defaultRoot } : {}),
    };
  }

  /** The 503 every mutation answers while the flag is off. */
  function refuseDisabled(res: Response): Response | undefined {
    if (isEnabled()) return undefined;
    return fail(res, 'The Craft integration is off. Set LOFIAISTUDIO_CRAFT=1 to use it.', 503);
  }

  /** The app id from the path, or `undefined` after answering 404. */
  function appIdFrom(req: Request, res: Response): CraftAppId | undefined {
    const id = req.params['id'];
    if (!isCraftAppId(id)) {
      fail(res, `Unknown Craft app: ${String(id)}`, 404);
      return undefined;
    }
    return id;
  }

  // GET /craft/apps — every app, with its real state. Always 200: `enabled` explains the rest.
  router.get('/apps', (_req: Request, res: Response) => {
    const payload: CraftAppsResponse = {
      enabled: isEnabled(),
      apps: CRAFT_APP_IDS.map((id) => appState(id)),
    };
    return respond(res, payload);
  });

  // PUT /craft/apps/:id — the config: roots, mode, CLI path, the switch, the tool scope.
  router.put('/apps/:id', (req: Request, res: Response) => {
    const disabled = refuseDisabled(res);
    if (disabled) return disabled;
    const id = appIdFrom(req, res);
    if (!id) return;

    const def = craftAppDefinition(id);
    if (!def) return fail(res, `Unknown Craft app: ${id}`, 404);

    const existing = readConfig(id) ?? defaultCraftAppConfig(id, new Date().toISOString());
    const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as Record<string, unknown>;

    /**
     * The stored row is merged in **first**, so a partial patch is judged against the record it
     * would produce (`06-conventions.md` §3). `id`, `createdAt` and `updatedAt` are the server's.
     */
    const merged: CraftAppConfig = {
      ...existing,
      ...(typeof body['enabled'] === 'boolean' ? { enabled: body['enabled'] } : {}),
      ...(body['mode'] === 'headless' || body['mode'] === 'bridge' ? { mode: body['mode'] } : {}),
      ...(typeof body['cliPath'] === 'string' ? { cliPath: body['cliPath'].trim() } : {}),
      ...(typeof body['bridgePort'] === 'number' ? { bridgePort: body['bridgePort'] } : {}),
      ...(Array.isArray(body['readRoots']) ? { readRoots: body['readRoots'].map(String) } : {}),
      ...(Array.isArray(body['writeRoots']) ? { writeRoots: body['writeRoots'].map(String) } : {}),
      ...(Array.isArray(body['paths']) ? { paths: body['paths'].map(String) } : {}),
      ...(typeof body['workdir'] === 'string' ? { workdir: body['workdir'].trim() } : {}),
      ...(body['allowedTools'] === 'read-only' || body['allowedTools'] === 'all'
        ? { allowedTools: body['allowedTools'] }
        : {}),
      id,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };

    const problem =
      craftAppConfigProblem(def, merged as unknown as Record<string, unknown>) ??
      craftGrantsProblem(merged, protectedPaths);
    if (problem) return fail(res, problem, 400);

    writeConfig(merged);
    // A config change closes the session: the argv that was running came from the old record.
    registry.disconnect(id);
    return respond(res, appState(id));
  });

  // POST /craft/apps/:id/connect — open a session and list its tools.
  router.post('/apps/:id/connect', async (req: Request, res: Response) => {
    const disabled = refuseDisabled(res);
    if (disabled) return disabled;
    const id = appIdFrom(req, res);
    if (!id) return;

    const state = await registry.connect(id);
    // A refusal is a state the row renders; the status says which kind it was. The body carries the
    // app's own words — `fail` takes a message, and the panel re-reads the list for the state.
    if (state.state === 'error') return fail(res, state.lastError ?? 'The app did not start.', 409);
    return respond(res, appState(id));
  });

  // POST /craft/apps/:id/disconnect — close one session. Idempotent.
  router.post('/apps/:id/disconnect', (req: Request, res: Response) => {
    const disabled = refuseDisabled(res);
    if (disabled) return disabled;
    const id = appIdFrom(req, res);
    if (!id) return;

    registry.disconnect(id);
    return respond(res, appState(id));
  });

  // GET /craft/apps/:id/tools — what the session read.
  router.get('/apps/:id/tools', (req: Request, res: Response) => {
    const disabled = refuseDisabled(res);
    if (disabled) return disabled;
    const id = appIdFrom(req, res);
    if (!id) return;

    const state = registry.state(id);
    if (state.state !== 'ready') return fail(res, state.lastError ?? 'Connect the app first.', 409);
    return respond(res, { tools: registry.tools(id) });
  });

  /**
   * POST /craft/apps/:id/tools/:tool — one call.
   *
   * **A write must be declared.** An HTTP route has no human to ask, so a tool whose own MCP
   * annotations do not say `readOnlyHint: true` answers **409 `approval-required`** unless the body
   * carries `approved: true`. Refusing costs a click; accepting silently is how an unattended call
   * rewrites a document — the assistant's "no approver ⇒ no write" rule at a boundary with no socket.
   */
  router.post('/apps/:id/tools/:tool', async (req: Request, res: Response) => {
    const disabled = refuseDisabled(res);
    if (disabled) return disabled;
    const id = appIdFrom(req, res);
    if (!id) return;

    const state = registry.state(id);
    if (state.state !== 'ready') return fail(res, state.lastError ?? 'Connect the app first.', 409);

    const requested = String(req.params['tool']);
    const tool = registry.toolFor(id, requested);
    if (!tool) return fail(res, `Unknown tool for ${id}: ${requested}`, 404);

    const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as Record<string, unknown>;
    const args = (typeof body['args'] === 'object' && body['args'] !== null ? body['args'] : {}) as Record<
      string,
      unknown
    >;

    /**
     * The decision comes from the tool's own declaration, exactly as the agent loop asks it.
     *
     * The refusal is prefixed `approval-required` because the error envelope is a **message**, not a
     * code (`fail` takes a string, like every other route here) — and a caller that has to tell this
     * refusal from "the app failed" needs something to match.
     */
    if (craftToolNeedsApproval(tool) && body['approved'] !== true) {
      return fail(
        res,
        `approval-required — “${tool.title ?? tool.name}” can change the document. Resend with { "approved": true } to run it.`,
        409,
      );
    }

    try {
      const result = await registry.callTool(id, tool.name, args);
      return respond(res, { result });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.warn(`Craft tool call failed: ${id}/${tool.name} — ${message}`);
      return fail(res, message, 502);
    }
  });

  return router;
}
