import { EventEmitter } from 'events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeProcessConfig, RuntimeServiceId } from '@lofiaistudio/shared';
import {
  classifyLogLine,
  createProcessSupervisor,
  probeEndpoint,
  supervisorEnabled,
  SupervisorError,
  SUPERVISOR_ENV_VAR,
  type RuntimeLifecycleEvent,
  type SupervisedChild,
  type SupervisedStream,
} from './processSupervisor.js';

/**
 * The process supervisor.
 *
 * Nothing here launches a process: `spawn`, `killTree` and `probe` are injected, so the
 * whole state machine — readiness, stop, crash, automatic restart, the crash-loop guard,
 * teardown — is driven from a fake child and fake timers. That is the point of the
 * dependency shape, and it is also the only way to test a crash loop without waiting five
 * minutes for a real one.
 */

interface FakeChild extends SupervisedChild {
  emitStdout: (text: string) => void;
  emitStderr: (text: string) => void;
  exit: (code: number | null) => void;
  fail: (error: Error) => void;
  signals: (NodeJS.Signals | undefined)[];
}

function fakeChild(pid = 4242): FakeChild {
  const stdout = new EventEmitter();
  const stderr = new EventEmitter();
  let closeListener: ((code: number | null) => void) | undefined;
  let errorListener: ((error: Error) => void) | undefined;
  const signals: (NodeJS.Signals | undefined)[] = [];

  return {
    pid,
    stdout: stdout as unknown as SupervisedStream,
    stderr: stderr as unknown as SupervisedStream,
    onClose: (listener) => {
      closeListener = listener;
    },
    onError: (listener) => {
      errorListener = listener;
    },
    kill: (signal) => {
      signals.push(signal);
      return true;
    },
    emitStdout: (text) => void stdout.emit('data', text),
    emitStderr: (text) => void stderr.emit('data', text),
    exit: (code) => closeListener?.(code),
    fail: (error) => errorListener?.(error),
    signals,
  };
}

interface HarnessOptions {
  config?: Partial<Record<RuntimeServiceId, RuntimeProcessConfig>>;
  enabled?: boolean;
  reachable?: boolean;
  endpoint?: string | undefined;
  logBufferLines?: number;
}

function harness(options: HarnessOptions = {}) {
  const children: FakeChild[] = [];
  const spawned: { command: string; cwd: string | undefined }[] = [];
  const events: RuntimeLifecycleEvent[] = [];
  const killTree = vi.fn();
  const probe = vi.fn(async () => ({ reachable: options.reachable ?? true, latencyMs: 12 }));
  const configs = options.config ?? {};

  const supervisor = createProcessSupervisor({
    spawn: (command, spawnOptions) => {
      spawned.push({ command, cwd: spawnOptions.cwd });
      const child = fakeChild();
      children.push(child);
      return child;
    },
    killTree,
    probe,
    readConfig: (service) => configs[service],
    endpointFor: () => ('endpoint' in options ? options.endpoint : 'http://localhost:11434'),
    emitEvent: (event) => events.push(event),
    isEnabled: () => options.enabled ?? true,
    startTimeoutMs: 10_000,
    stopGraceMs: 1_000,
    restartBackoffMs: () => 1_000,
    crashLoop: { maxRestarts: 2, windowMs: 60_000 },
    ...(options.logBufferLines === undefined ? {} : { logBufferLines: options.logBufferLines }),
  });

  return { supervisor, children, spawned, events, killTree, probe };
}

const RUNNING_CONFIG: Partial<Record<RuntimeServiceId, RuntimeProcessConfig>> = {
  ollama: { command: 'ollama serve', cwd: 'C:\\ollama' },
};

/** Drive a service to `running` — start, then let the readiness probe answer. */
async function startRunning(harnessed: ReturnType<typeof harness>, service: RuntimeServiceId = 'ollama') {
  harnessed.supervisor.start(service);
  await vi.advanceTimersByTimeAsync(0);
}

