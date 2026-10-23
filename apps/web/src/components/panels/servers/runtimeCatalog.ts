import type { RuntimeProcessState, RuntimeServiceId, RuntimeType } from '@lofiaistudio/shared';
import { RUNTIME_SERVICES, isSupervisableService, serviceForRuntime } from '@lofiaistudio/shared';
import type { ServerCapabilities, ServerStatus } from './types';

/**
 * The Servers panel's catalogue: what each service *is*, what it may honestly be asked to
 * do, and how it is coloured.
 *
 * The service table itself (`RUNTIME_SERVICES`) is shared with the server, because the
 * supervisor, the discovery table and this panel must agree about which adapters share a
 * process. What lives here is the part only the panel needs: colours, icon names, status
 * vocabulary, and the capability rule.
 */

/** A swatch per service. Display-only, so it is this panel's own table. */
export const SERVICE_COLOURS: Record<RuntimeServiceId, string> = {
  'llama-cpp': '#6d4aff',
  transformers: '#0ea5e9',
  ollama: '#8b90ab',
  comfyui: '#e08a1e',
  'qwen3-audio': '#e0449c',
  unsloth: '#12a36b',
  'openai-compatible': '#0fa97f',
};

/** Icon names, mapped to Lucide components by the badge part. */
export type ServerIcon = 'cpu' | 'layers' | 'server' | 'image' | 'audio' | 'sliders' | 'plug';

export const SERVICE_ICONS: Record<RuntimeServiceId, ServerIcon> = {
  'llama-cpp': 'cpu',
  transformers: 'layers',
  ollama: 'server',
  comfyui: 'image',
  'qwen3-audio': 'audio',
  unsloth: 'sliders',
  'openai-compatible': 'plug',
};

/** How a process state reads, and which chip tone it gets. */
export const PROCESS_STATE_META: Record<RuntimeProcessState, { label: string; tone: 'ok' | 'wr' | 'er' | 'mut' }> = {
  running: { label: 'Running', tone: 'ok' },
  starting: { label: 'Starting', tone: 'wr' },
  stopping: { label: 'Stopping', tone: 'wr' },
  restarting: { label: 'Restarting', tone: 'wr' },
  crashed: { label: 'Crashed', tone: 'er' },
  stopped: { label: 'Stopped', tone: 'mut' },
};

/** How a derived row status reads, and its tone. */
export const SERVER_STATUS_META: Record<ServerStatus, { label: string; tone: 'ok' | 'wr' | 'er' | 'mut' }> = {
  online: { label: 'Online', tone: 'ok' },
  starting: { label: 'Starting', tone: 'wr' },
  stopping: { label: 'Stopping', tone: 'wr' },
  crashed: { label: 'Crashed', tone: 'er' },
  offline: { label: 'Offline', tone: 'er' },
  // Deliberately not "offline": nothing has been pointed at it yet, which is a different
  // thing from an address that stopped answering.
  unconfigured: { label: 'Not configured', tone: 'mut' },
};

/** What the panel may offer a service, given whether supervision is switched on. */
export function serviceCapabilities(service: RuntimeServiceId, supervisionEnabled: boolean): ServerCapabilities {
  const definition = RUNTIME_SERVICES[service];
  return {
    supervised: supervisionEnabled && isSupervisableService(definition),
    configurable: definition.endpointKey !== null,
    probeable: definition.endpointKey !== null,
    // A built-in engine lists its models from disk like every other adapter, so every
    // service reports models; the flag exists so a future adapter with none can say so.
    listsModels: true,
  };
}

/** The service that owns an adapter, for joining `/api/runtimes` onto a service row. */
export function serviceOf(runtime: RuntimeType): RuntimeServiceId {
  return serviceForRuntime(runtime).id;
}
