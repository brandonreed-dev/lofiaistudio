import { describe, expect, it } from 'vitest';
import type { AgentRun } from '@lofiaistudio/shared';
import { agentRunActivityEvent, agentRunActivityType } from './agentRunActivity.js';

/**
 * Tests for the agent-run → activity mapper.
 *
 * It sat at 100/75: the one uncovered branch was the blank-label fallback, which is exactly the
 * kind of arm a mapper has to get right — a run whose label is empty must still produce a
 * readable sentence rather than `"Agent completed “”."`.
 *
 * Written by the recorder rather than by each call site, so every surface that runs an agent
 * (chat, channel, room, schedule, manual) logs one row. What is pinned is the outcome table, the
 * trigger vocabulary it reuses from the workflow log, and the telemetry it copies instead of
 * measuring again.
 */

/** A recorded run; every optional field is left off unless a test asks for it. */
function run(overrides: Partial<AgentRun> = {}): AgentRun {
  return {
    id: 'r1',
    agentId: 'agent-1',
    label: 'summarise the inbox',
    trigger: 'chat',
    status: 'completed',
    modelId: 'gemma3:4b',
    startedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('agentRunActivityType', () => {
  it('names the outcome, so the panel can label `agent.*`', () => {
    expect(agentRunActivityType('running')).toBe('agent.run.running');
    expect(agentRunActivityType('completed')).toBe('agent.run.completed');
    expect(agentRunActivityType('failed')).toBe('agent.run.failed');
    expect(agentRunActivityType('cancelled')).toBe('agent.run.cancelled');
  });
});

describe('agentRunActivityEvent', () => {
  it('describes a completed run, naming the agent and quoting the task', () => {
    expect(agentRunActivityEvent(run(), 'Scout')).toMatchObject({
      type: 'agent.run.completed',
      title: 'agent run completed',
      message: 'Scout completed “summarise the inbox”.',
      tone: 'green',
      status: 'success',
      entityType: 'agents',
      entityId: 'agent-1',
    });
  });

  it('gives each outcome its own wording and tone', () => {
    expect(agentRunActivityEvent(run({ status: 'running' }), 'Scout')).toMatchObject({
      title: 'agent run started',
      message: 'Scout started “summarise the inbox”.',
      tone: 'purple',
      status: 'info',
    });
    expect(agentRunActivityEvent(run({ status: 'failed', error: 'model unreachable' }), 'Scout')).toMatchObject({
      title: 'agent run failed',
      message: 'Scout failed “summarise the inbox”.',
      tone: 'red',
      status: 'error',
      error: 'model unreachable',
    });
    // A user pressing Stop is not a fault: amber, and a warning rather than an error.
    expect(agentRunActivityEvent(run({ status: 'cancelled' }), 'Scout')).toMatchObject({
      title: 'agent run cancelled',
      message: 'Scout was cancelled during “summarise the inbox”.',
      tone: 'amber',
      status: 'warning',
    });
  });

  it('falls back to “a task” when the run has no label', () => {
    expect(agentRunActivityEvent(run({ label: '   ' }), 'Scout').message).toBe('Scout completed “a task”.');
    expect(agentRunActivityEvent(run({ label: '' }), 'Scout').message).toBe('Scout completed “a task”.');
  });

  it('reuses the workflow trigger vocabulary rather than inventing one', () => {
    // Only a cron schedule is a schedule; a message, a room turn and a button press are all
    // "someone asked".
    expect(agentRunActivityEvent(run({ trigger: 'schedule' }), 'Scout').trigger).toBe('schedule');
    for (const trigger of ['chat', 'channel', 'room', 'manual'] as const) {
      expect(agentRunActivityEvent(run({ trigger }), 'Scout').trigger).toBe('manual');
    }
  });

  it('copies the run’s own measurements, and leaves absent ones out', () => {
    const measured = agentRunActivityEvent(
      run({ durationMs: 2400, runtime: 'ollama', tokens: { prompt: 10, completion: 20, total: 30 } }),
      'Scout',
    );

    expect(measured).toMatchObject({
      durationMs: 2400,
      modelId: 'gemma3:4b',
      runtime: 'ollama',
      tokens: { prompt: 10, completion: 20, total: 30 },
    });

    const bare = agentRunActivityEvent(run({ modelId: '' }), 'Scout');
    // Absent means "not reported", never zero.
    expect(bare).not.toHaveProperty('durationMs');
    expect(bare).not.toHaveProperty('tokens');
    expect(bare).not.toHaveProperty('runtime');
    expect(bare).not.toHaveProperty('error');
  });
});
