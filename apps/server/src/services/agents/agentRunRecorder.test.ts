import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentRun } from '@lofiaistudio/shared';

/**
 * The recorder is tested against an in-memory repository, like `usageRecorder`:
 * the interesting behaviour is the *rules* — when a row is written, what counts as
 * a failure versus a cancellation, and that an absent token count stays absent.
 */

const mocks = vi.hoisted(() => ({
  runs: [] as AgentRun[],
  activity: [] as Record<string, unknown>[],
  agents: [] as Array<{ id: string; name: string }>,
  updateAgent: vi.fn(),
}));

vi.mock('../repositories/index.js', () => ({
  agentRunRepository: {
    list: () => mocks.runs,
    add: (run: AgentRun) => {
      mocks.runs.push(run);
      return run;
    },
    update: (id: string, patch: Partial<AgentRun>) => {
      const index = mocks.runs.findIndex((run) => run.id === id);
      if (index < 0) return undefined;
      mocks.runs[index] = { ...mocks.runs[index]!, ...patch } as AgentRun;
      return mocks.runs[index];
    },
    replace: (items: AgentRun[]) => {
      mocks.runs = items;
    },
  },
  agentRepository: { list: () => mocks.agents, update: mocks.updateAgent },
  // The run's project is resolved from the agent; no stored projects means every fixture resolves
  // to Internal, which is what these tests assumed before attribution existed.
  projectRepository: { list: () => [] },
  activityRepository: {
    add: (event: Record<string, unknown>) => {
      mocks.activity.push(event);
      return event;
    },
  },
}));

vi.mock('../logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

const {
  STALE_RUN_MS,
  activeRunCount,
  cancelAgentRun,
  failAgentRun,
  finishAgentRun,
  isRunActive,
  measureAgentRun,
  onAgentRunFinished,
  startAgentRun,
  sweepOrphanedRuns,
  updateAgentRunProgress,
} = await import('./agentRunRecorder.js');

function last(): AgentRun {
  return mocks.runs[mocks.runs.length - 1]!;
}

beforeEach(() => {
  mocks.runs = [];
  mocks.activity = [];
  mocks.agents = [{ id: 'a1', name: 'JAYNE' }];
  mocks.updateAgent.mockReset();
});

describe('startAgentRun', () => {
  it('writes one running row and hands back the signal that can cancel it', () => {
    const { run, signal } = startAgentRun({
      agentId: 'a1',
      label: 'Summarize the inbox',
      trigger: 'manual',
      modelId: 'gemma4:e4b',
      runtime: 'ollama',
      toolsEnabled: true,
    });

    expect(run).toMatchObject({
      agentId: 'a1',
      label: 'Summarize the inbox',
      trigger: 'manual',
      status: 'running',
      modelId: 'gemma4:e4b',
      runtime: 'ollama',
      // Resolved from the agent at start time (the fixture carries no project → Internal), so the
      // run is attributable even though the caller named no project.
      projectId: 'project-internal',
      toolsEnabled: true,
    });
    expect(run.startedAt).toBeTruthy();
    expect(signal.aborted).toBe(false);
    expect(isRunActive(run.id)).toBe(true);
    expect(mocks.runs).toEqual([run]);
    cancelAgentRun(run.id);
  });

  it('leaves an unset optional field absent rather than undefined', () => {
    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' });

    expect(run).not.toHaveProperty('runtime');
    expect(run).not.toHaveProperty('sessionId');
    expect(run).not.toHaveProperty('channelId');
    expect(run).not.toHaveProperty('toolsEnabled');
    cancelAgentRun(run.id);
  });
});

describe('finishAgentRun', () => {
  it('records the outcome, the measured duration and the reported counts', () => {
    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' });

    const finished = finishAgentRun(run.id, { status: 'completed', rounds: 3, tokens: { completion: 12 } });

    expect(finished).toMatchObject({ status: 'completed', rounds: 3, tokens: { completion: 12 } });
    expect(finished?.completedAt).toBeTruthy();
    expect(typeof finished?.durationMs).toBe('number');
    // The controller is gone, so a later sweep cannot call this run orphaned.
    expect(isRunActive(run.id)).toBe(false);
    expect(activeRunCount()).toBe(0);
  });

  it('stamps the agent so "recently active" needs no run lookup', () => {
    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' });

    finishAgentRun(run.id, { status: 'completed' });

    expect(mocks.updateAgent).toHaveBeenCalledWith(
      'a1',
      expect.objectContaining({ lastRunStatus: 'completed', lastRunAt: expect.any(String) }),
    );
  });

  it('does not overwrite a run that is no longer running', () => {
    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' });
    cancelAgentRun(run.id);

    // A late adapter failure must not turn a cancellation into a failure.
    const after = finishAgentRun(run.id, { status: 'failed', error: 'late' });

    expect(after).toMatchObject({ status: 'cancelled' });
    expect(after?.error).toBe('Cancelled.');
  });

  it('returns undefined for an unknown id', () => {
    expect(finishAgentRun('nope', { status: 'completed' })).toBeUndefined();
  });

  it('keeps an absent token count absent', () => {
    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'channel', modelId: 'm' });

    const finished = finishAgentRun(run.id, { status: 'completed', rounds: 1 });

    expect(finished).not.toHaveProperty('tokens');
  });

  it('uses a caller-measured duration so the run and the usage row agree', () => {
    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'channel', modelId: 'm' });

    const finished = finishAgentRun(run.id, { status: 'completed', durationMs: 1234 });

    expect(finished?.durationMs).toBe(1234);
  });

  it('logs one activity row for the run, with the agent name and the run trigger', () => {
    const { run } = startAgentRun({ agentId: 'a1', label: 'Reply to Priya', trigger: 'schedule', modelId: 'm' });

    finishAgentRun(run.id, { status: 'completed', durationMs: 40, tokens: { completion: 3 } });

    expect(mocks.activity).toHaveLength(1);
    expect(mocks.activity[0]).toMatchObject({
      type: 'agent.run.completed',
      message: 'JAYNE completed “Reply to Priya”.',
      tone: 'green',
      status: 'success',
      trigger: 'schedule',
      entityType: 'agents',
      entityId: 'a1',
      durationMs: 40,
      tokens: { completion: 3 },
    });
  });

  it('logs a failure with its error', () => {
    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' });

    finishAgentRun(run.id, { status: 'failed', error: 'model not loaded' });

    expect(mocks.activity[0]).toMatchObject({
      type: 'agent.run.failed',
      status: 'error',
      tone: 'red',
      error: 'model not loaded',
    });
  });
});