describe('createProcessSupervisor', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reports the flag it is gated on', () => {
    expect(harness({ enabled: true }).supervisor.available()).toBe(true);
    expect(harness({ enabled: false }).supervisor.available()).toBe(false);
    expect(harness({ enabled: false }).supervisor.snapshot().enabled).toBe(false);
  });

  it('refuses every action while supervision is off', () => {
    const h = harness({ enabled: false, config: RUNNING_CONFIG });

    expect(() => h.supervisor.start('ollama')).toThrow(SupervisorError);
    expect(() => h.supervisor.start('ollama')).toThrow(/Process supervision is off/);
    expect(h.children).toHaveLength(0);
  });

  it('refuses a service with no stored command rather than guessing one', () => {
    const h = harness({ config: {} });

    // `commandHint` is a suggestion for the Configure tab, never a default.
    expect(() => h.supervisor.start('ollama')).toThrow(/No launch command is stored for Ollama/);
    expect(h.children).toHaveLength(0);
  });

  it('refuses to launch a built-in runtime', () => {
    const h = harness({ config: RUNNING_CONFIG });

    expect(() => h.supervisor.start('llama-cpp')).toThrow(/runs inside LoFi AI Studio/);
  });

  it('refuses an unknown service', () => {
    const h = harness({ config: RUNNING_CONFIG });

    expect(() => h.supervisor.start('a1111' as never)).toThrow(/Unknown runtime service/);
  });

  it('starts a service, probes it, and only then calls it running', async () => {
    const h = harness({ config: RUNNING_CONFIG });

    const started = h.supervisor.start('ollama');
    expect(started.state).toBe('starting');
    expect(h.spawned).toEqual([{ command: 'ollama serve', cwd: 'C:\\ollama' }]);

    await vi.advanceTimersByTimeAsync(0);

    // The probe answering is what makes the state a fact rather than a spinner drawn over
    // a `spawn()` call that already returned.
    expect(h.probe).toHaveBeenCalledWith('http://localhost:11434');
    expect(h.supervisor.status('ollama').state).toBe('running');
    expect(h.supervisor.status('ollama').pid).toBe(4242);
    expect(h.events.map((event) => event.type)).toEqual(['started']);
  });

  it('refuses a second start while the first is still in flight', () => {
    const h = harness({ config: RUNNING_CONFIG });

    h.supervisor.start('ollama');
    expect(() => h.supervisor.start('ollama')).toThrow(/is already starting/);
  });

  it('treats a start that never answers as a failure and tears the process down', async () => {
    const h = harness({ config: RUNNING_CONFIG, reachable: false });

    h.supervisor.start('ollama');
    await vi.advanceTimersByTimeAsync(10_000);

    const status = h.supervisor.status('ollama');
    expect(status.state).toBe('crashed');
    expect(status.lastError).toMatch(/Did not answer on http:\/\/localhost:11434 within 10s/);
    // Leaving it alive would leak an orphan holding the port, which would then make the
    // *next* start fail for a reason that has nothing to do with the real one.
    expect(h.children[0]?.signals).toContain('SIGKILL');
    expect(h.killTree).toHaveBeenCalledWith(4242);
    expect(h.events.map((event) => event.type)).toEqual(['crashed']);
  });

  it('reports a spawn that throws instead of leaving the service starting', () => {
    const supervisor = createProcessSupervisor({
      spawn: () => {
        throw new Error('ENOENT');
      },
      killTree: vi.fn(),
      probe: vi.fn(async () => ({ reachable: true, latencyMs: 1 })),
      readConfig: () => ({ command: 'nope' }),
      endpointFor: () => 'http://localhost:11434',
      emitEvent: vi.fn(),
      isEnabled: () => true,
    });

    const status = supervisor.start('ollama');
    expect(status.state).toBe('crashed');
    expect(status.lastError).toMatch(/Could not launch: ENOENT/);
  });
});

