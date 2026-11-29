import express, { Router, type RequestHandler, type Response } from 'express';
import { defined } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../adapters/index.js';
import { createApiRouteHelpers } from './api/context.js';
import { registerApiRoutes } from './api/registerApiRoutes.js';
import { createWorkflowServices } from './api/workflowRunner.js';
import { installStudioSkillExecutor } from '../services/skills/studioSkillExecutor.js';
import { createJobEventDispatcher } from '../services/jobs/jobEventDispatcher.js';
import { emitJobEvent, installJobEvents } from '../services/jobs/jobEvents.js';
import { createStorageRouter } from './api/storage.js';
import { createChatRouter, createFolderRouter } from './api/chat.js';
import { createCloudProvidersRouter } from './api/cloudProviders.js';
import { createAuthRouter } from './api/auth.js';
import { createCodeRouter } from './api/code.js';
import { codeWorkspaces } from '../services/codeWorkspaces.js';
import { createOrganizationsRouter } from './api/organizations.js';
import { createOrganizationMembersRouter } from './api/organizationMembers.js';
import { createUserSessionsRouter } from './api/userSessions.js';
import { createUsersRouter } from './api/users.js';
import { createRolesRouter } from './api/roles.js';
import { createSecurityRouter } from './api/security.js';
import { createMobileRouter } from './api/mobile.js';
import { requireAdminWhenEnforced, bearerTokenFrom, enforceApiTokenScope } from './api/authMiddleware.js';
import { resolveBearerCredential } from '../services/auth/credentials.js';
import { getCloudAdapterRegistry } from '../services/cloudProviderRegistry.js';
import { resolveComfyUIOutputDir } from '../services/comfyuiPaths.js';
import { resolveUnslothStudioRoot } from '../services/unslothPaths.js';
import { modelContentTypeFor } from '../services/outputMimeTypes.js';
import { outputsDir } from '../services/paths.js';
import { existsSync } from 'fs';
import { apiCors } from '../services/apiCors.js';
import { transportSecurity } from '../services/transportSecurity.js';
import { config } from '../config.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('api');

/** Static options applied to both output mounts so 3D files serve correctly. */
const outputStaticOptions = {
  setHeaders: (res: Response, filePath: string) => {
    const type = modelContentTypeFor(filePath);
    if (type) res.setHeader('Content-Type', type);
  },
};

/**
 * The transport gate the API mounts, defined **once**.
 *
 * It is mounted twice — app-wide on `/api` (`app.ts`, so the real server enforces it) and by
 * `createApiRouter` (so integration tests that mount only the router are covered by the same
 * rule). The two must agree, and they did not: the app-level mount kept the launcher-token-only
 * default, so a paired phone was refused *before* the router's device-credential hook could
 * accept it. A unit test of the hook could not see that, because each mount was individually
 * correct; only the end-to-end smoke (`scripts/mobile-smoke.mjs`) did.
 */
export function apiTransportSecurity(): RequestHandler {
  return transportSecurity({
    acceptsDeviceCredential: (req) => Boolean(resolveBearerCredential(bearerTokenFrom(req))),
  });
}

