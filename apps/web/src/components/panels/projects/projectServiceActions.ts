import type { ProjectNode, RuntimeServiceId, SupervisorSnapshot, SupervisorServiceStatus } from '@lofiaistudio/shared';
import { serviceById } from '@lofiaistudio/shared';

/**
 * The node → process rules, as pure functions.
 *
 * A canvas node becomes an *actionable* thing only when it names a supervised service
 * (`config.service`), exactly as the stack plan decides it — so the two can never disagree about which
 * nodes Studio may touch. Everything here answers "can this control act, and if not, why", because a
 * button that exists and cannot act is the failure the conventions forbid.
 */

/** The supervised service a node names, or `null`. */
export function supervisedServiceForNode(node: ProjectNode | undefined): RuntimeServiceId | null {
  if (!node) return null;
  const declared = typeof node.config.service === 'string' ? node.config.service.trim() : '';
  return declared && serviceById(declared) ? (declared as RuntimeServiceId) : null;
}

/** The process row for a service, when the supervisor reports one. */
export function serviceStatus(
  snapshot: SupervisorSnapshot | undefined,
  service: RuntimeServiceId | null,
): SupervisorServiceStatus | undefined {
  if (!snapshot || !service) return undefined;
  return snapshot.services.find((row) => row.service === service);
}

export interface NodeActionAvailability {
  service: RuntimeServiceId | null;
  /** Start/Stop/Restart are offered only when the supervisor is on: otherwise the server answers 503. */
  canControl: boolean;
  canRestart: boolean;
  canStop: boolean;
  canStart: boolean;
  /** Why nothing is offered, worded for a title/tooltip. `null` when the controls are usable. */
  reason: string | null;
}

/** Which controls a node's service supports right now, and the reason when none do. */
export function nodeActionAvailability(
  node: ProjectNode | undefined,
  snapshot: SupervisorSnapshot | undefined,
): NodeActionAvailability {
  const service = supervisedServiceForNode(node);
  const status = serviceStatus(snapshot, service);

  if (!service) {
    return {
      service,
      canControl: false,
      canRestart: false,
      canStop: false,
      canStart: false,
      reason:
        'This node names no supervised runtime. Set its config.service to start, stop or read logs from this panel.',
    };
  }
  if (!snapshot?.enabled) {
    return {
      service,
      canControl: false,
      canRestart: false,
      canStop: false,
      canStart: false,
      // The honest sentence: the endpoints exist, the flag is what makes them refuse.
      reason: 'Process supervision is off in this build (LOFIAISTUDIO_SUPERVISOR), so Studio will not start it.',
    };
  }

  const state = status?.state;
  const running = state === 'running' || state === 'starting';
  return {
    service,
    canControl: true,
    canStart: !running,
    canStop: running,
    canRestart: running,
    reason: null,
  };
}
