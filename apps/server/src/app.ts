import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createApiRouter } from './routes/api.js';
import { createAdapterRegistry } from './adapters/index.js';
import { initializeDatabase } from './db/index.js';
import { modelDownloadManager } from './services/modelDownloadManager.js';
import { config } from './config.js';
import { modelsDirFor } from './services/modelsDir.js';
import { transportSecurity } from './services/transportSecurity.js';
import { httpLogger } from './services/logger.js';

import { emailAIService } from './services/email/index.js';
import { emailSyncService } from './services/email/index.js';
import { channelService } from './services/channels/index.js';
import { defined } from '@lofiaistudio/shared';
// ... existing imports

export function createApp() {
  // Initialize database
  initializeDatabase();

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

  // Host + Origin allowlists for every route, before anything else can run. The
  // launch token is enforced where the API is mounted (`routes/api.ts`), which is
  // also where the integration tests mount it — see services/transportSecurity.ts.
  app.use(transportSecurity({ requireToken: false }));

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

  app.use(
    cors({
      origin: config.frontendUrl,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // Create adapter registry. Only endpoints the operator explicitly configured
  // are forwarded; `undefined` leaves each adapter's own default in place.
  const { runtimeEndpoints } = config;
  const adapterRegistry = createAdapterRegistry({
    ...(runtimeEndpoints.ollama ? { ollamaEndpoint: runtimeEndpoints.ollama } : {}),
    ...(runtimeEndpoints.comfyui ? { comfyuiEndpoint: runtimeEndpoints.comfyui } : {}),
    ...(runtimeEndpoints.unsloth ? { unslothEndpoint: runtimeEndpoints.unsloth } : {}),
    ...(runtimeEndpoints.unslothApiKey ? { unslothApiKey: runtimeEndpoints.unslothApiKey } : {}),
    ...(runtimeEndpoints.qwen3Audio ? { qwen3AudioEndpoint: runtimeEndpoints.qwen3Audio } : {}),
    // Managed weights live in the configurable models root (default
    // `~/.lofiaistudio/models`); the built-in engines capture it at startup, so
    // a change takes effect on the next server start.
    llamaCppModelsDir: modelsDirFor('text'),
    transformersModelsDir: modelsDirFor('audio'),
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

  // Health check
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  return { app, adapterRegistry };
}