describe('process lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops a running service gracefully and records the exit', async () => {
    const h = harness({ config: RUNNING_CONFIG });
    await startRunning(h);

    const stopping = h.supervisor.stop('ollama');
    expect(stopping.state).toBe('stopping');
    expect(h.children[0]?.signals).toEqual(['SIGTERM']);

    h.children[0]?.exit(0);

    const stopped = h.supervisor.status('ollama');
    expect(stopped.state).toBe('stopped');
    expect(stopped.lastExitCode).toBe(0);
    expect(stopped.stoppedAt).toBeTruthy();
    expect(h.events.map((event) => event.type)).toEqual(['started', 'stopped']);
  });

  it('refuses to stop something that is not running', () => {
    const h = harness({ config: RUNNING_CONFIG });

    expect(() => h.supervisor.stop('ollama')).toThrow(/is not running/);
  });

  it('force-kills the tree when a stop overruns its grace period', async () => {
    const h = harness({ config: RUNNING_CONFIG });
    await startRunning(h);

    h.supervisor.stop('ollama');
    await vi.advanceTimersByTimeAsync(1_000);

    // The fake child never exits, which is exactly the wedged-runtime case the grace
    // period exists for.
    expect(h.killTree).toHaveBeenCalledWith(4242);
    expect(h.children[0]?.signals).toEqual(['SIGTERM']);
  });

  it('records an unexpected exit as a crash', async () => {
    const h = harness({ config: RUNNING_CONFIG });
    await startRunning(h);

    h.children[0]?.exit(1);

    const status = h.supervisor.status('ollama');
    expect(status.state).toBe('crashed');
    expect(status.lastError).toMatch(/Exited with code 1/);
    expect(status.lastExitCode).toBe(1);
    expect(h.events.map((event) => event.type)).toEqual(['started', 'crashed']);
  });

  it('relaunches after a crash when asked, and reports it as a restart', async () => {
    const h = harness({ config: { ollama: { command: 'ollama serve', restartOnCrash: true } } });
    await startRunning(h);

    h.children[0]?.exit(1);
    expect(h.supervisor.status('ollama').state).toBe('restarting');

    await vi.advanceTimersByTimeAsync(1_000);

    expect(h.children).toHaveLength(2);
    expect(h.supervisor.status('ollama').state).toBe('running');
    expect(h.supervisor.status('ollama').restarts).toBe(1);
    // `restarted`, not a second `started`: the Events list should read as a relaunch.
    expect(h.events.map((event) => event.type)).toEqual(['started', 'crashed', 'restarted']);
  });

  it('stops retrying after a crash loop, and says why', async () => {
    const h = harness({ config: { ollama: { command: 'ollama serve', restartOnCrash: true } } });
    await startRunning(h);

    h.children[0]?.exit(1);
    await vi.advanceTimersByTimeAsync(1_000);
    h.children[1]?.exit(1);
    await vi.advanceTimersByTimeAsync(1_000);
    h.children[2]?.exit(1);

    const status = h.supervisor.status('ollama');
    expect(status.state).toBe('crashed');
    expect(status.lastError).toMatch(/Crash loop: 3 crashes/);

    // The guard is the point: `restartOnCrash` on a runtime that fails to start is a loop.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.children).toHaveLength(3);
  });

  it('relaunches a restart only once the port is free', async () => {
    const h = harness({ config: RUNNING_CONFIG });
    await startRunning(h);

    expect(h.supervisor.restart('ollama').state).toBe('stopping');
    expect(h.children).toHaveLength(1);

    // The relaunch waits for the exit, because the new process could not bind the port.
    h.children[0]?.exit(0);
    await vi.advanceTimersByTimeAsync(0);

    expect(h.children).toHaveLength(2);
    expect(h.supervisor.status('ollama').state).toBe('running');
    expect(h.events.map((event) => event.type)).toEqual(['started', 'stopped', 'restarted']);
  });

  it('treats a restart of a stopped service as a start', () => {
    const h = harness({ config: RUNNING_CONFIG });

    expect(h.supervisor.restart('ollama').state).toBe('starting');
  });

  it('cancels a scheduled restart when the service is stopped', async () => {
    const h = harness({ config: { ollama: { command: 'ollama serve', restartOnCrash: true } } });
    await startRunning(h);

    h.children[0]?.exit(1);
    expect(h.supervisor.status('ollama').state).toBe('restarting');

    // Nothing is spawned while the backoff is pending, so stopping is a state change
    // rather than a kill.
    expect(h.supervisor.stop('ollama').state).toBe('stopped');
    expect(h.killTree).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.children).toHaveLength(1);
  });

  it('describes every service, built-ins included', () => {
    const h = harness({ config: RUNNING_CONFIG });

    const snapshot = h.supervisor.snapshot();
    expect(snapshot.services.map((service) => service.service)).toEqual([
      'llama-cpp',
      'transformers',
      'ollama',
      'comfyui',
      'qwen3-audio',
      'unsloth',
      'openai-compatible',
    ]);
    // The qwen3 pair is one service, which is what stops the panel reporting a port
    // conflict for two adapters that are supposed to share a process.
    expect(snapshot.services.find((service) => service.service === 'qwen3-audio')?.adapters).toEqual([
      'qwen3-asr',
      'qwen3-tts',
    ]);
    expect(snapshot.services.find((service) => service.service === 'llama-cpp')?.kind).toBe('built-in');
  });
});