describe('updateAgentRunProgress', () => {
  it('records the round count while the run is still going', () => {
    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' });

    expect(updateAgentRunProgress(run.id, 2)).toMatchObject({ status: 'running', rounds: 2 });
    // Still open, so "working now" can show it.
    expect(isRunActive(run.id)).toBe(true);
    cancelAgentRun(run.id);
  });

  it('ignores a finished run', () => {
    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' });
    finishAgentRun(run.id, { status: 'completed' });

    expect(updateAgentRunProgress(run.id, 9)).toMatchObject({ status: 'completed' });
    expect(mocks.runs[0]?.rounds).toBeUndefined();
  });
});

describe('failAgentRun', () => {
  it('records the message and keeps the duration of the attempt', () => {
    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'room', modelId: 'm' });

    const failed = failAgentRun(run.id, new Error('Ollama offline'));

    expect(failed).toMatchObject({ status: 'failed', error: 'Ollama offline' });
    expect(typeof failed?.durationMs).toBe('number');
  });
});

describe('cancelAgentRun', () => {
  it('aborts the in-flight work and records a cancellation, not a failure', () => {
    const { run, signal } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' });

    const cancelled = cancelAgentRun(run.id);

    expect(signal.aborted).toBe(true);
    expect(cancelled).toMatchObject({ status: 'cancelled', error: 'Cancelled.' });
  });
});

