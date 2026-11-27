import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { AppSettings } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the settings routes.
 *
 * The record is a single JSON blob behind one `PUT`, so the interesting half is
 * the **validator**: without it the body is trusted end to end, and an imported
 * config JSON can write a `theme` outside the union, a non-string endpoint, or an
 * unknown key that then sits in the store for ever. Every branch pinned here is a
 * value the Settings panel could not render.
 *
 * The other half is the *shape* of the record itself: `defaultParams` used to be
 * seeded here and read by nothing (each generator panel seeds its own parameters
 * from the shared `DEFAULT_*_PARAMS`), so its absence is pinned rather than
 * assumed. See `docs/settings.md`.
 */
let app: Express;
let root: string;

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-settings-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;

  const { initializeDatabase } = await import('../../db/index.js');
  initializeDatabase();
  const { createSettingsRouter } = await import('./settings.js');

  app = express();
  app.use(express.json());
  app.use('/api/settings', createSettingsRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** The stored record, as the API reports it. */
async function getSettings(): Promise<AppSettings> {
  const res = await apiRequest(app).get('/api/settings').expect(200);
  return res.body.data as AppSettings;
}

describe('GET /api/settings', () => {
  it('returns the seeded record with the endpoints the app reads', async () => {
    const settings = await getSettings();

    expect(settings.theme).toBe('dark');
    expect(settings.runtimes.ollama).toBe('http://localhost:11434');
    expect(settings.runtimes.comfyui).toBe('http://localhost:8188');
    expect(settings.outputDir).toBeTruthy();
  });

  it('serves only the runtime keys its own write path accepts', async () => {
    // A store written by an older build can hold a runtime key this version does not know (the report that
    // produced this test: `runtimes.whisper`). Serving it is what made every save fail, because the Servers
    // panel spreads this object back into a PUT — so the read has to reduce it to the write schema.
    const { appSettingsRepository } = await import('../../services/repositories/index.js');
    const current = appSettingsRepository.get()!;
    appSettingsRepository.save({
      ...current,
      runtimes: {
        ...current.runtimes,
        // The keys a *store* can hold that this build does not serve.
        ...({ whisper: 'http://localhost:9000', openaiCompatible: 'http://127.0.0.1:8080' } as Record<string, string>),
      } as AppSettings['runtimes'],
    });

    const settings = await getSettings();

    expect(settings.runtimes.openaiCompatible).toBe('http://127.0.0.1:8080');
    expect(settings.runtimes).not.toHaveProperty('whisper');
    // The same rule for a supervised service id this build no longer knows.
    const withRetiredService = appSettingsRepository.get()!;
    appSettingsRepository.save({
      ...withRetiredService,
      runtimeProcesses: {
        ...(withRetiredService.runtimeProcesses ?? {}),
        ...({ 'retired-service': { command: 'x', cwd: '', autoStart: false, restartOnCrash: false } } as Record<
          string,
          unknown
        >),
      } as AppSettings['runtimeProcesses'],
    });
    expect(Object.keys((await getSettings()).runtimeProcesses ?? {})).not.toContain('retired-service');

    // …and the reduced object is accepted again, which is the round trip that broke.
    await apiRequest(app).put('/api/settings').send({ runtimes: settings.runtimes }).expect(200);
  });

  it('does not carry the retired defaultParams block', async () => {
    const settings = await getSettings();

    expect('defaultParams' in settings).toBe(false);
  });
});

describe('PUT /api/settings', () => {
  it('stores a theme within the union', async () => {
    const res = await apiRequest(app).put('/api/settings').send({ theme: 'dark' }).expect(200);

    expect(res.body.data.theme).toBe('dark');
    expect((await getSettings()).theme).toBe('dark');
  });

  it('refuses a theme outside the union', async () => {
    const res = await apiRequest(app).put('/api/settings').send({ theme: 'purple' }).expect(400);

    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/theme must be one of: light, dark, system/);
  });

  it('stores a custom System accent and can clear it', async () => {
    await apiRequest(app)
      .put('/api/settings')
      .send({ customTheme: { accent: '#112233' } })
      .expect(200);
    expect((await getSettings()).customTheme).toEqual({ accent: '#112233' });

    await apiRequest(app).put('/api/settings').send({ customTheme: null }).expect(200);
    expect((await getSettings()).customTheme).toBeNull();
  });

  it('refuses a custom accent that is not a 6-digit hex colour', async () => {
    const res = await apiRequest(app)
      .put('/api/settings')
      .send({ customTheme: { accent: 'purple' } })
      .expect(400);

    expect(res.body.error).toMatch(/customTheme\.accent/);
  });

  it('refuses an unknown key instead of storing it', async () => {
    // The exact shape an imported config file would carry.
    const res = await apiRequest(app)
      .put('/api/settings')
      .send({ defaultParams: { text: { temperature: 0.2 } } })
      .expect(400);

    expect(res.body.error).toMatch(/Unsupported setting: defaultParams/);
    expect('defaultParams' in (await getSettings())).toBe(false);
  });

  it('refuses a non-object body', async () => {
    const res = await apiRequest(app)
      .put('/api/settings')
      .send([{ theme: 'dark' }])
      .expect(400);

    expect(res.body.error).toMatch(/must be a JSON object/);
  });

  it('refuses runtimes that are not an object of strings', async () => {
    const notAnObject = await apiRequest(app).put('/api/settings').send({ runtimes: 'nope' }).expect(400);
    expect(notAnObject.body.error).toMatch(/runtimes must be an object/);

    const notAString = await apiRequest(app)
      .put('/api/settings')
      .send({ runtimes: { ollama: 5 } })
      .expect(400);
    expect(notAString.body.error).toMatch(/runtimes\.ollama must be a string/);

    const unknownField = await apiRequest(app)
      .put('/api/settings')
      .send({ runtimes: { a1111: 'x' } })
      .expect(400);
    expect(unknownField.body.error).toMatch(/runtimes has no field "a1111"/);
  });

  it('accepts a scheme-less endpoint, because Test connection is what reports it', async () => {
    // Refusing it here would block saving a section midway through an edit, and
    // would reject a value already in an existing store (the panel writes
    // `runtimes` wholesale).
    const res = await apiRequest(app)
      .put('/api/settings')
      .send({ runtimes: { ollama: '192.168.1.5:11434', comfyui: '', unsloth: '', unslothApiKey: '', qwen3Audio: '' } })
      .expect(200);

    expect(res.body.data.runtimes.ollama).toBe('192.168.1.5:11434');
  });

  it('merges a partial patch rather than replacing the record', async () => {
    await apiRequest(app)
      .put('/api/settings')
      .send({
        runtimes: { ollama: 'http://10.0.0.4:11434', comfyui: '', unsloth: '', unslothApiKey: '', qwen3Audio: '' },
      })
      .expect(200);

    await apiRequest(app).put('/api/settings').send({ theme: 'light' }).expect(200);

    const settings = await getSettings();
    expect(settings.theme).toBe('light');
    // Untouched keys survive — which is why the panel's patch is owned-only.
    expect(settings.runtimes.ollama).toBe('http://10.0.0.4:11434');
  });

  it('refuses a non-string modelsDir', async () => {
    const res = await apiRequest(app).put('/api/settings').send({ modelsDir: 5 }).expect(400);

    expect(res.body.error).toMatch(/modelsDir must be a string/);
  });
});

