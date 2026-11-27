import { describe, expect, it } from 'vitest';
import {
  isSupervisableService,
  RUNTIME_DISCOVERY_CANDIDATES,
  RUNTIME_LABELS,
  RUNTIME_PROCESS_LIMITS,
  RUNTIME_SERVICES,
  SERVICE_FOR_RUNTIME,
  SUPERVISABLE_SERVICE_IDS,
  serviceById,
  serviceForRuntime,
  type RuntimeEndpointKey,
  type RuntimeServiceId,
} from './index.js';
import type { AppSettings, RuntimeType } from './index.js';

/**
 * The service table.
 *
 * What is pinned here is the property the rest of the feature depends on: **every
 * adapter belongs to exactly one service**, and the service a supervisor may launch is
 * never a built-in. A new `RuntimeType` without an entry would render as a runtime the
 * Servers panel can say nothing about, which is the failure this test exists to catch.
 */

const ALL_RUNTIMES: readonly RuntimeType[] = [
  'ollama',
  'llama-cpp',
  'transformers',
  'comfyui',
  'unsloth',
  'qwen3-asr',
  'qwen3-tts',
  'openai-compatible',
];

/** Declared here so both directions of the settings-key agreement can be checked. */
const ENDPOINT_KEYS: readonly RuntimeEndpointKey[] = [
  'ollama',
  'comfyui',
  'unsloth',
  'unslothApiKey',
  'qwen3Audio',
  'openaiCompatible',
];

/**
 * Compile-time proof that the two key lists agree.
 *
 * `ENDPOINT_KEYS` must be assignable to the settings record's keys (below), and this must
 * be `never` — so a key added to `AppSettings['runtimes']` without a matching entry in
 * `RuntimeEndpointKey` fails the *build* rather than resolving to `undefined` at runtime.
 */
type SettingsRuntimeKey = keyof AppSettings['runtimes'];
type MissingFromEndpointList = Exclude<SettingsRuntimeKey, RuntimeEndpointKey>;
const noMissingEndpointKeys: MissingFromEndpointList extends never ? true : never = true;

