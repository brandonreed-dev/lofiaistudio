import { spawn } from 'child_process';
import type {
  RuntimeLogLevel,
  RuntimeLogLine,
  RuntimeLogPage,
  RuntimeProbeResult,
  RuntimeProcessConfig,
  RuntimeProcessState,
  RuntimeServiceDefinition,
  RuntimeServiceId,
  SupervisorServiceStatus,
  SupervisorSnapshot,
} from '@lofiaistudio/shared';
import {
  defined,
  RUNTIME_PROCESS_LIMITS,
  RUNTIME_SERVICES,
  SUPERVISABLE_SERVICE_IDS,
  serviceById,
} from '@lofiaistudio/shared';
import { createLogger } from '../logger.js';

const log = createLogger('runtime-supervisor');

/**
 * The runtime process supervisor.
 *
 * **What this is, and what it is not.** It launches, stops and relaunches the *external*
 * runtimes you configure, capturing their output — so the Servers panel's
 * Start/Stop/Restart/Logs are facts rather than buttons that toast. It is **not** a
 * sandbox: a stored command runs with this server's privileges, the same trade
 * `docs/code.md` refuses for `▶ Run` and this feature accepts deliberately. Four rules
 * keep that honest:
 *
 * 1. **Nothing is spawned without a stored command** — `no-command` is a refusal, not a
 *    guess from `commandHint`.
 * 2. **Off by default** (`LOFIAISTUDIO_SUPERVISOR`), so an install that wants none of
 *    this behaves exactly as it did before.
 * 3. **Built-ins are refused**: `llama-cpp` and `transformers` execute inside this
 *    process and have no command to run.
 * 4. **Studio only stops what Studio started.** A service already listening on its port
 *    that we have no pid for is reported as running and cannot be stopped here.
 *
 * Everything with an effect on the outside world goes through an injected dep (`spawn`,
 * `killTree`, `probe`, `readConfig`, `endpointFor`, `emitEvent`), so the tests drive the
 * whole state machine without launching anything.
 */

export type SupervisorErrorCode =
  'unavailable' | 'unknown-service' | 'built-in' | 'no-command' | 'already-running' | 'not-running';

export class SupervisorError extends Error {
  readonly code: SupervisorErrorCode;

  constructor(code: SupervisorErrorCode, message: string) {
    super(message);
    this.name = 'SupervisorError';
    this.code = code;
  }
}

/** The subset of a spawned child's stdout/stderr the supervisor reads. */
export interface SupervisedStream {
  on(event: 'data', listener: (chunk: unknown) => void): unknown;
}

/**
 * The subset of a spawned child the supervisor needs.
 *
 * Deliberately flat callbacks rather than Node's `on('close'|'error')` overloads: a fake
 * child is then a small object literal, and no test has to reproduce `ChildProcess`'s
 * typing to exercise the crash paths.
 */
export interface SupervisedChild {
  pid: number | undefined;
  stdout: SupervisedStream | null;
  stderr: SupervisedStream | null;
  onClose: (listener: (code: number | null) => void) => void;
  onError: (listener: (error: Error) => void) => void;
  kill: (signal?: NodeJS.Signals) => boolean;
}

export interface SpawnSupervisedOptions {
  cwd?: string | undefined;
}

export type SpawnSupervisedChild = (command: string, options: SpawnSupervisedOptions) => SupervisedChild;

/** Kill a process tree. **Must never throw** — it runs during teardown. */
export type KillTree = (pid: number) => void;

export type ProbeEndpoint = (url: string) => Promise<RuntimeProbeResult>;

export type RuntimeLifecycleEventType = 'started' | 'stopped' | 'crashed' | 'restarted';

/**
 * A lifecycle transition, handed to `emitEvent` so it can become an activity row and a
 * recorded `runtimeEvents` entry. One emit per transition into `running`, `stopped` or
 * `crashed` — never a stream, so the caller can treat each one as a durable fact.
 */
export interface RuntimeLifecycleEvent {
  service: RuntimeServiceId;
  type: RuntimeLifecycleEventType;
  at: string;
  detail?: string;
}

