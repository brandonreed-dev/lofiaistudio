import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, describe, expect, it } from 'vitest';

const configDir = mkdtempSync(join(tmpdir(), 'lofi-studio-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

import { vi } from 'vitest';
import { cleanupIsolatedStore } from './test-utils/cleanupStore.js';
import { apiRequest } from './test-utils/transportAuth.js';

// Mock the shared package for tests to avoid requiring the built package during test discovery
vi.mock('@lofiaistudio/shared', async (importOriginal) => ({
  // Keep the real package (constants, provider policy, types) and stub only the
  // response converters this suite drives through the routes. Spreading the
  // original means a new export in `@lofiaistudio/shared` can never break this
  // file with "No <name> export is defined on the mock".
  ...(await importOriginal<typeof import('@lofiaistudio/shared')>()),
  audioSpeechToRequest: () => ({}),
  audioTranscriptionToRequest: () => ({}),
  chatToResponseRequest: () => ({}),
  completionToResponseRequest: () => ({}),
  imageToResponseRequest: () => ({}),
  responseImages: () => [],
  responseOutputText: () => '',
  responseVideo: () => '',
  videoToResponseRequest: () => ({}),
}));

const { createApp } = await import('./app');

describe('createApp', () => {
  afterAll(async () => {
    await cleanupIsolatedStore(configDir);
  });

  it('serves health and settings without touching the user config dir', async () => {
    const { app } = createApp();

    await apiRequest(app)
      .get('/health')
      .expect(200)
      .expect((res) => {
        expect(res.body.status).toBe('ok');
      });

    await apiRequest(app)
      .get('/api/settings')
      .expect(200)
      .expect((res) => {
        expect(res.body.success).toBe(true);
      });
  });

  it('serves host resource readings through the API router', async () => {
    // The route test mounts the router on its own; this one proves the real
    // composition root mounts `/api/system` and that the OS reads work here.
    const { app } = createApp();

    const res = await apiRequest(app).get('/api/system/resources').expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data.memory.totalBytes).toBeGreaterThan(0);
    expect(res.body.data.memory.usedBytes).toBeLessThanOrEqual(res.body.data.memory.totalBytes);
    expect(res.body.data.cpu.cores).toBeGreaterThan(0);
    expect(typeof res.body.data.sampledAt).toBe('string');
  });
});
