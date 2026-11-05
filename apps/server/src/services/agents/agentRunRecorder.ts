import { v4 as uuidv4 } from 'uuid';
import type { AgentRun, AgentRunStatus, AgentRunTrigger, GenerationTokenUsage } from '@lofiaistudio/shared';
import { resolveProjectId } from '@lofiaistudio/shared';
import { activityRepository, agentRepository, agentRunRepository, projectRepository } from '../repositories/index.js';
import { agentRunActivityEvent } from '../activity/agentRunActivity.js';
import { createLogger } from '../logger.js';

/**
 * Recording and timing for agent work.
 *
 * The direct analogue of `services/usage/usageRecorder.ts`, for the same reason:
 * one write path (`startAgentRun` / `finishAgentRun`), one wrapper for the common
 * "start it, time it, record how it ended, re-throw" shape, and an `onRecord` seam
 * so a second row (the Activity event) is written from *this* measurement rather
 * than from a second clock.
 *
 * Three rules carried over from the usage recorder:
 *
 * - **Tokens are stored only when a runtime reported them.** Absent means "not
 *   reported"; it is never recorded as zero.
 * - **A failure is recorded too**, with its duration — compute happened.
 * - **Cancellation is not failure.** A run whose signal aborted is `cancelled`,
 *   which the panel excludes from the success rate but counts in the total.
 */

const log = createLogger('agent-runs');

/** A run left `running` for longer than this is treated as orphaned by the sweep. */
export const STALE_RUN_MS = 60 * 60 * 1000;

/** What the caller must know before the work starts. */
export interface AgentRunInput {
  agentId: string;
  label: string;
  trigger: AgentRunTrigger;
  modelId: string;
  runtime?: string;
  toolsEnabled?: boolean;
  sessionId?: string;
  channelId?: string;
  roomId?: string;
  scheduleId?: string;
  workflowId?: string;
  workflowRunId?: string;
  nodeId?: string;
  /**
   * The project the run belongs to.
   *
   * Optional: when the caller does not name one, `startAgentRun` resolves it from the agent — which
   * is the only place that knows the agent's attribution at the moment the run starts.
   */
  projectId?: string;
}

/**
 * The live half of a started run: the stored row plus the signal that cancels it.
 *
 * The signal is handed back rather than looked up, so a caller threads it straight
 * into its adapter call — which is what makes the panel's Stop a real abort
 * instead of a status flip.
 */
export interface StartedAgentRun {
  run: AgentRun;
  signal: AbortSignal;
}

/**
 * In-memory cancel handles, keyed by run id.
 *
 * Deliberately not persisted: a controller belongs to the process that owns the
 * in-flight request, so after a restart there is nothing left to abort — which is
 * exactly what the boot sweep's "the server restarted" message reports.
 */
const controllers = new Map<string, AbortController>();

/**
 * Drop `undefined` values, so an absent field is absent rather than `undefined`.
 *
 * The mapped type matters: this repo compiles with `exactOptionalPropertyTypes`,
 * so a spread whose property type is `number | undefined` is *not* assignable to
 * an optional `number` field. `NonNullable` is what makes the result a genuine
 * partial rather than a partial-with-undefineds. `defined()` does the same job for
 * a single field; this is the multi-field form the recorder needs.
 */
function optional<T extends object>(fields: T): { [K in keyof T]?: NonNullable<T[K]> } {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) out[key] = value;
  }
  return out as { [K in keyof T]?: NonNullable<T[K]> };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Start a run: one `running` row, plus the signal that can cancel it. */
export function startAgentRun(input: AgentRunInput): StartedAgentRun {
  const controller = new AbortController();
  // Resolved here rather than at each caller: the agent's attribution at the moment the run starts is
  // what the run belongs to, and an agent later moved to another project must not re-scope its history.
  const agent = agentRepository.list().find((row) => row.id === input.agentId);
  const projectId = input.projectId ?? resolveProjectId(agent ?? {}, projectRepository.list());
  const run: AgentRun = {
    id: uuidv4(),
    agentId: input.agentId,
    label: input.label,
    trigger: input.trigger,
    status: 'running',
    modelId: input.modelId,
    startedAt: new Date().toISOString(),
    projectId,
    ...optional({
      runtime: input.runtime,
      toolsEnabled: input.toolsEnabled,
      sessionId: input.sessionId,
      channelId: input.channelId,
      roomId: input.roomId,
      scheduleId: input.scheduleId,
      workflowId: input.workflowId,
      workflowRunId: input.workflowRunId,
      nodeId: input.nodeId,
    }),
  };
  agentRunRepository.add(run);
  controllers.set(run.id, controller);
  return { run, signal: controller.signal };
}

