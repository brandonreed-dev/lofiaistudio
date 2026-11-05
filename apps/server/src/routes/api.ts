import express, { Router, type Response } from 'express';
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
import { requireAuth, requireRole } from './api/authMiddleware.js';
import { getCloudAdapterRegistry } from '../services/cloudProviderRegistry.js';
import { resolveComfyUIOutputDir } from '../services/comfyuiPaths.js';
import { resolveUnslothStudioRoot } from '../services/unslothPaths.js';
import { modelContentTypeFor } from '../services/outputMimeTypes.js';
import { outputsDir } from '../services/paths.js';
import { existsSync } from 'fs';
import { settingsRepository } from '../services/repositories/index.js';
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

export function createApiRouter(adapterRegistry: AdapterRegistry): Router {
  const router = Router();

  // Localhost transport security: every /api request must carry the launcher's
  // token, and its Host/Origin must be allowlisted (media under /api/files and
  // /health are exempt — see services/transportSecurity.ts). Enforced here rather
  // than in `app.ts` so it also covers the routers the integration tests mount.
  router.use(transportSecurity());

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

  // Users, organizations, roles and the security policy — admin-only when auth is
  // enforced. The policy is gated because it can *lower the password floor*, which
  // is why it is not a field on the (ungated) `PUT /api/settings` surface.
  const enforceAuth = settingsRepository.get<boolean>('auth.enabled') === true;
  if (enforceAuth) {
    router.use('/users', requireAuth, requireRole('owner', 'admin'));
    router.use('/organizations', requireAuth, requireRole('owner', 'admin'));
    router.use('/organizationMembers', requireAuth, requireRole('owner', 'admin'));
    router.use('/userSessions', requireAuth, requireRole('owner', 'admin'));
    router.use('/roles', requireAuth, requireRole('owner', 'admin'));
    router.use('/security', requireAuth, requireRole('owner', 'admin'));
  }
  router.use('/users', createUsersRouter());
  router.use('/organizations', createOrganizationsRouter());
  router.use('/organizationMembers', createOrganizationMembersRouter());
  router.use('/userSessions', createUserSessionsRouter());
  router.use('/roles', createRolesRouter());
  router.use('/security', createSecurityRouter());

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
    // `/files/lofiaistudio` matches the Storage panel's source id; the
    // `/files/lofoaistudio` spelling is kept as an alias so previously
    // bookmarked URLs (and cached previews) keep working.
    router.use('/files/lofiaistudio', express.static(lofiaistudioOutputs, outputStaticOptions));
    router.use('/files/lofoaistudio', express.static(lofiaistudioOutputs, outputStaticOptions));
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
