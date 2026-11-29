import express from 'express';
import helmet from 'helmet';
import { createApiRouter, apiTransportSecurity } from './routes/api.js';
import { createAdapterRegistry } from './adapters/index.js';
import { createRuntimeWatchdog } from './services/jobs/runtimeWatchdog.js';
import { createCalendarWatchdog } from './services/jobs/calendarWatchdog.js';
import { emitJobEvent } from './services/jobs/jobEvents.js';
import { calendarEventRepository } from './services/repositories/index.js';
import { appSettingsRepository } from './services/repositories/index.js';
import { resolveRuntimeEndpoints } from './services/runtimes/endpoints.js';
import { recordRuntimeTransition } from './services/runtimes/runtimeEventRecorder.js';
import { initializeDatabase } from './db/index.js';
import { modelDownloadManager } from './services/modelDownloadManager.js';
import { config } from './config.js';
import { modelsRootsFor } from './services/modelsDir.js';
import { apiCors } from './services/apiCors.js';
import { transportSecurity, WEBHOOK_BODY_LIMIT, WEBHOOK_TRIGGER_PATH } from './services/transportSecurity.js';
import { httpLogger } from './services/logger.js';

import { emailAIService } from './services/email/index.js';
import { emailSyncService } from './services/email/index.js';
import { channelService } from './services/channels/index.js';
import { importSeedBundle } from './seed/importer.js';
import { defined } from '@lofiaistudio/shared';
import { serveWeb } from './services/serveWeb.js';
// ... existing imports

