import { describe, expect, it } from 'vitest';
import type { ActivityEvent, UsageEvent } from '@lofiaistudio/shared';
import { withUsageFields } from './usageActivity.js';

/**
 * Tests for the usage → activity merge.
 *
 * It was covered only indirectly, through the generation routes' activity assertions. What is
 * pinned here is the **guarantee** rather than a route's copy: the Activity panel shows the same
 * `durationMs`, `status`, `tokens`, `modelId`, `runtime` and `error` the Dashboard aggregates,
 * because they are copied from the measured usage row instead of being measured again.
 *
 * That has three consequences, and all three are asserted: a field the usage row did not carry
 * stays **absent** (never zeroed), the usage row wins over anything the caller passed, and the
 * caller's own human-facing fields are untouched.
 */

/** A measured usage row. */
function usageEvent(overrides: Partial<UsageEvent> = {}): UsageEvent {
  return {
    id: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    modality: 'text',
    operation: 'chat',
    source: 'api',
    status: 'completed',
    ...overrides,
  };
}

/** The event a route builds by hand; the usage fields are merged into this. */
function event(overrides: Partial<Omit<ActivityEvent, 'id' | 'createdAt'>> = {}) {
  return {
    type: 'chat.completed',
    title: 'Chat completed',
    message: 'a message',
    tone: 'green' as const,
    status: 'success' as const,
    ...overrides,
  };
}

describe('withUsageFields', () => {
  it('copies the measured telemetry onto the event', () => {
    const merged = withUsageFields(
      usageEvent({
        durationMs: 812,
        modelId: 'gemma3:4b',
        runtime: 'ollama',
        tokens: { prompt: 12, completion: 30, total: 42 },
      }),
      event(),
    );

    expect(merged).toMatchObject({
      durationMs: 812,
      modelId: 'gemma3:4b',
      runtime: 'ollama',
      tokens: { prompt: 12, completion: 30, total: 42 },
    });
    // The caller's own fields are the caller's.
    expect(merged).toMatchObject({ type: 'chat.completed', title: 'Chat completed', tone: 'green' });
  });

  it('leaves a field the usage row did not carry absent, not zeroed', () => {
    const merged = withUsageFields(usageEvent(), event());

    // A runtime that reported nothing must not look like one that produced zero tokens.
    expect(merged).not.toHaveProperty('tokens');
    expect(merged).not.toHaveProperty('durationMs');
    expect(merged).not.toHaveProperty('modelId');
    expect(merged).not.toHaveProperty('runtime');
    expect(merged).not.toHaveProperty('error');
  });

  it('carries the failure reason of a failed call', () => {
    const merged = withUsageFields(
      usageEvent({ status: 'failed', error: 'the runtime is not running', durationMs: 4 }),
      event({ tone: 'red', status: 'error' }),
    );

    expect(merged).toMatchObject({ error: 'the runtime is not running', durationMs: 4, status: 'error' });
  });

  it('prefers the measured value over one the caller passed', () => {
    // The whole point of one measurement: a caller cannot hand in its own clock.
    const merged = withUsageFields(usageEvent({ durationMs: 900 }), event({ durationMs: 1 } as never));

    expect(merged.durationMs).toBe(900);
  });
});