describe('logs, auto-start and teardown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('captures stdout, stderr and the lifecycle as classified lines', async () => {
    const h = harness({ config: RUNNING_CONFIG });
    await startRunning(h);

    h.children[0]?.emitStdout('listening on 11434\n');
    h.children[0]?.emitStdout('ERROR: model failed to load');
    h.children[0]?.emitStderr('WARN: slow disk');

    const page = h.supervisor.logs('ollama');
    const line = (needle: string) => page.lines.find((entry) => entry.text.includes(needle));

    expect(page.lines[0]?.text).toBe('$ ollama serve');
    expect(line('listening on 11434')?.level).toBe('info');
    expect(line('ERROR: model failed')?.level).toBe('error');
    expect(line('WARN: slow disk')?.level).toBe('warn');
    expect(line('Ready')?.level).toBe('info');
  });

  it('pages from a cursor, and repeats it when nothing is new', async () => {
    const h = harness({ config: RUNNING_CONFIG });
    await startRunning(h);

    const all = h.supervisor.logs('ollama');
    const cursor = all.lines[0]!.seq;
    const rest = h.supervisor.logs('ollama', cursor);

    expect(rest.lines[0]?.seq).toBe(cursor + 1);
    expect(rest.nextSince).toBe(all.nextSince);
    // A poller that has seen everything gets an empty page and the same cursor back.
    expect(h.supervisor.logs('ollama', all.nextSince)).toEqual({
      service: 'ollama',
      lines: [],
      nextSince: all.nextSince,
    });
  });

  it('bounds the buffer, so a chatty runtime cannot grow it for ever', async () => {
    const h = harness({ config: RUNNING_CONFIG, logBufferLines: 2 });
    await startRunning(h);

    const page = h.supervisor.logs('ollama');
    expect(page.lines).toHaveLength(2);
    expect(page.lines[0]?.text).toMatch(/^Launched/);
  });

  it('refuses logs for a service it does not know', () => {
    const h = harness({ config: RUNNING_CONFIG });

    expect(() => h.supervisor.logs('a1111' as never)).toThrow(/Unknown runtime service/);
  });

  it('auto-starts only services with both a command and the flag', async () => {
    const h = harness({
      config: {
        ollama: { command: 'ollama serve', autoStart: true },
        comfyui: { autoStart: true },
        unsloth: { command: 'unsloth studio --port 8888' },
      },
    });

    await h.supervisor.startAutoStart();

    expect(h.spawned.map((entry) => entry.command)).toEqual(['ollama serve']);
    expect(h.supervisor.status('ollama').state).toBe('running');
  });

  it('auto-starts nothing while supervision is off', async () => {
    const h = harness({ enabled: false, config: { ollama: { command: 'ollama serve', autoStart: true } } });

    await h.supervisor.startAutoStart();

    expect(h.children).toHaveLength(0);
  });

  it('stops what it launched on teardown, force-killing anything that will not exit', async () => {
    const h = harness({ config: RUNNING_CONFIG });
    await startRunning(h);

    const teardown = h.supervisor.stopAll();
    await vi.advanceTimersByTimeAsync(2_000);
    await teardown;

    expect(h.children[0]?.signals).toEqual(['SIGTERM']);
    expect(h.killTree).toHaveBeenCalledWith(4242);
  });

  it('resolves settled once the service is running, and immediately when it never started', async () => {
    const h = harness({ config: RUNNING_CONFIG });

    expect((await h.supervisor.settled('ollama')).state).toBe('stopped');

    h.supervisor.start('ollama');
    const waiting = h.supervisor.settled('ollama');
    await vi.advanceTimersByTimeAsync(0);

    expect((await waiting).state).toBe('running');
  });
});

describe('supervisor helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the environment flag, treating anything else as off', () => {
    expect(supervisorEnabled({ [SUPERVISOR_ENV_VAR]: '1' } as NodeJS.ProcessEnv)).toBe(true);
    expect(supervisorEnabled({ [SUPERVISOR_ENV_VAR]: ' TRUE ' } as NodeJS.ProcessEnv)).toBe(true);
    expect(supervisorEnabled({ [SUPERVISOR_ENV_VAR]: 'yes' } as NodeJS.ProcessEnv)).toBe(true);
    expect(supervisorEnabled({ [SUPERVISOR_ENV_VAR]: '0' } as NodeJS.ProcessEnv)).toBe(false);
    expect(supervisorEnabled({} as NodeJS.ProcessEnv)).toBe(false);
  });

  it('classifies a line by its vocabulary, not by which stream it arrived on', () => {
    expect(classifyLogLine('listening on 11434', false)).toBe('info');
    expect(classifyLogLine('ERROR: boom', false)).toBe('error');
    expect(classifyLogLine('Traceback (most recent call last)', true)).toBe('error');
    expect(classifyLogLine('deprecated flag', false)).toBe('warn');
    // ComfyUI writes its progress to stderr, so stderr alone cannot mean "error".
    expect(classifyLogLine('progress 40%', true)).toBe('warn');
  });

  it('treats any answer as reachable, and only a transport failure as unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Ollama is running', { status: 200 })),
    );
    expect(await probeEndpoint('http://localhost:11434')).toMatchObject({ reachable: true, status: 200 });

    // A 401 is a running server that wants a key — not an unreachable one.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('unauthorized', { status: 401 })),
    );
    expect(await probeEndpoint('http://localhost:8888')).toMatchObject({ reachable: true, status: 401 });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );
    const failed = await probeEndpoint('http://localhost:8188');
    expect(failed.reachable).toBe(false);
    expect(failed.error).toMatch(/ECONNREFUSED/);
  });
});
