import express from 'express';
import cors from 'cors';
import { createApiRouter } from './routes/api.js';
import { createAdapterRegistry } from './adapters/index.js';
import { initializeDatabase } from './db/index.js';
import { modelDownloadManager } from './services/modelDownloadManager.js';
import { config } from './config.js';

import { emailAIService } from './services/email/index.js';
import { emailSyncService } from './services/email/index.js';
// ... existing imports

export function createApp() {
  // Initialize database
  initializeDatabase();

  // Resume any model downloads interrupted by a previous shutdown
  modelDownloadManager.resumeInterruptedDownloads();

  // Create Express app
  const app = express();

  // Middleware
  app.use(cors({
    origin: config.frontendUrl,
    credentials: true,
  }));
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
  });

  // Wire up AI email service to use the adapter registry
  const defaultTextModel = config.defaultTextModel;
  emailAIService.setAdapterRegistry(adapterRegistry, defaultTextModel || undefined);
  emailSyncService.setAdapterRegistry(adapterRegistry, defaultTextModel || undefined);

  // API routes
  app.use('/api', createApiRouter(adapterRegistry));

  // Health check
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  return { app, adapterRegistry };
}