export interface ProcessSupervisorDeps {
  spawn: SpawnSupervisedChild;
  killTree: KillTree;
  probe: ProbeEndpoint;
  /** The stored process config for a service. */
  readConfig: (service: RuntimeServiceId) => RuntimeProcessConfig | undefined;
  /** The endpoint a service should answer on. */
  endpointFor: (service: RuntimeServiceId) => string | undefined;
  emitEvent: (event: RuntimeLifecycleEvent) => void;
  /** Defaults to the `LOFIAISTUDIO_SUPERVISOR` environment flag. */
  isEnabled?: () => boolean;
  now?: () => Date;
  /** How long a service may stay `starting` before the launch is treated as failed. */
  startTimeoutMs?: number;
  /** How long a graceful stop may take before the process tree is killed. */
  stopGraceMs?: number;
  restartBackoffMs?: (attempt: number) => number;
  /** The crash-loop guard: more than `maxRestarts` inside `windowMs` stops retrying. */
  crashLoop?: { maxRestarts: number; windowMs: number };
  /** Log lines kept per service. */
  logBufferLines?: number;
}

export interface ProcessSupervisor {
  available: () => boolean;
  snapshot: () => SupervisorSnapshot;
  status: (service: RuntimeServiceId) => SupervisorServiceStatus;
  start: (service: RuntimeServiceId) => SupervisorServiceStatus;
  stop: (service: RuntimeServiceId) => SupervisorServiceStatus;
  restart: (service: RuntimeServiceId) => SupervisorServiceStatus;
  logs: (service: RuntimeServiceId, since?: number) => RuntimeLogPage;
  /** Resolves when a service next reaches `running`, `stopped` or `crashed`. */
  settled: (service: RuntimeServiceId) => Promise<SupervisorServiceStatus>;
  startAutoStart: () => Promise<void>;
  stopAll: () => Promise<void>;
}

/** The environment flag that turns supervision on. Absent or falsy means off. */
export const SUPERVISOR_ENV_VAR = 'LOFIAISTUDIO_SUPERVISOR';

/** True when `LOFIAISTUDIO_SUPERVISOR` asks for supervision. */
export function supervisorEnabled(source: NodeJS.ProcessEnv = process.env): boolean {
  const value = source[SUPERVISOR_ENV_VAR]?.trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
}

/** How many lines a single `logs` page returns. */
export const LOG_PAGE_LIMIT = 200;

/** How long a service may stay `starting` by default, and the default stop grace. */
export const DEFAULT_START_TIMEOUT_MS = 60_000;
export const DEFAULT_STOP_GRACE_MS = 5_000;
export const DEFAULT_LOG_BUFFER_LINES = 500;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const ERROR_PATTERN = /\b(error|exception|traceback|refused|failed|failure|fatal|panic)\b/i;
const WARN_PATTERN = /\b(warn|warning|deprecated)\b/i;

/**
 * Classify one output line.
 *
 * A runtime's stderr is not an error by itself — ComfyUI prints its progress there — so
 * stderr defaults to `warn` and only the error vocabulary promotes a line. Without that
 * split the Logs tab's "Errors only" filter would be useless on the one runtime that
 * writes everything to stderr.
 */
export function classifyLogLine(text: string, isStderr: boolean): RuntimeLogLevel {
  if (ERROR_PATTERN.test(text)) return 'error';
  if (WARN_PATTERN.test(text)) return 'warn';
  return isStderr ? 'warn' : 'info';
}

/**
 * Ask an endpoint whether anything is listening.
 *
 * `reachable` means **the endpoint answered at all**: a 401 or a 404 is a running
 * server, and reporting that as unreachable would send the user hunting for a process
 * that is already up. Only a transport failure is `reachable: false`. Redirects are not
 * followed — a runtime that redirects its root still proved it is alive.
 */
export async function probeEndpoint(url: string, timeoutMs = 4_000): Promise<RuntimeProbeResult> {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { reachable: true, status: response.status, latencyMs: Date.now() - started };
  } catch (error) {
    return { reachable: false, latencyMs: Date.now() - started, error: messageOf(error) };
  }
}

/**
 * The real `spawn`, wrapped in the supervisor's narrow child shape.
 *
 * `shell: true` because a stored command *is* a shell string (`python main.py --port
 * 8188`); the command is the user's own, typed by them, and shown verbatim before it
 * runs. `windowsHide` keeps a console window from flashing on Windows.
 */