export function createApp() {
  // Initialize database
  initializeDatabase();

  // Apply the shipped defaults: skills and workflows authored as files under `defaults/`. Runs
  // after the seed so a bundle file can be reconciled against a store that already exists, and
  // never throws — a skipped file is reported in Activity and at `GET /api/seed/status`.
  importSeedBundle();

  // Resume any model downloads interrupted by a previous shutdown
  modelDownloadManager.resumeInterruptedDownloads();

  // Create Express app
  const app = express();

  // Middleware
  //
  // Request logging comes first so a rejected request is still recorded: a flood of
  // 401s from a page guessing the port is exactly what an operator wants to see.
  // The `req` serializer logs method, path and address only — never headers or the
  // query string, where the launch and session tokens travel.
  app.use(httpLogger());

  // CORS runs **before** the transport gate. A browser preflight carries no credential by
  // design, so a gate in front of CORS would answer 401 to the question and the actual
  // request would never be sent. The same middleware is mounted by `createApiRouter`, so a
  // router mounted on its own behaves like the real app. See `services/apiCors.ts`.
  app.use(apiCors());

  // Host + Origin allowlists for every route, before anything else can run.
  app.use(transportSecurity({ requireToken: false }));

  // **The API's token gate runs before any body is parsed.**
  //
  // It is mounted again inside `routes/api.ts` (where the integration tests mount it), but
  // this earlier copy is what stops an unauthenticated caller making the server buffer a
  // 50 MB body before answering 401 — S-6 in `docs/refactor/16-security-audit.md`. The
  // overlap is a handful of string comparisons and a `timingSafeEqual`.
  //
  // **The same factory, not a fresh default.** These two mounts must accept the same
  // credentials; when they did not, a paired phone's session was refused here before the
  // router's device-credential hook could accept it.
  app.use('/api', apiTransportSecurity());

  // Security headers. Two departures from the defaults, both because this process
  // serves JSON and media rather than documents:
  //  - no CSP: there is no HTML here for a policy to protect (the web app owns its
  //    own, in dev and in a packaged build), and a default policy on media responses
  //    is noise;
  //  - `cross-origin` resource policy: images and video are fetched cross-origin by
  //    design (the dev server on :5173, or an Electron window), and the default
  //    `same-origin` would block every preview.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  // CORS is mounted above, before the transport gate; a packaged build is same-origin and
  // the native shell is the cross-origin case that ordering exists for.

  /**
   * The webhook trigger takes a **smaller** body than the rest of the API.
   *
   * It is mounted before the global parser so it parses first: `express.json` skips a request
   * whose body it has already seen, so a 1 MB limit declared on the route would never run
   * behind a 50 MB one. The body becomes a stored run `input` and is rendered in the Jobs
   * drawer, which is why it gets its own bound (S-11).
   */
  app.use(WEBHOOK_TRIGGER_PATH, express.json({ limit: WEBHOOK_BODY_LIMIT }));
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // Create adapter registry. Endpoints resolve **environment → stored settings → each
  // adapter's own default**, the rule `services/runtimes/endpoints.ts` owns. Before that
  // module existed only the environment was consulted, so an endpoint edited in Settings
  // wrote a field no reader consumed.
  const endpoints = resolveRuntimeEndpoints(config.runtimeEndpoints, appSettingsRepository.get()?.runtimes);
  // Weights are read from the user's models root **first**, then from the shipped bundle
  // (`defaults/models/...`), so a default that ships with the repo works on a fresh install and a
  // downloaded copy of the same file still wins.
  const textRoots = modelsRootsFor('text');
  const audioRoots = modelsRootsFor('audio');
  const adapterRegistry = createAdapterRegistry({
    ...(endpoints.ollama ? { ollamaEndpoint: endpoints.ollama } : {}),
    ...(endpoints.comfyui ? { comfyuiEndpoint: endpoints.comfyui } : {}),
    ...(endpoints.unsloth ? { unslothEndpoint: endpoints.unsloth } : {}),
    ...(endpoints.unslothApiKey ? { unslothApiKey: endpoints.unslothApiKey } : {}),
    ...(endpoints.qwen3Audio ? { qwen3AudioEndpoint: endpoints.qwen3Audio } : {}),
    ...(endpoints.openaiCompatible ? { openaiCompatibleEndpoint: endpoints.openaiCompatible } : {}),
    // Managed weights live in the configurable models root (default
    // `~/.lofiaistudio/models`); the built-in engines capture it at startup, so
    // a change takes effect on the next server start.
    // `textRoots` always has a primary, but the compiler cannot know that: spread only when set.
    ...(textRoots[0] ? { llamaCppModelsDir: textRoots[0] } : {}),
    ...(textRoots.length > 1 ? { llamaCppExtraModelsDirs: textRoots.slice(1) } : {}),
    ...(audioRoots[0] ? { transformersModelsDir: audioRoots[0] } : {}),
    ...(audioRoots.length > 1 ? { transformersExtraModelsDirs: audioRoots.slice(1) } : {}),
  });

  // Wire up AI email service to use the adapter registry
  const defaultTextModel = config.defaultTextModel;
  emailAIService.setAdapterRegistry(adapterRegistry, defaultTextModel || undefined);
  emailSyncService.setAdapterRegistry(adapterRegistry, defaultTextModel || undefined);

  // Channel relays answer through the same registry, so a channel can reply from
  // a local runtime or a cloud provider without either being special-cased.
  channelService.configure(adapterRegistry, { ...defined('defaultModel', defaultTextModel || undefined) });

  // API routes
  app.use('/api', createApiRouter(adapterRegistry));

  /**
   * The runtime watchdog: emits `runtime.offline` / `runtime.online` when a runtime's status
   * *changes*, which is what a job listening for it needs. Started after the API router, because the
   * dispatcher it emits into is installed there.
   *
   * Its interval is unref'd, so it is never the reason the process stays alive, and the first tick is
   * a baseline rather than a transition — a server started with a runtime down does not report that
   * the runtime "went offline".
   */
  createRuntimeWatchdog({
    getStatuses: () => adapterRegistry.getStatuses(),
    emit: emitJobEvent,
    // The same edge, recorded: a runtime's history is what the Servers panel's Events list
    // and incidents figure read, and it has to exist whether or not any job listens.
    onTransition: (transition) => {
      recordRuntimeTransition(transition);
    },
  }).start();

  /**
   * The calendar watchdog: emits `calendar.event.starting` **once**, ten minutes before an event
   * begins. Started beside the runtime watchdog for the same reason — it is a source, and a source
   * needs the dispatcher the API router installs.
   */
  createCalendarWatchdog({
    listEvents: () => calendarEventRepository.list(),
    emit: emitJobEvent,
  }).start();

  // Health check
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Serve the built web app (if a build exists) as the document origin. Mounted
  // last so the SPA fallback can never shadow an `/api` route; the document and
  // assets are token-exempt but still pass the app-wide Host/Origin guard.
  serveWeb(app);

  return { app, adapterRegistry };
}
