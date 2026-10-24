import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * Tests for the runtime-service wiring.
 *
 * It was at 25%: `endpoints.ts`, `processSupervisor.ts` and the recorder all have their
 * own suites, and what nothing covered was this module — which is the one place that
 * supplies the *real* dependencies and the accessors the routes read. The supervisor's
 * injected closures (`readConfig`, `endpointFor`, `emitEvent`) are only reachable by
 * launching a process, so they are not driven here; everything the routes call is.
 */
let wiring: typeof import('./index.js');
let repos: typeof import('../repositories/index.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-runtimes-index-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  delete process.env.OLLAMA_ENDPOINT;
  delete process.env.COMFYUI_ENDPOINT;
  wiring = await import('./index.js');
  repos = await import('../repositories/index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

describe('currentRuntimeEndpoints', () => {
  it('falls back to the shared defaults when nothing is configured', () => {
    const endpoints = wiring.currentRuntimeEndpoints();

    // `openai-compatible` is the one with no default: absent means "not configured", which
    // is why the adapter makes no network call at all until it is pointed somewhere.
    expect(endpoints.ollama).toBeTruthy();
    expect(endpoints.comfyui).toBeTruthy();
    expect(endpoints.openaiCompatible).toBeUndefined();
  });

  it('prefers the stored settings record over the default', () => {
    repos.appSettingsRepository.save({ runtimes: { ollama: 'http://stored.test:11434' } } as never);

    expect(wiring.currentRuntimeEndpoints().ollama).toBe('http://stored.test:11434');

    repos.appSettingsRepository.save({} as never);
  });

  it('re-reads the stored record on every call, so a Settings edit takes effect', () => {
    // Not cached: the runtimes route calls this before every status read, which is what
    // makes an endpoint edited in Settings believed without a server restart. (Environment
    // precedence is `resolveRuntimeEndpoints`' own rule, pinned in `endpoints.test.ts`.)
    repos.appSettingsRepository.save({ runtimes: { ollama: 'http://first.test:11434' } } as never);
    expect(wiring.currentRuntimeEndpoints().ollama).toBe('http://first.test:11434');

    repos.appSettingsRepository.save({ runtimes: { ollama: 'http://second.test:11434' } } as never);
    expect(wiring.currentRuntimeEndpoints().ollama).toBe('http://second.test:11434');

    repos.appSettingsRepository.save({} as never);
  });
});

describe('currentServiceEndpoint', () => {
  it('resolves a service through the same rule its adapter uses', () => {
    repos.appSettingsRepository.save({ runtimes: { comfyui: 'http://comfy.test:8188' } } as never);

    try {
      expect(wiring.currentServiceEndpoint('comfyui')).toBe('http://comfy.test:8188');
    } finally {
      repos.appSettingsRepository.save({} as never);
    }
  });

  it('reports nothing for a built-in service, which has no endpoint key', () => {
    expect(wiring.currentServiceEndpoint('llama-cpp')).toBeUndefined();
  });
});

describe('supervised lifecycle', () => {
  it('starts the services configured to auto-start', async () => {
    const spy = vi.spyOn(wiring.runtimeSupervisor, 'startAutoStart').mockResolvedValue(undefined);

    await wiring.startSupervisedRuntimes();

    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('stops everything Studio launched', async () => {
    // Called on shutdown *before* the HTTP server closes: a surviving child keeps its port
    // and the event loop alive.
    const spy = vi.spyOn(wiring.runtimeSupervisor, 'stopAll').mockResolvedValue(undefined);

    await wiring.stopSupervisedRuntimes();

    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('reads the stored process config through the settings record, and refuses without one', () => {
    // `start` is the reachable path into this module's `readConfig` closure: it consults the
    // record and refuses **before** spawning anything, which is the rule the supervisor
    // documents ("nothing is spawned without a stored command"). The remaining two closures
    // (`endpointFor`, `emitEvent`) are only reachable from a real launch.
    process.env.LOFIAISTUDIO_SUPERVISOR = '1';
    repos.appSettingsRepository.save({} as never);

    try {
      expect(() => wiring.runtimeSupervisor.start('ollama')).toThrow(/No launch command/);
    } finally {
      delete process.env.LOFIAISTUDIO_SUPERVISOR;
    }
  });
});
