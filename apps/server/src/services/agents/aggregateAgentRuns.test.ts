import { describe, expect, it } from 'vitest';
import type { AgentRun, DashboardWindow } from '@lofiaistudio/shared';
import { dashboardWindow } from '@lofiaistudio/shared';
import { aggregateAgentRuns } from './aggregateAgentRuns.js';

/**
 * The Dashboard's agent block.
 *
 * Four rules decide the figures, and each is a decision rather than arithmetic:
 *
 * 1. **A cancellation is not a failure.** `successRate` is completed ÷ (completed + failed), so
 *    pressing Stop can neither flatter a quality figure — nor hide, because the run stays in `runs`.
 * 2. **An unmeasured figure is `null`, never 0.** A run that reported no duration does not drag an
 *    average toward zero; it is left out and counted.
 * 3. **Tokens sum reported completion counts only.** A runtime reporting nothing adds nothing.
 * 4. **The previous window is the equal-length span before this one**, so a delta has a baseline.
 */
const TZ = 0;
const NOW = new Date('2026-11-06T12:00:00.000Z');

/** A run inside the window, with only the fields the aggregation reads. */
function run(overrides: Partial<AgentRun> & { startedAt: string }): AgentRun {
  return {
    id: `run-${overrides.startedAt}`,
    agentId: 'agent-1',
    label: 'task',
    trigger: 'manual',
    status: 'completed',
    modelId: 'm',
    ...overrides,
  } as AgentRun;
}

/** A 7-day window ending at `NOW`. */
function window(): DashboardWindow {
  return dashboardWindow('7d', NOW, TZ);
}

describe('aggregateAgentRuns', () => {
  it('counts each status once, and keeps a cancellation out of the rate but in the total', () => {
    const metrics = aggregateAgentRuns({
      window: window(),
      tzOffsetMinutes: TZ,
      runs: [
        run({ startedAt: '2026-11-05T10:00:00.000Z', status: 'completed' }),
        run({ startedAt: '2026-11-05T11:00:00.000Z', status: 'failed' }),
        run({ startedAt: '2026-11-05T12:00:00.000Z', status: 'cancelled' }),
      ],
    });

    expect(metrics.runs).toBe(3);
    expect(metrics.completed).toBe(1);
    expect(metrics.failed).toBe(1);
    expect(metrics.cancelled).toBe(1);
    // 1 of (1 + 1) — the cancelled run is not in the denominator…
    expect(metrics.successRate).toBe(50);
  });

  it('reports a null rate when nothing finished, rather than 0 %', () => {
    const metrics = aggregateAgentRuns({
      window: window(),
      tzOffsetMinutes: TZ,
      runs: [run({ startedAt: '2026-11-05T10:00:00.000Z', status: 'cancelled' })],
    });

    // A cancelled-only window has no quality to report: `null` renders as `—`.
    expect(metrics.successRate).toBeNull();
    expect(metrics.runs).toBe(1);
  });

  it('averages only the runs that measured a duration, and says how many did', () => {
    const metrics = aggregateAgentRuns({
      window: window(),
      tzOffsetMinutes: TZ,
      runs: [
        run({ startedAt: '2026-11-05T10:00:00.000Z', durationMs: 1_000 }),
        run({ startedAt: '2026-11-05T11:00:00.000Z', durationMs: 3_000 }),
        // No duration: left out of the average, counted in the coverage.
        run({ startedAt: '2026-11-05T12:00:00.000Z' }),
      ],
    });

    expect(metrics.avgDurationMs).toBe(2_000);
    expect(metrics.measuredDurations).toBe(2);
    expect(metrics.runs).toBe(3);
  });

  it('leaves the average null when no run measured one', () => {
    const metrics = aggregateAgentRuns({
      window: window(),
      tzOffsetMinutes: TZ,
      runs: [run({ startedAt: '2026-11-05T10:00:00.000Z' })],
    });

    expect(metrics.avgDurationMs).toBeNull();
    expect(metrics.measuredDurations).toBe(0);
  });

  it('sums reported completion tokens only, and counts the runs that reported', () => {
    const metrics = aggregateAgentRuns({
      window: window(),
      tzOffsetMinutes: TZ,
      runs: [
        run({ startedAt: '2026-11-05T10:00:00.000Z', tokens: { prompt: 10, completion: 20, total: 30 } }),
        run({ startedAt: '2026-11-05T11:00:00.000Z', tokens: { prompt: 5, completion: 5, total: 10 } }),
        // A runtime that reported nothing adds nothing — it is not a zero.
        run({ startedAt: '2026-11-05T12:00:00.000Z' }),
      ],
    });

    expect(metrics.tokens).toBe(25);
    expect(metrics.tokensMeasured).toBe(2);
  });

  it('buckets the window and totals the previous span separately', () => {
    const w = window();
    const metrics = aggregateAgentRuns({
      window: w,
      tzOffsetMinutes: TZ,
      runs: [
        run({ startedAt: '2026-11-06T09:00:00.000Z' }), // inside
        run({ startedAt: '2026-10-30T09:00:00.000Z' }), // the previous 7 days
        run({ startedAt: '2026-01-01T09:00:00.000Z' }), // outside both — ignored
      ],
    });

    expect(metrics.runs).toBe(1);
    expect(metrics.previous.runs).toBe(1);
    expect(metrics.series).toHaveLength(w.bucketStarts.length);
    expect(metrics.series.reduce((sum, value) => sum + value, 0)).toBe(1);
  });
});