/** True while a controller for this run is live in this process. */
export function isRunActive(id: string): boolean {
  return controllers.has(id);
}

/** How many runs this process is currently holding open. */
export function activeRunCount(): number {
  return controllers.size;
}

/**
 * Stamp the agent's newest-run fields.
 *
 * The panel sorts by "recently active" and the drawer shows the last outcome, so
 * the two facts worth keeping on the agent row are the time and the status. A
 * failure here must not fail the run: the run row is the record of truth and this
 * is only a convenience index over it.
 */
function stampAgent(agentId: string, at: string, status: AgentRunStatus): void {
  try {
    agentRepository.update(agentId, { lastRunAt: at, lastRunStatus: status });
  } catch (error) {
    log.warn(`Could not stamp the last run on agent ${agentId}: ${errorMessage(error)}`);
  }
}

/** Close a run out. `undefined` when the id is unknown; a finished run is left alone. */
export function finishAgentRun(
  id: string,
  outcome: {
    status: Exclude<AgentRunStatus, 'running'>;
    rounds?: number;
    tokens?: GenerationTokenUsage;
    error?: string;
    /**
     * An already-measured duration.
     *
     * A caller that measured the work itself (a channel turn wrapping the reply in
     * `measureUsage`) passes its number so the run row and the usage row report the
     * same milliseconds instead of two clocks a few ms apart.
     */
    durationMs?: number;
  },
): AgentRun | undefined {
  const existing = agentRunRepository.list().find((run) => run.id === id);
  if (!existing) return undefined;
  // A cancelled run must not be overwritten by the adapter's own late failure.
  if (existing.status !== 'running') return existing;

  const completedAt = new Date().toISOString();
  const measured = Date.parse(completedAt) - Date.parse(existing.startedAt);
  const durationMs = outcome.durationMs ?? (Number.isFinite(measured) ? Math.max(0, measured) : 0);
  const updated = agentRunRepository.update(id, {
    status: outcome.status,
    completedAt,
    durationMs,
    ...optional({ rounds: outcome.rounds, tokens: outcome.tokens, error: outcome.error }),
  });
  controllers.delete(id);
  stampAgent(existing.agentId, completedAt, outcome.status);
  recordActivity(updated ?? existing);
  notifyRunFinished(updated ?? existing);
  return updated;
}

/**
 * Record progress mid-run.
 *
 * The tool loop knows how many model rounds it has completed, which is a real
 * step count — the only progress signal this build has. Updating the row as it
 * goes is what lets the panel's "Working now" show something true instead of a
 * percentage nobody measured.
 */
export function updateAgentRunProgress(id: string, rounds: number): AgentRun | undefined {
  const existing = agentRunRepository.list().find((run) => run.id === id);
  if (!existing || existing.status !== 'running') return existing;
  return agentRunRepository.update(id, { rounds });
}

/**
 * Log one activity row for a finished run.
 *
 * Deliberately here rather than at each call site: five surfaces run agents, and a
 * run that went unlogged on one of them would make the Activity panel's "Agents"
 * filter quietly incomplete. A logging failure must never fail the run.
 */
