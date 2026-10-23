import { createLogger } from '../logger.js';
import { agentRepository } from '../repositories/index.js';
import { onAgentRunFinished } from '../agents/agentRunRecorder.js';
import { onOutputCreated } from '../outputs.js';
import { currentEventOrigin, type JobEvent } from './eventLedger.js';
import type { JobEventDispatcher } from './jobEventDispatcher.js';

const log = createLogger('job-events');

/**
 * The process-wide seam between a job event and the thing that emits it.
 *
 * An emit site is usually deep inside work that has no business knowing about the Jobs panel — a
 * workflow runner finishing, an HTTP handler, a watcher's timer. So rather than thread a dispatcher
 * through every one of them, the dispatcher is installed once at boot and the sources call
 * {@link emitJobEvent}, which is a no-op until then.
 *
 * The alternative — injection everywhere — needs a parameter on the agent run recorder's module
 * functions, which have no deps object to put it in. One seam, used by the sources that cannot take
 * a dependency, and `deps.emit` where a deps object already exists.
 */

/** Hand an event to the dispatcher. Never rejects; a no-op before boot. */
export type EmitJobEvent = (event: JobEvent) => Promise<string[]>;

let dispatcher: JobEventDispatcher | undefined;
/** The listeners registered for the process, so a second install does not double them up. */
let unsubscribeSources: Array<() => void> = [];

/**
 * Hand an event to the dispatcher.
 *
 * Never throws and never rejects. A source is mid-work when it calls this — inside a workflow run's
 * `try`, inside a request handler — and none of them should fail, or mark a completed run failed,
 * because the Jobs panel could not start a job.
 */
export async function emitJobEvent(event: JobEvent): Promise<string[]> {
  if (!dispatcher) return [];
  try {
    return await dispatcher.dispatch(event);
  } catch (error) {
    log.error({ err: error }, `Could not dispatch ${event.type}`);
    return [];
  }
}

/**
 * Install the dispatcher, and connect the sources that have nowhere to be injected into.
 *
 * Called from `createApiRouter`. The listeners are registered **once for the process**: a test that
 * builds the app repeatedly would otherwise add a listener per app and emit each event several times
 * over.
 *
 * Two sources are wired here rather than given a `deps.emit`:
 *
 *  - `agentRunRecorder` is a module of functions with no deps object to put it in.
 *  - `outputs` is deliberately general — the archiver for every generation — and threading a job
 *    concern into its signature would put the Jobs panel in the middle of the image pipeline.
 */
export function installJobEvents(next: JobEventDispatcher): void {
  dispatcher = next;
  if (unsubscribeSources.length > 0) return;

  unsubscribeSources = [
    onAgentRunFinished((run) => {
      // Only failures. A job listening for "an agent run fails" is the shape the design asked for;
      // the completed case is `workflow.run.completed`'s counterpart and nobody has asked for it.
      if (run.status !== 'failed') return;
      const agent = agentRepository.list().find((entry) => entry.id === run.agentId);
      void emitJobEvent({
        type: 'agent.run.failed',
        payload: {
          runId: run.id,
          agentId: run.agentId,
          agentName: agent?.name ?? run.agentId,
          label: run.label,
          error: run.error ?? '',
          ...(run.scheduleId ? { scheduleId: run.scheduleId } : {}),
        },
        origin: currentEventOrigin(),
      });
    }),

    onOutputCreated(({ kind, files }) => {
      void emitJobEvent({
        type: 'output.created',
        payload: { kind, files, count: files.length },
        origin: currentEventOrigin(),
      });
    }),
  ];
}

/** Drop the dispatcher and its listeners. For tests, which build the app more than once. */
export function resetJobEvents(): void {
  dispatcher = undefined;
  for (const unsubscribe of unsubscribeSources) unsubscribe();
  unsubscribeSources = [];
}

/** The installed dispatcher, when a caller needs its ledger. */
export function getJobEventDispatcher(): JobEventDispatcher | undefined {
  return dispatcher;
}
