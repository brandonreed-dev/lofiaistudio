import type { RuntimeServiceId } from '@lofiaistudio/shared';
import { config } from '../../config.js';
import { appSettingsRepository } from '../repositories/index.js';
import { endpointForService, resolveRuntimeEndpoints, type RuntimeEndpointOverrides } from './endpoints.js';
import { recordRuntimeLifecycleEvent } from './runtimeEventRecorder.js';
import {
  createChildProcessSpawn,
  createKillTree,
  createProcessSupervisor,
  probeEndpoint,
  type ProcessSupervisor,
} from './processSupervisor.js';

/**
 * The runtime services, wired to the real world.
 *
 * `processSupervisor.ts` holds the state machine and takes everything with an outside
 * effect as a dependency; this module is the one place that supplies the real ones, the
 * same split `services/email/index.ts` and `services/channels/index.ts` use. Importing a
 * *service singleton* directly from a route is the norm here (`activityRepository`,
 * `modelDownloadManager`), so the runtimes route needs no new plumbing in `app.ts`.
 */

export { applyRuntimeEndpoints, endpointForService, endpointForRuntime, resolveRuntimeEndpoints } from './endpoints.js';
export type { RuntimeEndpointOverrides } from './endpoints.js';
export {
  classifyLogLine,
  createChildProcessSpawn,
  createKillTree,
  createProcessSupervisor,
  probeEndpoint,
  supervisorEnabled,
  SupervisorError,
  SUPERVISOR_ENV_VAR,
} from './processSupervisor.js';
export type {
  KillTree,
  ProcessSupervisor,
  ProbeEndpoint,
  RuntimeLifecycleEvent,
  SpawnSupervisedChild,
} from './processSupervisor.js';
export {
  listRuntimeEvents,
  recordRuntimeEvent,
  recordRuntimeLifecycleEvent,
  recordRuntimeTransition,
} from './runtimeEventRecorder.js';
export {
  DEFAULT_RUNTIME_EVENT_RETENTION_DAYS,
  pruneRuntimeEvents,
  runtimeEventRetentionDays,
  splitRuntimeEventsByAge,
  startRuntimeEventRetention,
} from './runtimeEventRetention.js';

/** The endpoints in force: environment first, then the stored record, then the defaults. */
export function currentRuntimeEndpoints(): RuntimeEndpointOverrides {
  return resolveRuntimeEndpoints(config.runtimeEndpoints, appSettingsRepository.get()?.runtimes);
}

/** The endpoint a service should answer on, resolved the same way its adapter is. */
export function currentServiceEndpoint(service: RuntimeServiceId): string | undefined {
  return endpointForService(currentRuntimeEndpoints(), service);
}

export const runtimeSupervisor: ProcessSupervisor = createProcessSupervisor({
  spawn: createChildProcessSpawn(),
  killTree: createKillTree(),
  probe: probeEndpoint,
  readConfig: (service) => appSettingsRepository.get()?.runtimeProcesses?.[service],
  endpointFor: (service) => currentServiceEndpoint(service),
  emitEvent: (event) => {
    // Every process transition becomes a durable `runtimeEvents` row plus an activity row,
    // which is what makes the panel's Events list and its incidents figure real. The
    // recorder is the only writer; the supervisor just says what happened.
    recordRuntimeLifecycleEvent(event);
  },
});

/** Launch the services configured to auto-start. Fire-and-forget from the boot path. */
export async function startSupervisedRuntimes(): Promise<void> {
  await runtimeSupervisor.startAutoStart();
}

/** Stop everything Studio launched — called on shutdown, before the HTTP server closes. */
export async function stopSupervisedRuntimes(): Promise<void> {
  await runtimeSupervisor.stopAll();
}
