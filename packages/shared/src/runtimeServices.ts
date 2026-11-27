/**
 * The runtime **service** table.
 *
 * A service is a *process* that owns a port and serves one or more adapters — which
 * is deliberately **not** the same thing as a `RuntimeType`. `qwen3-asr` and
 * `qwen3-tts` are two adapters on **one** server (`qwen3Audio`), so a table keyed by
 * adapter would:
 *
 * - report a port conflict for a pair that is *supposed* to share an endpoint, and
 * - let Studio try to launch the same process twice.
 *
 * `kind` is what decides whether supervision is even meaningful. `built-in` runtimes
 * (`llama-cpp`, `transformers`) execute inside the Studio process and have no command
 * to run, so the supervisor refuses to start them rather than pretending.
 *
 * `commandHint` is a *hint*, never a default: Studio cannot know how you installed
 * ComfyUI, so a service is never launched until a command has been stored for it (see
 * `RuntimeProcessConfig`). The hint is what the Configure tab offers as a starting
 * point, and it is shown verbatim so the user can see what will run.
 */

import type { RuntimeType } from './types/modality.js';

/**
 * Keys of `AppSettings['runtimes']`.
 *
 * Declared here rather than derived from the settings type so this module stays a leaf
 * (`types/settings.ts` imports *this* one). The two are pinned against each other by a
 * compile-time check in `runtimeServices.test.ts`, so a key added to one and not the
 * other fails the build rather than silently resolving to `undefined`.
 */
export type RuntimeEndpointKey = 'ollama' | 'comfyui' | 'unsloth' | 'unslothApiKey' | 'qwen3Audio' | 'openaiCompatible';

/** Every service the Studio knows about, whether or not it can be launched. */
export type RuntimeServiceId =
  'llama-cpp' | 'transformers' | 'ollama' | 'comfyui' | 'qwen3-audio' | 'unsloth' | 'openai-compatible';

/** `built-in` runs in this process; `external` is a server Studio may launch and probe. */
export type RuntimeServiceKind = 'built-in' | 'external';

export interface RuntimeServiceDefinition {
  id: RuntimeServiceId;
  /** Display name. Single-adapter services must match `RUNTIME_LABELS` (pinned by test). */
  label: string;
  kind: RuntimeServiceKind;
  /** Every adapter this one process serves. */
  adapters: readonly RuntimeType[];
  /** Key into `AppSettings['runtimes']`, or `null` for a runtime with no endpoint. */
  endpointKey: RuntimeEndpointKey | null;
  /** Key holding this service's bearer key, when it needs one (Unsloth). */
  apiKeyKey: RuntimeEndpointKey | null;
  /** Default port, used by the port-conflict check and the discovery candidate table. */
  defaultPort: number;
  /** What to suggest as a launch command. Never used as a default. */
  commandHint: string;
}

export const RUNTIME_SERVICES: Record<RuntimeServiceId, RuntimeServiceDefinition> = {
  'llama-cpp': {
    id: 'llama-cpp',
    label: 'Built-in (llama.cpp)',
    kind: 'built-in',
    adapters: ['llama-cpp'],
    endpointKey: null,
    apiKeyKey: null,
    defaultPort: 0,
    commandHint: '',
  },
  transformers: {
    id: 'transformers',
    label: 'Built-in (transformers.js)',
    kind: 'built-in',
    adapters: ['transformers'],
    endpointKey: null,
    apiKeyKey: null,
    defaultPort: 0,
    commandHint: '',
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama',
    kind: 'external',
    adapters: ['ollama'],
    endpointKey: 'ollama',
    apiKeyKey: null,
    defaultPort: 11434,
    commandHint: 'ollama serve',
  },
  comfyui: {
    id: 'comfyui',
    label: 'ComfyUI',
    kind: 'external',
    adapters: ['comfyui'],
    endpointKey: 'comfyui',
    apiKeyKey: null,
    defaultPort: 8188,
    commandHint: 'python main.py --port 8188',
  },
  'qwen3-audio': {
    id: 'qwen3-audio',
    label: 'Qwen3 Audio',
    kind: 'external',
    adapters: ['qwen3-asr', 'qwen3-tts'],
    endpointKey: 'qwen3Audio',
    apiKeyKey: null,
    defaultPort: 8001,
    commandHint: 'python -m qwen3_audio.server --port 8001',
  },
  unsloth: {
    id: 'unsloth',
    label: 'Unsloth',
    kind: 'external',
    adapters: ['unsloth'],
    endpointKey: 'unsloth',
    apiKeyKey: 'unslothApiKey',
    defaultPort: 8888,
    commandHint: 'unsloth studio --port 8888',
  },
  'openai-compatible': {
    id: 'openai-compatible',
    label: 'OpenAI-compatible server',
    kind: 'external',
    adapters: ['openai-compatible'],
    endpointKey: 'openaiCompatible',
    apiKeyKey: null,
    // Only a hint: the whole point of this service is that you point it at whichever
    // server you run, and the discovery table below carries the ports it can find.
    defaultPort: 8080,
    commandHint: '',
  },
};

