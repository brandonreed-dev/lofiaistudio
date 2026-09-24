import express from 'express';
import cors from 'cors';
import { createApiRouter } from './routes/api.js';
import { createAdapterRegistry } from './adapters/index.js';
import { initializeDatabase } from './db/index.js';
import { modelDownloadManager } from './services/modelDownloadManager.js';
// DEFAULT_RUNTIME_ENDPOINTS intentionally not imported at top-level to avoid heavy module resolution during tests. Use env fallbacks below.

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
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true,
  }));
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // Create adapter registry
  const adapterRegistry = createAdapterRegistry({
    // Leave undefined to use adapter defaults; only override when explicitly provided.
    ...(process.env.OLLAMA_ENDPOINT ? { ollamaEndpoint: process.env.OLLAMA_ENDPOINT } : {}),
    ...(process.env.COMFYUI_ENDPOINT ? { comfyuiEndpoint: process.env.COMFYUI_ENDPOINT } : {}),
    ...(process.env.UNSLOTH_ENDPOINT ? { unslothEndpoint: process.env.UNSLOTH_ENDPOINT } : {}),
    ...(process.env.UNSLOTH_API_KEY ? { unslothApiKey: process.env.UNSLOTH_API_KEY } : {}),
    ...(process.env.QWEN3_AUDIO_ENDPOINT ? { qwen3AudioEndpoint: process.env.QWEN3_AUDIO_ENDPOINT } : {}),
  });

  // Wire up AI email service to use the adapter registry
  const defaultTextModel = process.env.DEFAULT_TEXT_MODEL || '';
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