describe('measureAgentRun', () => {
  it('records a completed run with result-derived rounds and tokens', async () => {
    const result = await measureAgentRun(
      {
        agentId: 'a1',
        label: 'x',
        trigger: 'chat',
        modelId: 'm',
        rounds: (value: { rounds: number }) => value.rounds,
        tokens: (value: { tokens?: { completion: number } }) => value.tokens,
      },
      async () => ({ rounds: 2, tokens: { completion: 9 } }),
    );

    expect(result.rounds).toBe(2);
    expect(last()).toMatchObject({ status: 'completed', rounds: 2, tokens: { completion: 9 } });
  });

  it('passes the abort signal to the work', async () => {
    await expect(
      measureAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' }, async (signal) => {
        expect(signal).toBeInstanceOf(AbortSignal);
        return 'ok';
      }),
    ).resolves.toBe('ok');
  });

  it('records a failure with its duration and re-throws', async () => {
    await expect(
      measureAgentRun({ agentId: 'a1', label: 'x', trigger: 'schedule', modelId: 'm' }, async () => {
        throw new Error('model not loaded');
      }),
    ).rejects.toThrow('model not loaded');

    expect(last()).toMatchObject({ status: 'failed', error: 'model not loaded', trigger: 'schedule' });
    expect(typeof last().durationMs).toBe('number');
  });

  it('records a cancellation when the signal was aborted mid-run', async () => {
    await expect(
      measureAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' }, async () => {
        // The panel's Stop arrives while the adapter call is in flight.
        cancelAgentRun(mocks.runs[0]!.id);
        throw new Error('The operation was aborted');
      }),
    ).rejects.toThrow('aborted');

    expect(last()).toMatchObject({ status: 'cancelled', error: 'Cancelled.' });
  });

  it('hands the recorded row to onRecord exactly once', async () => {
    const seen: Array<{ status: string; hasResult: boolean }> = [];

    await measureAgentRun(
      {
        agentId: 'a1',
        label: 'x',
        trigger: 'chat',
        modelId: 'm',
        onRecord: (run, value) => seen.push({ status: run.status, hasResult: value !== undefined }),
      },
      async () => 'reply',
    );

    expect(seen).toEqual([{ status: 'completed', hasResult: true }]);
  });
});

describe('sweepOrphanedRuns', () => {
  it('closes a stale running row and says why', () => {
    mocks.runs = [
      {
        id: 'stale',
        agentId: 'a1',
        label: 'x',
        trigger: 'chat',
        status: 'running',
        modelId: 'm',
        startedAt: new Date(Date.now() - STALE_RUN_MS - 1000).toISOString(),
      },
    ];

    expect(sweepOrphanedRuns()).toBe(1);
    expect(last()).toMatchObject({
      status: 'failed',
      error: 'The server restarted while this run was in flight.',
    });
  });

  it('leaves a recent run and a run this process is still holding alone', () => {
    mocks.runs = [
      {
        id: 'recent',
        agentId: 'a1',
        label: 'x',
        trigger: 'chat',
        status: 'running',
        modelId: 'm',
        startedAt: new Date().toISOString(),
      },
    ];
    const live = startAgentRun({ agentId: 'a1', label: 'live', trigger: 'chat', modelId: 'm' });

    expect(sweepOrphanedRuns()).toBe(0);
    expect(mocks.runs.map((run) => run.status)).toEqual(['running', 'running']);
    cancelAgentRun(live.run.id);
  });
});

describe('onAgentRunFinished', () => {
  it('reports a closed run to every listener', () => {
    const first = vi.fn();
    const second = vi.fn();
    onAgentRunFinished(first);
    onAgentRunFinished(second);

    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' });
    finishAgentRun(run.id, { status: 'failed', error: 'boom' });

    // The seam a source hangs off: the run row is the record of truth, and this is how the Jobs
    // panel's `agent.run.failed` learns about it without the recorder knowing what a job event is.
    expect(first).toHaveBeenCalledWith(expect.objectContaining({ id: run.id, status: 'failed', error: 'boom' }));
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('stops reporting once unsubscribed', () => {
    const listener = vi.fn();
    onAgentRunFinished(listener)();

    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' });
    finishAgentRun(run.id, { status: 'completed' });

    expect(listener).not.toHaveBeenCalled();
  });

  it('does not fail the run when a listener throws', () => {
    onAgentRunFinished(() => {
      throw new Error('listener exploded');
    });

    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' });
    const finished = finishAgentRun(run.id, { status: 'completed' });

    // A listener is a convenience, not part of closing a run out.
    expect(finished?.status).toBe('completed');
    expect(mocks.activity).toHaveLength(1);
  });

  it('reports a cancelled run too, which is not a failure', () => {
    const listener = vi.fn();
    onAgentRunFinished(listener);

    const { run } = startAgentRun({ agentId: 'a1', label: 'x', trigger: 'chat', modelId: 'm' });
    cancelAgentRun(run.id);

    // The source decides what to make of it — the Jobs panel emits only for `failed`.
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ id: run.id, status: 'cancelled' }));
  });
});