/** The services a process supervisor may launch, in display order. */
export const SUPERVISABLE_SERVICE_IDS = ['ollama', 'comfyui', 'qwen3-audio', 'unsloth', 'openai-compatible'] as const;

export type SupervisableServiceId = (typeof SUPERVISABLE_SERVICE_IDS)[number];

/**
 * Which service serves a given adapter.
 *
 * Total over `RuntimeType` on purpose: a new adapter without a service entry would
 * otherwise render as a runtime the panel can say nothing about, which is why
 * `runtimeServices.test.ts` asserts this covers the whole union.
 */
export const SERVICE_FOR_RUNTIME: Record<RuntimeType, RuntimeServiceId> = {
  'llama-cpp': 'llama-cpp',
  transformers: 'transformers',
  ollama: 'ollama',
  comfyui: 'comfyui',
  'qwen3-asr': 'qwen3-audio',
  'qwen3-tts': 'qwen3-audio',
  unsloth: 'unsloth',
  'openai-compatible': 'openai-compatible',
};

/** The service definition for an id, or `undefined` when the id is not a service. */
export function serviceById(id: string): RuntimeServiceDefinition | undefined {
  return (RUNTIME_SERVICES as Record<string, RuntimeServiceDefinition>)[id];
}

/** The service that serves an adapter. */
export function serviceForRuntime(type: RuntimeType): RuntimeServiceDefinition {
  return RUNTIME_SERVICES[SERVICE_FOR_RUNTIME[type]];
}

/** True when Studio may launch (and therefore stop) this service as a process. */
export function isSupervisableService(service: RuntimeServiceDefinition): boolean {
  return service.kind === 'external';
}

/** Bounds a stored process config is clamped to. Exported so the panel can show them. */
export const RUNTIME_PROCESS_LIMITS = {
  minHealthIntervalSec: 5,
  maxHealthIntervalSec: 600,
  /** A launch command longer than this is almost certainly a paste accident. */
  maxCommandLength: 500,
  maxCwdLength: 400,
} as const;

/**
 * Where a local server might be listening, for the Servers panel's *Auto-discover*.
 *
 * A fixed table rather than a port scan: this app talks to model servers it knows how to
 * speak to, so "discover" means "ask these known addresses whether they answer", and a
 * scan of 65,535 ports would be both slow and a port-scanning tool.
 *
 * Several candidates share the `openai-compatible` service, which is the point — LM Studio,
 * `llama.cpp --server`, vLLM and any other OpenAI-compatible server are one protocol with
 * different names. Only one can be configured at a time, because the registry is keyed by
 * runtime type; the panel says so rather than implying a list.
 */
export interface RuntimeDiscoveryCandidate {
  port: number;
  label: string;
  /** The service this address would configure. */
  service: RuntimeServiceId;
  /** Path the probe asks for. `''` means the root. */
  probePath: string;
  /** A launch command to suggest, when Studio knows one for this address. */
  commandHint: string;
}

export const RUNTIME_DISCOVERY_CANDIDATES: readonly RuntimeDiscoveryCandidate[] = [
  { port: 11434, label: 'Ollama', service: 'ollama', probePath: '', commandHint: 'ollama serve' },
  { port: 8188, label: 'ComfyUI', service: 'comfyui', probePath: '', commandHint: 'python main.py --port 8188' },
  { port: 8001, label: 'Qwen3 Audio', service: 'qwen3-audio', probePath: '/health', commandHint: '' },
  {
    port: 8888,
    label: 'Unsloth',
    service: 'unsloth',
    probePath: '/v1/models',
    commandHint: 'unsloth studio --port 8888',
  },
  { port: 1234, label: 'LM Studio', service: 'openai-compatible', probePath: '/v1/models', commandHint: '' },
  {
    port: 8080,
    label: 'llama.cpp server',
    service: 'openai-compatible',
    probePath: '/v1/models',
    commandHint: 'llama-server -m /path/to/model.gguf --mmproj /path/to/mmproj.gguf --port 8080',
  },
  { port: 8000, label: 'vLLM', service: 'openai-compatible', probePath: '/v1/models', commandHint: '' },
  { port: 5000, label: 'OpenAI-compatible', service: 'openai-compatible', probePath: '/v1/models', commandHint: '' },
];