export function createApiRouter(adapterRegistry: AdapterRegistry): Router {
  const router = Router();

  // CORS for the dev server and the native app shell. Mounted **before** the transport gate
  // for the same reason `app.ts` does it: a browser preflight carries no credential by
  // design, and the gate would answer 401 to the question. The real request is still gated.
  router.use(apiCors());

  // Localhost transport security: every /api request must carry the launcher's
  // token, and its Host/Origin must be allowlisted (media under /api/files, `/health` and the
  // credential-establishing auth routes are exempt — see services/transportSecurity.ts).
  // Enforced here as well as in `app.ts` so the routers the integration tests mount are covered
  // by the same rule; both use the shared factory, because two gates with different options is
  // how a paired device was refused before it reached this router.
  router.use(apiTransportSecurity());

  // A `read`-scoped API token must not mutate anything **anywhere**, including the collection
  // routes that intentionally do not require authentication. Mounted right after the transport
  // gate so it sees the same credential that gate accepted.
  router.use(enforceApiTokenScope);

  // Build the shared cloud adapter registry from stored API keys. The
  // instance is stable and refreshed in place when keys change, so the routes
  // and the WebSocket server always see current credentials.
  const cloudAdapterRegistry = getCloudAdapterRegistry();

  const helpers = createApiRouteHelpers(router);
  const workflowServices = createWorkflowServices(
    adapterRegistry,
    {
      now: helpers.now,
      addActivity: helpers.addActivity,
      emit: emitJobEvent,
    },
    cloudAdapterRegistry,
  );

  /**
   * Install the job-event dispatcher.
   *
   * It runs jobs through the *same* `runWorkflow` every other surface uses, so a job started by an
   * event writes its run row, its activity row and its usage exactly like a manual one. `emitJobEvent`
   * is late-bound — it reads the installed dispatcher when called, not when this line runs — which is
   * what lets the workflow runner emit from inside a run the dispatcher itself started.
   */
  installJobEvents(createJobEventDispatcher({ adapterRegistry, runWorkflow: workflowServices.runWorkflow }));

  /**
   * Install the Studio skill executor.
   *
   * Same seam as `installJobEvents`, for the same reason: it needs the live adapter registry and
   * the one workflow runner, and both are built here. Late-bound means the agent tool path and a
   * workflow's `skill` node can call it without either threading those two dependencies down
   * through the websocket and the runner.
   */
  installStudioSkillExecutor({ adapterRegistry, runWorkflow: workflowServices.runWorkflow });

  registerApiRoutes({
    router,
    adapterRegistry,
    cloudAdapterRegistry,
    ...helpers,
    ...workflowServices,
  });

  // Accounts & auth routes (status / register / login / logout / me / password)
  router.use('/auth', createAuthRouter());

  // Code editor workspace routes. The **first** workspace is the outputs directory, which the
  // `/files/lofiaistudio` static mount serves — that is what lets its entries carry a real
  // `mediaUrl`. The rest are the other storage sources and this repository, each attributed to a
  // project; a root before the mount (the repo) serves no media and says so.
  router.use('/code', createCodeRouter({ root: outputsDir(), workspaces: codeWorkspaces() }));

  // Users, organizations, roles and the security policy — admin-only **once accounts exist**.
  //
  // The gate is mounted unconditionally and reads `settings.auth.enabled` per request,
  // because that flag is a runtime state: registering the first account turns it on. A
  // boot-time branch here meant a fresh install kept all six routers open until the
  // process restarted, which is S-4 in `docs/refactor/16-security-audit.md`. The policy is
  // gated with the rest because it can *lower the password floor*, which is why it is not a
  // field on the (ungated) `PUT /api/settings` surface.
  router.use('/users', requireAdminWhenEnforced);
  router.use('/organizations', requireAdminWhenEnforced);
  router.use('/organizationMembers', requireAdminWhenEnforced);
  router.use('/userSessions', requireAdminWhenEnforced);
  router.use('/roles', requireAdminWhenEnforced);
  router.use('/security', requireAdminWhenEnforced);
  router.use('/users', createUsersRouter());
  router.use('/organizations', createOrganizationsRouter());
  router.use('/organizationMembers', createOrganizationMembersRouter());
  router.use('/userSessions', createUserSessionsRouter());
  router.use('/roles', createRolesRouter());
  router.use('/security', createSecurityRouter());

  // Mobile access: where a phone can reach this Studio, and the pairing that mints its
  // credential. Authenticated per caller (it mints a token for *them*), and the transport gate
  // above already accepts that token — see `docs/context/mobile.md`.
  router.use('/mobile', createMobileRouter());

  // Workflow ComfyUI manifest + the rest of the workflow surface live in
  // `registerApiRoutes` (see workflows.ts).

  // Cloud providers routes
  router.use('/cloud-providers', createCloudProvidersRouter());

  // Storage routes
  router.use('/storage', createStorageRouter());

  // Chat session/message CRUD
  router.use('/chat', createChatRouter({ adapterRegistry, ...defined('defaultModel', config.defaultTextModel) }));
  router.use('/chat/folders', createFolderRouter());

  // Static file serving for output directories
  const lofiaistudioOutputs = outputsDir();
  if (existsSync(lofiaistudioOutputs)) {
    // One mount per source, under the id the Storage panel and `mediaUrlFor` use. There used
    // to be a second mount spelling the id `lofoaistudio` — a typo, kept as a "bookmark"
    // alias that no URL ever produced (B-6). A second path to the same directory is a second
    // thing to keep in sync and a second surface to reason about, so it is gone.
    router.use('/files/lofiaistudio', express.static(lofiaistudioOutputs, outputStaticOptions));
  }
  const comfyuiOutput = resolveComfyUIOutputDir();
  if (existsSync(comfyuiOutput)) {
    log.info(`Serving ComfyUI output from: ${comfyuiOutput}`);
    router.use('/files/comfyui', express.static(comfyuiOutput, outputStaticOptions));
  } else {
    log.info('ComfyUI output directory not found at any known location');
  }

  // Unsloth Desktop persisted media (images/videos/audio) — backs the Storage
  // panel's `unsloth` source and any previews served from it.
  const unslothRoot = resolveUnslothStudioRoot();
  if (existsSync(unslothRoot)) {
    log.info(`Serving Unsloth output from: ${unslothRoot}`);
    router.use('/files/unsloth', express.static(unslothRoot, outputStaticOptions));
  } else {
    log.info('Unsloth studio directory not found at any known location');
  }

  return router;
}