/**
 * `runtimeProcesses` — the per-service supervision config.
 *
 * Every branch here is a value the Servers panel's Configure tab could not render, or a
 * value the supervisor would have to guess at. The `autoStart: "false"` case is the one
 * worth naming: a truthy string reads as *on* to `if (config.autoStart)`, which is the
 * failure `docs/agents.md` documents for agent capabilities.
 */
describe('PUT /api/settings — runtimeProcesses', () => {
  it('stores a command, a working directory and the two flags', async () => {
    const res = await apiRequest(app)
      .put('/api/settings')
      .send({
        runtimeProcesses: {
          ollama: {
            command: 'ollama serve',
            cwd: '/opt/ollama',
            autoStart: true,
            restartOnCrash: true,
            healthIntervalSec: 15,
          },
        },
      })
      .expect(200);

    expect(res.body.data.runtimeProcesses.ollama).toEqual({
      command: 'ollama serve',
      cwd: '/opt/ollama',
      autoStart: true,
      restartOnCrash: true,
      healthIntervalSec: 15,
    });
    expect((await getSettings()).runtimeProcesses?.ollama?.command).toBe('ollama serve');
  });

  it('refuses a service the supervisor could never launch', async () => {
    // A built-in runs inside the server process; a config for it would be a setting with
    // no effect.
    const res = await apiRequest(app)
      .put('/api/settings')
      .send({ runtimeProcesses: { 'llama-cpp': { command: 'nope' } } })
      .expect(400);

    expect(res.body.error).toMatch(/runtimeProcesses has no service "llama-cpp"/);
  });

  it('refuses an unknown field rather than storing it', async () => {
    const res = await apiRequest(app)
      .put('/api/settings')
      .send({ runtimeProcesses: { ollama: { command: 'ollama serve', detached: true } } })
      .expect(400);

    expect(res.body.error).toMatch(/runtimeProcesses\.ollama has no field "detached"/);
  });

  it('refuses a non-boolean flag, which would read as "on"', async () => {
    const res = await apiRequest(app)
      .put('/api/settings')
      .send({ runtimeProcesses: { ollama: { autoStart: 'false' } } })
      .expect(400);

    expect(res.body.error).toMatch(/autoStart must be a boolean/);
  });

  it('refuses a relative working directory', async () => {
    const res = await apiRequest(app)
      .put('/api/settings')
      .send({ runtimeProcesses: { comfyui: { cwd: 'ComfyUI' } } })
      .expect(400);

    expect(res.body.error).toMatch(/cwd must be an absolute path/);
  });

  it('accepts an empty working directory, which means "inherit"', async () => {
    const res = await apiRequest(app)
      .put('/api/settings')
      .send({ runtimeProcesses: { comfyui: { command: 'python main.py', cwd: '' } } })
      .expect(200);

    expect(res.body.data.runtimeProcesses.comfyui.cwd).toBe('');
  });

  it('refuses a health interval outside the shared bounds', async () => {
    const tooSmall = await apiRequest(app)
      .put('/api/settings')
      .send({ runtimeProcesses: { ollama: { healthIntervalSec: 1 } } })
      .expect(400);
    expect(tooSmall.body.error).toMatch(/healthIntervalSec must be between 5 and 600/);

    const notAnInteger = await apiRequest(app)
      .put('/api/settings')
      .send({ runtimeProcesses: { ollama: { healthIntervalSec: 2.5 } } })
      .expect(400);
    expect(notAnInteger.body.error).toMatch(/must be an integer/);
  });

  it('refuses a command longer than the shared limit', async () => {
    const res = await apiRequest(app)
      .put('/api/settings')
      .send({ runtimeProcesses: { ollama: { command: 'x'.repeat(501) } } })
      .expect(400);

    expect(res.body.error).toMatch(/is longer than 500 characters/);
  });

  it('refuses a non-object block', async () => {
    const res = await apiRequest(app).put('/api/settings').send({ runtimeProcesses: 'ollama' }).expect(400);

    expect(res.body.error).toMatch(/runtimeProcesses must be an object/);
  });

  it('merges the block without touching the endpoints', async () => {
    await apiRequest(app)
      .put('/api/settings')
      .send({ runtimeProcesses: { unsloth: { command: 'unsloth studio', autoStart: false } } })
      .expect(200);

    const settings = await getSettings();
    expect(settings.runtimeProcesses?.unsloth?.command).toBe('unsloth studio');
    // The endpoints were seeded, not replaced by this patch.
    expect(settings.runtimes.ollama).toBeTruthy();
  });
});