function recordActivity(run: AgentRun): void {
  try {
    const agent = agentRepository.list().find((entry) => entry.id === run.agentId);
    activityRepository.add({
      ...agentRunActivityEvent(run, agent?.name ?? run.agentId),
      id: uuidv4(),
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    log.warn(`Could not log agent run ${run.id}: ${errorMessage(error)}`);
  }
}

/**
 * Called with every run this process closes — completed, failed or cancelled.
 *
 * The seam a *source* hangs off, so this module keeps knowing nothing about job events: the Jobs
 * panel's `agent.run.failed` is one listener, and a second feature can be another. It is the same
 * discipline as `recordActivity` below — the run row is the record of truth, and everything
 * downstream of it is a subscriber.
 */
export type AgentRunListener = (run: AgentRun) => void;

const runListeners = new Set<AgentRunListener>();

/** Subscribe to finished runs. The returned function unsubscribes. */
export function onAgentRunFinished(listener: AgentRunListener): () => void {
  runListeners.add(listener);
  return () => {
    runListeners.delete(listener);
  };
}

/**
 * Tell the listeners. One that throws must not fail the run it is reporting on, so each is called
 * inside its own guard — a listener is a convenience, not part of closing a run out.
 */
function notifyRunFinished(run: AgentRun): void {
  for (const listener of runListeners) {
    try {
      listener(run);
    } catch (error) {
      log.warn(`An agent run listener threw for ${run.id}: ${errorMessage(error)}`);
    }
  }
}

/** Record a failed run. */
export function failAgentRun(id: string, error: unknown): AgentRun | undefined {
  return finishAgentRun(id, { status: 'failed', error: errorMessage(error) });
}

/**
 * Cancel a run: abort the in-flight work and record it as cancelled.
 *
 * Aborting *before* the row is closed is what makes the outcome stick: the caller
 * awaiting the adapter sees its request rejected, and `finishAgentRun` refuses to
 * touch a row that is no longer `running`.
 */
export function cancelAgentRun(id: string, reason = 'Cancelled.'): AgentRun | undefined {
  controllers.get(id)?.abort();
  controllers.delete(id);
  return finishAgentRun(id, { status: 'cancelled', error: reason });
}

/** What a measured run needs to know before it starts, plus its two result selectors. */
export interface MeasuredAgentRun<T> extends AgentRunInput {
  /** A fixed round count, or a selector over the result (e.g. `(r) => r.rounds`). */
  rounds?: number | ((result: T) => number | undefined);
  /** Reported counts, or a selector over the result. */
  tokens?: GenerationTokenUsage | ((result: T) => GenerationTokenUsage | undefined);
  /**
   * Called once with the recorded row — completed, failed **or** cancelled. The
   * Activity log uses this so an agent run's event carries the same
   * `durationMs`/`status`/`tokens` this row does, measured once.
   */
  onRecord?: (run: AgentRun, result?: T) => void;
}

function resolve<T, V>(value: V | ((result: T) => V) | undefined, result: T): V | undefined {
  return typeof value === 'function' ? (value as (result: T) => V)(result) : value;
}

/**
 * Run `fn`, record one completed/failed/cancelled run, and return/re-throw.
 *
 * `fn` receives the abort signal, so the caller threads it into the request it
 * makes. A throw while that signal is aborted is recorded as `cancelled` rather
 * than `failed`: an adapter rejecting an aborted request is not a fault.
 */
export async function measureAgentRun<T>(
  meta: MeasuredAgentRun<T>,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const { rounds: roundsSpec, tokens: tokensSpec, onRecord, ...input } = meta;
  const { run, signal } = startAgentRun(input);

  try {
    const result = await fn(signal);
    const rounds = resolve(roundsSpec, result);
    const tokens = resolve(tokensSpec, result);
    const finished = finishAgentRun(run.id, { status: 'completed', ...optional({ rounds, tokens }) });
    onRecord?.(finished ?? run, result);
    return result;
  } catch (error) {
    const aborted = signal.aborted;
    const finished = finishAgentRun(run.id, {
      status: aborted ? 'cancelled' : 'failed',
      error: aborted ? 'Cancelled.' : errorMessage(error),
    });
    onRecord?.(finished ?? run);
    throw error;
  }
}

/**
 * Mark runs this process is no longer holding as failed.
 *
 * A crash, a reload or a kill leaves a `running` row with no controller behind it,
 * and a run that never ends would inflate "working now" for ever. Only rows older
 * than `staleMs` are touched, so a run that is genuinely in flight elsewhere is
 * never reaped. Returns how many were closed.
 */
export function sweepOrphanedRuns(options: { now?: number; staleMs?: number } = {}): number {
  const now = options.now ?? Date.now();
  const staleMs = options.staleMs ?? STALE_RUN_MS;
  let closed = 0;

  for (const run of agentRunRepository.list()) {
    if (run.status !== 'running') continue;
    if (controllers.has(run.id)) continue;
    const startedAt = Date.parse(run.startedAt);
    if (!Number.isFinite(startedAt) || now - startedAt < staleMs) continue;
    finishAgentRun(run.id, {
      status: 'failed',
      error: 'The server restarted while this run was in flight.',
    });
    closed += 1;
  }

  return closed;
}