describe('RUNTIME_SERVICES', () => {
  it('covers every RuntimeType', () => {
    expect(Object.keys(SERVICE_FOR_RUNTIME).sort()).toEqual([...ALL_RUNTIMES].sort());
  });

  it('maps each adapter back to the service that lists it', () => {
    for (const service of Object.values(RUNTIME_SERVICES)) {
      for (const adapter of service.adapters) {
        expect(serviceForRuntime(adapter).id).toBe(service.id);
      }
    }
  });

  it('serves the qwen3 audio pair from one process', () => {
    // The reason this table is keyed by service and not by adapter: two adapters, one
    // port, one process. Keying it by adapter would report a port conflict for a pair
    // that is *supposed* to share an endpoint.
    expect(serviceForRuntime('qwen3-asr').id).toBe('qwen3-audio');
    expect(serviceForRuntime('qwen3-tts').id).toBe('qwen3-audio');
    expect(RUNTIME_SERVICES['qwen3-audio'].adapters).toEqual(['qwen3-asr', 'qwen3-tts']);
  });

  it('keeps single-adapter service labels identical to RUNTIME_LABELS', () => {
    // Two tables naming the same runtime is exactly how a panel starts disagreeing with
    // the Provider select.
    for (const service of Object.values(RUNTIME_SERVICES)) {
      if (service.adapters.length === 1) {
        expect(service.label).toBe(RUNTIME_LABELS[service.adapters[0]!]);
      }
    }
  });

  it('describes built-ins as having nothing to launch', () => {
    for (const service of Object.values(RUNTIME_SERVICES)) {
      if (service.kind !== 'built-in') continue;
      expect(service.endpointKey).toBeNull();
      expect(service.apiKeyKey).toBeNull();
      expect(service.defaultPort).toBe(0);
      expect(service.commandHint).toBe('');
      expect(isSupervisableService(service)).toBe(false);
    }
  });

  it('describes externals as probeable and supervisable', () => {
    for (const service of Object.values(RUNTIME_SERVICES)) {
      if (service.kind !== 'external') continue;
      expect(service.endpointKey).not.toBeNull();
      expect(service.defaultPort).toBeGreaterThan(0);
      expect(isSupervisableService(service)).toBe(true);
    }
  });

  it('offers a launch hint where Studio knows one, and none where it cannot', () => {
    // A hint is a *suggestion* for the Configure tab, so the services Studio ships a
    // command for have one...
    expect(RUNTIME_SERVICES.ollama.commandHint).not.toBe('');
    expect(RUNTIME_SERVICES.comfyui.commandHint).not.toBe('');
    // ...and the generic OpenAI-compatible service has none, because Studio cannot know how
    // you start LM Studio, vLLM or `llama.cpp --server`, and a guessed command would be
    // worse than an empty field (the supervisor refuses to launch without a stored one).
    expect(RUNTIME_SERVICES['openai-compatible'].commandHint).toBe('');
  });

  it('lists exactly the external services as supervisable', () => {
    const external = Object.values(RUNTIME_SERVICES)
      .filter((service) => service.kind === 'external')
      .map((service) => service.id);
    expect([...SUPERVISABLE_SERVICE_IDS]).toEqual(external);
  });

  it('uses endpoint keys the settings record actually has', () => {
    // Compile-time half: a key added to one side and not the other is a type error.
    const settingsKeysAgree: readonly SettingsRuntimeKey[] = ENDPOINT_KEYS;
    expect(settingsKeysAgree).toHaveLength(ENDPOINT_KEYS.length);
    expect(noMissingEndpointKeys).toBe(true);

    for (const service of Object.values(RUNTIME_SERVICES)) {
      for (const key of [service.endpointKey, service.apiKeyKey]) {
        if (key) expect(ENDPOINT_KEYS).toContain(key);
      }
    }
  });

  it('only names Unsloth as needing a bearer key', () => {
    const withKey = Object.values(RUNTIME_SERVICES).filter((service) => service.apiKeyKey !== null);
    expect(withKey.map((service) => service.id)).toEqual(['unsloth']);
    expect(RUNTIME_SERVICES.unsloth.apiKeyKey).toBe('unslothApiKey');
  });

  it('resolves ids, and answers undefined for anything else', () => {
    const ids: RuntimeServiceId[] = ['llama-cpp', 'transformers', 'ollama', 'comfyui', 'qwen3-audio', 'unsloth'];
    for (const id of ids) {
      expect(serviceById(id)?.id).toBe(id);
    }
    expect(serviceById('a1111')).toBeUndefined();
    expect(serviceById('')).toBeUndefined();
  });

  it('bounds the values the Configure tab may store', () => {
    expect(RUNTIME_PROCESS_LIMITS.minHealthIntervalSec).toBeLessThan(RUNTIME_PROCESS_LIMITS.maxHealthIntervalSec);
    expect(RUNTIME_PROCESS_LIMITS.maxCommandLength).toBeGreaterThan(0);
    expect(RUNTIME_PROCESS_LIMITS.maxCwdLength).toBeGreaterThan(0);
  });

  it('suggests the projector flag for the llama.cpp server candidate', () => {
    const llamaServer = RUNTIME_DISCOVERY_CANDIDATES.find((candidate) => candidate.label === 'llama.cpp server');
    expect(llamaServer?.commandHint).toContain('--mmproj');
  });

  it('lists discovery candidates that all name a real service and a probe path', () => {
    expect(RUNTIME_DISCOVERY_CANDIDATES.length).toBeGreaterThan(0);
    for (const candidate of RUNTIME_DISCOVERY_CANDIDATES) {
      expect(serviceById(candidate.service), candidate.label).toBeDefined();
      // A path is either the root or absolute, because it is concatenated onto a base URL.
      expect(candidate.probePath === '' || candidate.probePath.startsWith('/')).toBe(true);
      expect(candidate.port).toBeGreaterThan(0);
    }
    // Several generic servers share one service: that is the reason the adapter is generic.
    const generic = RUNTIME_DISCOVERY_CANDIDATES.filter((candidate) => candidate.service === 'openai-compatible');
    expect(generic.length).toBeGreaterThan(1);
  });
});