export function createChildProcessSpawn(spawnFn: typeof spawn = spawn): SpawnSupervisedChild {
  return (command, options) => {
    const child = spawnFn(command, [], {
      ...defined('cwd', options.cwd),
      shell: true,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    return {
      pid: child.pid,
      stdout: (child.stdout ?? null) as SupervisedStream | null,
      stderr: (child.stderr ?? null) as SupervisedStream | null,
      onClose: (listener) => {
        child.on('close', listener);
      },
      onError: (listener) => {
        child.on('error', listener);
      },
      kill: (signal) => child.kill(signal),
    };
  };
}

/**
 * The real tree kill.
 *
 * On Windows a shell-launched runtime spawns children, and `child.kill()` only reaches
 * the shell, so the tree has to go via `taskkill /T`. On POSIX the pid is killed
 * directly — deliberately **not** `process.kill(-pid)`, because the child is not
 * detached and shares this server's process group, so a negative pid would take the
 * server down with it.
 */
export function createKillTree(spawnFn: typeof spawn = spawn): KillTree {
  return (pid) => {
    if (!Number.isInteger(pid) || pid <= 0) return;
    if (process.platform === 'win32') {
      try {
        spawnFn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).unref();
      } catch {
        // Nothing else to try; the exit handler still records the state.
      }
      return;
    }
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Already gone, which is the outcome we wanted.
    }
  };
}

/** Everything the supervisor remembers about one service. */
interface RuntimeState {
  service: RuntimeServiceId;
  state: RuntimeProcessState;
  child?: SupervisedChild;
  pid?: number;
  command?: string;
  startedAt?: string;
  stoppedAt?: string;
  restarts: number;
  lastExitCode?: number;
  lastError?: string;
  logs: RuntimeLogLine[];
  nextSeq: number;
  /** When this service crashed, for the crash-loop guard. */
  crashTimes: number[];
  stopRequested: boolean;
  /** A restart was asked for while the process was still stopping. */
  pendingRestart: boolean;
  /**
   * Why the current launch happened: a first start, or a relaunch (automatic or asked
   * for). It is what the lifecycle event is named from, so pressing Restart reads as
   * `restarted` in the Events list rather than as a second `started`.
   */
  launchReason: 'start' | 'restart';
  /** Set while a failed start is being torn down, so its `close` is not read as a crash. */
  failing: boolean;
  readinessTimer?: ReturnType<typeof setTimeout>;
  forceTimer?: ReturnType<typeof setTimeout>;
  restartTimer?: ReturnType<typeof setTimeout>;
  /** `settled()` callers, resolved on the next transition a caller can act on. */
  waiters: (() => void)[];
}

/** `running`, `stopped` and `crashed` are the states a caller can act on. */
function isSettled(state: RuntimeProcessState): boolean {
  return state === 'running' || state === 'stopped' || state === 'crashed';
}

/** A background timer must never be the reason the process stays alive. */
function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  (timer as { unref?: () => void }).unref?.();
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    unrefTimer(setTimeout(resolve, ms));
  });
}

