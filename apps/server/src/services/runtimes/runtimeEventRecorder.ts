import { v4 as uuidv4 } from 'uuid';
import type {
  ActivityEvent,
  RuntimeEvent,
  RuntimeEventType,
  RuntimeServiceId,
  RuntimeType,
} from '@lofiaistudio/shared';
import { defined, serviceById, serviceForRuntime } from '@lofiaistudio/shared';
import { activityRepository, runtimeEventRepository } from '../repositories/index.js';
import { createLogger } from '../logger.js';
import type { RuntimeLifecycleEvent } from './processSupervisor.js';

const log = createLogger('runtime-events');

/**
 * Recording a runtime transition.
 *
 * Two things are written per transition, from the same call so they cannot disagree:
 *
 * 1. a `runtimeEvents` row — the durable record the Servers panel reads, and the only
 *    thing an uptime strip can honestly be derived from;
 * 2. an **Activity** row (`entityType: 'runtimes'`), which is what puts a runtime's
 *    history in the app's one observability log and makes "Open in Servers" work.
 *
 * The recorder is a plain module of functions rather than a class, because both callers are
 * seams that already exist: the supervisor's `emitEvent` dep, and the runtime watchdog's
 * transition listener. Neither has a deps object to put a recorder in.
 */

/** How each transition reads in the Activity log. */
const ACTIVITY_META = {
  started: { title: 'Runtime started', verb: 'started', tone: 'green', status: 'success' },
  restarted: { title: 'Runtime restarted', verb: 'restarted', tone: 'green', status: 'success' },
  online: { title: 'Runtime online', verb: 'is answering again', tone: 'green', status: 'success' },
  stopped: { title: 'Runtime stopped', verb: 'stopped', tone: 'neutral', status: 'info' },
  crashed: { title: 'Runtime crashed', verb: 'crashed', tone: 'red', status: 'error' },
  offline: { title: 'Runtime offline', verb: 'stopped answering', tone: 'amber', status: 'warning' },
} satisfies Record<
  RuntimeEventType,
  { title: string; verb: string; tone: ActivityEvent['tone']; status: ActivityEvent['status'] }
>;

export interface RuntimeEventInput {
  service: RuntimeServiceId;
  type: RuntimeEventType;
  source: RuntimeEvent['source'];
  /** Defaults to now. The supervisor passes its own timestamp so the row matches its log. */
  at?: string;
  detail?: string;
  runtime?: RuntimeType;
}

/** Record one transition, and the activity row that goes with it. */
export function recordRuntimeEvent(input: RuntimeEventInput): RuntimeEvent {
  const event: RuntimeEvent = {
    id: uuidv4(),
    service: input.service,
    type: input.type,
    at: input.at ?? new Date().toISOString(),
    source: input.source,
    ...defined('detail', input.detail),
    ...defined('runtime', input.runtime),
  };
  runtimeEventRepository.add(event);
  writeActivity(event);
  return event;
}

/**
 * The supervisor's seam.
 *
 * Its event type union is a subset of `RuntimeEventType` (a process cannot observe
 * connectivity), so the mapping is the identity — kept as its own function so the two
 * vocabularies are visibly tied together rather than relying on structural luck.
 */
export function recordRuntimeLifecycleEvent(event: RuntimeLifecycleEvent): RuntimeEvent {
  return recordRuntimeEvent({
    service: event.service,
    type: event.type,
    at: event.at,
    source: 'supervisor',
    ...defined('detail', event.detail),
  });
}

/**
 * A connectivity change reported by the runtime watchdog.
 *
 * **Two adapters share one service** — `qwen3-asr` and `qwen3-tts` are one process — so a
 * probe change arrives twice for the same service. The second is dropped when the newest
 * connectivity row for that service already says the same thing, because otherwise one
 * outage would appear twice in the Events list and inflate the incidents figure. Returns
 * `undefined` when it was a duplicate.
 */
export function recordRuntimeTransition(input: {
  runtime: RuntimeType;
  connected: boolean;
  endpoint: string;
  modelCount: number;
}): RuntimeEvent | undefined {
  const service = serviceForRuntime(input.runtime).id;
  const type: RuntimeEventType = input.connected ? 'online' : 'offline';
  if (latestConnectivityEvent(service)?.type === type) return undefined;

  const models = `${input.modelCount} model${input.modelCount === 1 ? '' : 's'}`;
  return recordRuntimeEvent({
    service,
    type,
    source: 'watchdog',
    runtime: input.runtime,
    detail: input.connected ? `Answered on ${input.endpoint} with ${models}.` : `No answer on ${input.endpoint}.`,
  });
}

/** The newest connectivity row for a service, if any. */
function latestConnectivityEvent(service: RuntimeServiceId): RuntimeEvent | undefined {
  return runtimeEventRepository
    .list()
    .filter((event) => event.service === service && (event.type === 'online' || event.type === 'offline'))
    .sort((a, b) => b.at.localeCompare(a.at))[0];
}

/** The recorded transitions, newest first — what `GET /api/runtimes/events` answers. */
export function listRuntimeEvents(options: { service?: string; limit?: number } = {}): RuntimeEvent[] {
  const limit = options.limit && options.limit > 0 ? options.limit : 200;
  return runtimeEventRepository
    .list()
    .filter((event) => !options.service || event.service === options.service)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}

function writeActivity(event: RuntimeEvent): void {
  const label = serviceById(event.service)?.label ?? event.service;
  const meta = ACTIVITY_META[event.type];
  const activity: ActivityEvent = {
    id: uuidv4(),
    type: `runtime.${event.type}`,
    title: meta.title,
    message: event.detail ? `${label} ${meta.verb} — ${event.detail}` : `${label} ${meta.verb}.`,
    tone: meta.tone,
    ...defined('status', meta.status),
    entityType: 'runtimes',
    entityId: event.service,
    runtime: event.runtime ?? event.service,
    createdAt: event.at,
  };
  try {
    activityRepository.add(activity);
  } catch (error) {
    // A failed activity write must not lose the transition itself: the event row is the
    // record the panel reads, and the log line is the fallback.
    const reason = error instanceof Error ? error.message : String(error);
    log.warn(`Could not write the activity row for ${event.service}: ${reason}`);
  }
}
