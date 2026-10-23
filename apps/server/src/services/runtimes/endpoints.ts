import type { AppSettings, RuntimeEndpointKey, RuntimeServiceId, RuntimeType } from '@lofiaistudio/shared';
import { DEFAULT_RUNTIME_ENDPOINTS, defined, SERVICE_FOR_RUNTIME, serviceById } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';

/**
 * Which URL each runtime service lives at.
 *
 * This module exists because the stored endpoints were **read by nothing**: the adapter
 * registry was built from `config.runtimeEndpoints` (environment variables) alone, so
 * editing a runtime endpoint in Settings wrote a field no reader consumed — the same
 * "stored intention" failure `docs/settings.md` documents for the retired
 * `defaultParams` block. One resolution rule now feeds both the adapters and the
 * supervisor, so the process Studio launches and the endpoint it probes cannot disagree.
 *
 * Precedence is **env → stored → shared default**, matching the storage-paths rule in
 * `docs/settings.md`: an environment variable is an operator pinning a value, and a UI
 * field must not silently override it.
 */

export type RuntimeEndpointOverrides = Partial<Record<RuntimeEndpointKey, string | undefined>>;

/** Resolve every endpoint key from the environment, the stored record, and the defaults. */
export function resolveRuntimeEndpoints(
  env: RuntimeEndpointOverrides,
  stored: AppSettings['runtimes'] | undefined,
): RuntimeEndpointOverrides {
  const pick = (key: RuntimeEndpointKey, fallback?: string): string | undefined => {
    const fromEnv = env[key];
    if (typeof fromEnv === 'string' && fromEnv.trim() !== '') return fromEnv.trim();
    const fromStore = stored?.[key];
    if (typeof fromStore === 'string' && fromStore.trim() !== '') return fromStore.trim();
    return fallback;
  };

  return {
    ollama: pick('ollama', DEFAULT_RUNTIME_ENDPOINTS.ollama),
    comfyui: pick('comfyui', DEFAULT_RUNTIME_ENDPOINTS.comfyui),
    unsloth: pick('unsloth', DEFAULT_RUNTIME_ENDPOINTS.unsloth),
    qwen3Audio: pick('qwen3Audio', DEFAULT_RUNTIME_ENDPOINTS.qwen3Audio),
    // No default for either of these, and the key is left **out** rather than set to
    // `undefined`: a keyless install is not an install with an empty key, and a generic
    // server that has not been pointed anywhere is not configured (the `defined()` rule).
    ...defined('unslothApiKey', pick('unslothApiKey')),
    ...defined('openaiCompatible', pick('openaiCompatible')),
  };
}

/** The endpoint a service is reached at, or `undefined` for a runtime with no endpoint. */
export function endpointForService(endpoints: RuntimeEndpointOverrides, service: RuntimeServiceId): string | undefined {
  const definition = serviceById(service);
  if (!definition?.endpointKey) return undefined;
  return endpoints[definition.endpointKey];
}

/** The endpoint an adapter is reached at. */
export function endpointForRuntime(endpoints: RuntimeEndpointOverrides, runtime: RuntimeType): string | undefined {
  return endpointForService(endpoints, SERVICE_FOR_RUNTIME[runtime]);
}

/**
 * What the registry needs to accept a new endpoint.
 *
 * Reached through a structural type rather than by widening the `RuntimeAdapter`
 * interface: five test doubles implement that interface and none of them needs a
 * setter, so adding one there would ripple through suites for no gain.
 */
interface EndpointSettable {
  type: RuntimeType;
  endpoint: string;
  setEndpoint?: (endpoint: string) => void;
}

/**
 * Point every adapter at its resolved endpoint.
 *
 * Idempotent and cheap (one store read plus a string compare per adapter), so the status
 * read can call it: a Settings edit then takes effect on the next refresh instead of
 * needing a server restart to be believed.
 */
export function applyRuntimeEndpoints(registry: AdapterRegistry, endpoints: RuntimeEndpointOverrides): void {
  for (const adapter of (registry.getAll?.() ?? []) as unknown as EndpointSettable[]) {
    const url = endpointForRuntime(endpoints, adapter.type);
    if (url && url !== adapter.endpoint) adapter.setEndpoint?.(url);
  }
}