export function createProcessSupervisor(deps: ProcessSupervisorDeps): ProcessSupervisor {
  const now = deps.now ?? (() => new Date());
  const stamp = (): string => now().toISOString();
  const startTimeoutMs = (): number => deps.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS;
  const stopGraceMs = (): number => deps.stopGraceMs ?? DEFAULT_STOP_GRACE_MS;
  const logBufferLines = (): number => deps.logBufferLines ?? DEFAULT_LOG_BUFFER_LINES;
  const crashLoop = (): { maxRestarts: number; windowMs: number } =>
    deps.crashLoop ?? { maxRestarts: 3, windowMs: 5 * 60_000 };
  const backoffMs = (attempt: number): number =>
    deps.restartBackoffMs?.(attempt) ?? Math.min(30_000, 1_000 * 2 ** (attempt - 1));

  const states = new Map<RuntimeServiceId, RuntimeState>();
  const available = (): boolean => (deps.isEnabled ?? (() => supervisorEnabled()))();

  function ensure(service: RuntimeServiceId): RuntimeState {
    const existing = states.get(service);
    if (existing) return existing;
    const created: RuntimeState = {
      service,
      state: 'stopped',
      restarts: 0,
      logs: [],
      nextSeq: 1,
      crashTimes: [],
      stopRequested: false,
      pendingRestart: false,
      launchReason: 'start',
      failing: false,
      waiters: [],
    };
    states.set(service, created);
    return created;
  }

  function clearTimer(state: RuntimeState, key: 'readinessTimer' | 'forceTimer' | 'restartTimer'): void {
    const timer = state[key];
    if (timer) clearTimeout(timer);
    delete state[key];
  }

  /** Resolve everyone waiting on this service reaching a state they can act on. */
  function settle(state: RuntimeState): void {
    for (const waiter of state.waiters.splice(0)) waiter();
  }

  function emit(service: RuntimeServiceId, type: RuntimeLifecycleEventType, detail?: string): void {
    const event: RuntimeLifecycleEvent = { service, type, at: stamp(), ...defined('detail', detail) };
    try {
      deps.emitEvent(event);
    } catch (error) {
      // A listener that throws must never break supervision.
      log.warn(`Lifecycle listener failed for ${service}: ${messageOf(error)}`);
    }
  }

  /** One entry per output line, so the Logs tab's filters and cursor are line-based. */
  function appendLog(state: RuntimeState, level: RuntimeLogLevel, text: string): void {
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.trimEnd();
      if (!line) continue;
      state.logs.push({ seq: state.nextSeq, at: stamp(), level, text: line });
      state.nextSeq += 1;
    }
    const overflow = state.logs.length - logBufferLines();
    if (overflow > 0) state.logs.splice(0, overflow);
  }

  function publicStatus(service: RuntimeServiceId): SupervisorServiceStatus {
    const definition = RUNTIME_SERVICES[service];
    const state = ensure(service);
    return {
      service,
      label: definition.label,
      kind: definition.kind,
      adapters: [...definition.adapters],
      state: state.state,
      restarts: state.restarts,
      ...defined('command', state.command),
      ...defined('pid', state.pid),
      ...defined('startedAt', state.startedAt),
      ...defined('stoppedAt', state.stoppedAt),
      ...defined('lastExitCode', state.lastExitCode),
      ...defined('lastError', state.lastError),
    };
  }

  /**
   * Spawn a service and start probing for readiness.
   *
   * Returns as soon as the process exists: readiness is a *background* question (ComfyUI
   * can take a minute), so a route that blocked on it would hold the request open for the
   * whole start timeout. The panel polls `GET /api/runtimes/supervisor` and watches the
   * state move `starting → running`, which is what its chip shows.
   */
  function launch(
    service: RuntimeServiceId,
    command: string,
    config: RuntimeProcessConfig,
    reason: 'start' | 'restart' = 'start',
  ): void {
    const state = ensure(service);
    state.stopRequested = false;
    // A launch invalidates any pending teardown: a stale `close` from a killed start must
    // not be read as this process's exit.
    state.failing = false;
    state.launchReason = reason;
    state.state = 'starting';
    state.command = command;
    state.startedAt = stamp();
    delete state.stoppedAt;
    delete state.lastError;
    appendLog(state, 'info', `$ ${command}`);

    let child: SupervisedChild;
    try {
      // An empty cwd means "inherit the server's working directory" — passing `''` to
      // `spawn` would fail with ENOENT for a directory that was never named.
      child = deps.spawn(command, { cwd: config.cwd?.trim() ? config.cwd : undefined });
    } catch (error) {
      const reason = messageOf(error);
      state.state = 'crashed';
      state.lastError = `Could not launch: ${reason}`;
      appendLog(state, 'error', state.lastError);
      emit(service, 'crashed', state.lastError);
      settle(state);
      maybeRestart(service);
      return;
    }

    state.child = child;
    if (child.pid !== undefined) state.pid = child.pid;
    appendLog(state, 'info', child.pid === undefined ? 'Launched.' : `Launched (pid ${child.pid}).`);
    child.stdout?.on('data', (chunk) => appendLog(state, classifyLogLine(String(chunk), false), String(chunk)));
    child.stderr?.on('data', (chunk) => appendLog(state, classifyLogLine(String(chunk), true), String(chunk)));
    child.onError((error) => {
      state.lastError = messageOf(error);
      appendLog(state, 'error', state.lastError);
    });
    child.onClose((code) => handleExit(service, code));
    scheduleReadiness(service, config);
  }

  /** The readiness cadence: the stored health interval, clamped to the shared bounds. */
  function readinessIntervalMs(config: RuntimeProcessConfig): number {
    const configured = config.healthIntervalSec ?? RUNTIME_PROCESS_LIMITS.minHealthIntervalSec;
    const clamped = Math.min(
      RUNTIME_PROCESS_LIMITS.maxHealthIntervalSec,
      Math.max(RUNTIME_PROCESS_LIMITS.minHealthIntervalSec, configured),
    );
    return clamped * 1000;
  }

  function scheduleReadiness(service: RuntimeServiceId, config: RuntimeProcessConfig): void {
    const state = ensure(service);
    const url = deps.endpointFor(service);
    const intervalMs = readinessIntervalMs(config);
    const deadline = now().getTime() + startTimeoutMs();

    const tick = async (): Promise<void> => {
      if (state.state !== 'starting') return;
      if (!url) {
        // No endpoint to ask: the process existing is the only thing we can observe.
        markRunning(service);
        return;
      }
      let result: RuntimeProbeResult;
      try {
        result = await deps.probe(url);
      } catch (error) {
        result = { reachable: false, latencyMs: 0, error: messageOf(error) };
      }
      if (state.state !== 'starting') return;
      if (result.reachable) {
        markRunning(service, result.latencyMs);
        return;
      }
      if (now().getTime() >= deadline) {
        failStart(service, url);
        return;
      }
      state.readinessTimer = setTimeout(() => void tick(), intervalMs);
      unrefTimer(state.readinessTimer);
    };

    void tick();
  }

  function markRunning(service: RuntimeServiceId, latencyMs?: number): void {
    const state = ensure(service);
    clearTimer(state, 'readinessTimer');
    state.state = 'running';
    const detail = latencyMs === undefined ? undefined : `answered in ${latencyMs} ms`;
    appendLog(state, 'info', detail ? `Ready — ${detail}.` : 'Ready.');
    // One emit per transition into `running`, named from how the launch was triggered, so
    // an automatic relaunch and a user-pressed Restart both read as `restarted`.
    emit(service, state.launchReason === 'restart' ? 'restarted' : 'started', detail);
    settle(state);
  }

  /**
   * A launch that never became ready.
   *
   * The process is torn down rather than left running: a runtime that has not answered
   * after the start timeout is a failure the user needs to see, and leaving it alive
   * would leak an orphan holding the port — which would then make the *next* start fail
   * for a reason that has nothing to do with the real one.
   */
  function failStart(service: RuntimeServiceId, url: string): void {
    const state = ensure(service);
    clearTimer(state, 'readinessTimer');
    const child = state.child;
    const pid = state.pid;
    state.failing = true;
    delete state.child;
    delete state.pid;
    try {
      child?.kill('SIGKILL');
    } catch {
      // Already gone.
    }
    if (pid !== undefined) deps.killTree(pid);

    state.state = 'crashed';
    state.lastError = `Did not answer on ${url} within ${Math.round(startTimeoutMs() / 1000)}s.`;
    appendLog(state, 'error', state.lastError);
    emit(service, 'crashed', state.lastError);
    settle(state);
    maybeRestart(service);
  }

  function handleExit(service: RuntimeServiceId, code: number | null): void {
    const state = ensure(service);
    if (state.failing) {
      // The `close` from `failStart`'s own kill; that path already recorded the failure.
      state.failing = false;
      return;
    }
    delete state.child;
    delete state.pid;
    if (code !== null) state.lastExitCode = code;
    clearTimer(state, 'readinessTimer');
    clearTimer(state, 'forceTimer');

    if (state.stopRequested) {
      state.stopRequested = false;
      state.state = 'stopped';
      state.stoppedAt = stamp();
      appendLog(state, 'info', code === null ? 'Stopped.' : `Stopped (exit ${code}).`);
      emit(service, 'stopped', code === null ? undefined : `exit code ${code}`);
      settle(state);
      // A restart asked for while the process was still stopping.
      if (state.pendingRestart) {
        state.pendingRestart = false;
        const command = (state.command ?? '').trim();
        if (command) launch(service, command, deps.readConfig(service) ?? {}, 'restart');
      }
      return;
    }

    state.state = 'crashed';
    state.lastError = code === null ? 'The process exited unexpectedly.' : `Exited with code ${code}.`;
    appendLog(state, 'error', state.lastError);
    emit(service, 'crashed', state.lastError);
    settle(state);
    maybeRestart(service);
  }

  /**
   * Relaunch after a crash, if the service asked for it.
   *
   * The guard is the important half: `restartOnCrash` on a runtime that fails to start is
   * a loop, so more than `maxRestarts` crashes inside the window stops retrying and says
   * why. That is the `eventLedger` cooldown reasoning applied to a process.
   */
  function maybeRestart(service: RuntimeServiceId): void {
    const state = ensure(service);
    const config = deps.readConfig(service) ?? {};
    if (!config.restartOnCrash) return;
    const command = (state.command ?? '').trim();
    if (!command) return;

    const at = now().getTime();
    const { maxRestarts, windowMs } = crashLoop();
    state.crashTimes = [...state.crashTimes.filter((time) => at - time < windowMs), at];
    if (state.crashTimes.length > maxRestarts) {
      const minutes = Math.round(windowMs / 60_000);
      state.lastError = `Crash loop: ${state.crashTimes.length} crashes in ${minutes} minutes — automatic restarts stopped.`;
      appendLog(state, 'error', state.lastError);
      settle(state);
      return;
    }

    state.restarts += 1;
    state.state = 'restarting';
    const waitMs = backoffMs(state.restarts);
    appendLog(state, 'info', `Restarting in ${Math.round(waitMs / 1000)}s (attempt ${state.restarts}).`);
    state.restartTimer = setTimeout(() => {
      if (state.state !== 'restarting') return;
      launch(service, command, deps.readConfig(service) ?? {}, 'restart');
    }, waitMs);
    unrefTimer(state.restartTimer);
  }

  /** Availability, then the service, then whether it can have a process at all. */
  function requireSupervisable(service: RuntimeServiceId): RuntimeServiceDefinition {
    if (!available()) {
      throw new SupervisorError(
        'unavailable',
        `Process supervision is off. Set ${SUPERVISOR_ENV_VAR}=1 and restart the server to enable it.`,
      );
    }
    const definition = serviceById(service);
    if (!definition) {
      throw new SupervisorError('unknown-service', `Unknown runtime service: ${service}`);
    }
    if (definition.kind !== 'external') {
      throw new SupervisorError(
        'built-in',
        `${definition.label} runs inside LoFi AI Studio and has no process to manage.`,
      );
    }
    return definition;
  }

  function start(service: RuntimeServiceId): SupervisorServiceStatus {
    const definition = requireSupervisable(service);
    const state = ensure(service);
    if (state.state !== 'stopped' && state.state !== 'crashed') {
      throw new SupervisorError('already-running', `${definition.label} is already ${state.state}.`);
    }
    const config = deps.readConfig(service) ?? {};
    const command = (config.command ?? '').trim();
    if (!command) {
      throw new SupervisorError(
        'no-command',
        `No launch command is stored for ${definition.label}. Set one in Configure first.`,
      );
    }
    launch(service, command, config);
    return publicStatus(service);
  }

  function stop(service: RuntimeServiceId): SupervisorServiceStatus {
    const definition = requireSupervisable(service);
    const state = ensure(service);
    if (state.state !== 'running' && state.state !== 'starting' && state.state !== 'restarting') {
      throw new SupervisorError('not-running', `${definition.label} is not running.`);
    }
    clearTimer(state, 'readinessTimer');
    clearTimer(state, 'restartTimer');

    if (!state.child) {
      // Waiting out a restart backoff with nothing spawned: there is nothing to kill.
      state.stopRequested = false;
      state.state = 'stopped';
      state.stoppedAt = stamp();
      emit(service, 'stopped');
      settle(state);
      return publicStatus(service);
    }

    state.stopRequested = true;
    state.state = 'stopping';
    const pid = state.pid;
    try {
      state.child.kill('SIGTERM');
    } catch {
      // Already gone; the close handler still runs and finishes the transition.
    }
    state.forceTimer = setTimeout(() => {
      if (state.state === 'stopping' && pid !== undefined) deps.killTree(pid);
    }, stopGraceMs());
    unrefTimer(state.forceTimer);
    return publicStatus(service);
  }

  function restart(service: RuntimeServiceId): SupervisorServiceStatus {
    requireSupervisable(service);
    const state = ensure(service);
    if (state.state === 'stopped' || state.state === 'crashed') return start(service);

    const config = deps.readConfig(service) ?? {};
    if (!(config.command ?? '').trim()) {
      throw new SupervisorError(
        'no-command',
        `No launch command is stored for ${RUNTIME_SERVICES[service].label}. Set one in Configure first.`,
      );
    }
    // The port has to be released before the new process can bind it, so the relaunch is
    // driven from the exit handler rather than fired here.
    state.pendingRestart = true;
    return stop(service);
  }

  function logs(service: RuntimeServiceId, since = 0): RuntimeLogPage {
    if (!serviceById(service)) {
      throw new SupervisorError('unknown-service', `Unknown runtime service: ${service}`);
    }
    const state = states.get(service);
    const fresh = (state?.logs ?? []).filter((line) => line.seq > since);
    const lines = fresh.slice(-LOG_PAGE_LIMIT);
    const last = lines[lines.length - 1];
    return { service, lines, nextSince: last ? last.seq : since };
  }

  function settled(service: RuntimeServiceId): Promise<SupervisorServiceStatus> {
    const state = ensure(service);
    if (isSettled(state.state)) return Promise.resolve(publicStatus(service));
    return new Promise((resolve) => {
      state.waiters.push(() => resolve(publicStatus(service)));
    });
  }

  /**
   * Launch every service configured to auto-start.
   *
   * Awaited by the boot path (fire-and-forget from `index.ts`) so a service that fails to
   * come up is logged once, with its reason, instead of sitting silently in `starting`.
   */
  async function startAutoStart(): Promise<void> {
    if (!available()) {
      log.info(`Process supervision is off (set ${SUPERVISOR_ENV_VAR}=1 to enable Start/Stop).`);
      return;
    }
    for (const service of SUPERVISABLE_SERVICE_IDS) {
      const config = deps.readConfig(service) ?? {};
      if (!config.autoStart) continue;
      if (!(config.command ?? '').trim()) {
        log.warn(`${service} is set to auto-start but has no launch command — skipped.`);
        continue;
      }
      try {
        start(service);
      } catch (error) {
        log.warn(`Could not auto-start ${service}: ${messageOf(error)}`);
        continue;
      }
      const arrived = await Promise.race([
        settled(service).then(() => true),
        delay(startTimeoutMs() + 1_000).then(() => false),
      ]);
      const status = publicStatus(service);
      if (!arrived || status.state !== 'running') {
        log.warn(`${service} did not come up (${status.state}${status.lastError ? `: ${status.lastError}` : ''}).`);
      } else {
        log.info(`${service} is up${status.pid === undefined ? '' : ` (pid ${status.pid})`}.`);
      }
    }
  }

  /**
   * Stop everything this process launched, on shutdown.
   *
   * Runs before `server.close()`: a surviving child keeps the port — and the event loop —
   * alive, the same reason the IMAP sockets are torn down there.
   */
  async function stopAll(): Promise<void> {
    const live = [...states.values()].filter((state) => state.state !== 'stopped' && state.state !== 'crashed');
    await Promise.all(
      live.map(async (state) => {
        try {
          stop(state.service);
        } catch {
          return;
        }
        const arrived = await Promise.race([
          settled(state.service).then(() => true),
          delay(stopGraceMs() + 1_000).then(() => false),
        ]);
        if (!arrived && state.pid !== undefined) deps.killTree(state.pid);
      }),
    );
  }

  return {
    available,
    // Every service, built-ins included: the panel renders one list and uses `kind` to
    // decide whether a Start button is meaningful at all.
    snapshot: () => ({
      enabled: available(),
      services: (Object.keys(RUNTIME_SERVICES) as RuntimeServiceId[]).map((service) => publicStatus(service)),
    }),
    status: publicStatus,
    start,
    stop,
    restart,
    logs,
    settled,
    startAutoStart,
    stopAll,
  };
}
