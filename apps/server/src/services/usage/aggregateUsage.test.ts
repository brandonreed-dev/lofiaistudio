import { describe, expect, it } from 'vitest';
import type { UsageEvent } from '@lofiaistudio/shared';
import { dashboardWindow } from '@lofiaistudio/shared';
import { aggregateUsage } from './aggregateUsage.js';

/**
 * UTC, pinned clock: the 7-day window runs 2026-03-04 → 2026-03-10, so the
 * assertions below are about aggregation rather than the suite's local date.
 */
const NOW = new Date('2026-03-10T15:30:00.000Z');
const WINDOW = dashboardWindow('7d', NOW, 0);

function event(overrides: Partial<UsageEvent> & Pick<UsageEvent, 'createdAt' | 'modality'>): UsageEvent {
  return {
    id: Math.random().toString(36).slice(2),
    operation: 'chat',
    source: 'api',
    status: 'completed',
    ...overrides,
  };
}

const EVENTS: UsageEvent[] = [
  event({
    createdAt: '2026-03-10T14:00:00.000Z',
    modality: 'text',
    runtime: 'ollama',
    modelId: 'gemma',
    durationMs: 1000,
    tokens: { prompt: 20, completion: 100, total: 120 },
  }),
  event({
    createdAt: '2026-03-09T10:00:00.000Z',
    modality: 'text',
    runtime: 'llama-cpp',
    modelId: 'qwen',
    status: 'failed',
    durationMs: 2000,
    error: 'model unloaded',
  }),
  event({
    createdAt: '2026-03-08T12:00:00.000Z',
    modality: 'image',
    operation: 'text-to-image',
    runtime: 'comfyui',
    modelId: 'flux',
    durationMs: 4000,
    units: 2,
  }),
  // Previous 7-day window.
  event({
    createdAt: '2026-03-02T10:00:00.000Z',
    modality: 'text',
    runtime: 'ollama',
    modelId: 'gemma',
    durationMs: 500,
    tokens: { completion: 50, total: 50 },
  }),
  // Outside both windows.
  event({ createdAt: '2026-01-01T00:00:00.000Z', modality: 'video' }),
];

describe('aggregateUsage', () => {
  const metrics = aggregateUsage({ events: EVENTS, window: WINDOW, tzOffsetMinutes: 0, usageSince: '2026-01-01' });

  it('counts every attempt once and splits failures out', () => {
    expect(metrics.totals).toEqual({
      requests: 3,
      errors: 1,
      computeMs: 7000,
      assets: 2,
      tokens: 100,
    });
  });

  it('buckets each modality on its own day', () => {
    expect(metrics.series.requests.text).toEqual([0, 0, 0, 0, 0, 1, 1]);
    expect(metrics.series.requests.image).toEqual([0, 0, 0, 0, 1, 0, 0]);
    expect(metrics.series.computeMs.text[6]).toBe(1000);
    expect(metrics.series.tokens.text[6]).toBe(100);
    expect(metrics.series.assets.image[4]).toBe(2);
  });

  it('builds an aligned previous series', () => {
    expect(metrics.previousTotals.requests).toBe(1);
    expect(metrics.previousTotals.tokens).toBe(50);
    // 2026-03-02 is the sixth bucket of the previous 7-day window (Feb 25 → Mar 3).
    expect(metrics.previousSeries.requests.text[5]).toBe(1);
  });

  it('aggregates model rows, latency and reported throughput', () => {
    const gemma = metrics.models.find((row) => row.modelId === 'gemma');
    const qwen = metrics.models.find((row) => row.modelId === 'qwen');

    expect(gemma).toMatchObject({
      runtime: 'ollama',
      requests: 1,
      errors: 0,
      avgLatencyMs: 1000,
      tokens: 100,
      tokensPerSecond: 100,
    });
    // No reported tokens for the failed llama.cpp request.
    expect(qwen).toMatchObject({ requests: 1, errors: 1, avgLatencyMs: 2000, tokens: 0 });
    expect(qwen?.tokensPerSecond).toBeNull();
  });

  it('reports how much of the text traffic measured tokens', () => {
    expect(metrics.tokenCoverage).toEqual({
      textRequests: 2,
      textRequestsWithTokens: 1,
      textRuntimes: ['llama-cpp', 'ollama'],
      reportingRuntimes: ['ollama'],
    });
  });

  it('places requests in the local weekday × hour heatmap', () => {
    expect(metrics.heatmap.counts[2]![14]).toBe(1); // Tuesday 14:00
    expect(metrics.heatmap.counts[1]![10]).toBe(1); // Monday 10:00
    expect(metrics.heatmap.max).toBe(1);
  });

  it('passes the usage start date through and zeroes an empty store', () => {
    expect(metrics.usageSince).toBe('2026-01-01');

    const empty = aggregateUsage({ events: [], window: WINDOW, tzOffsetMinutes: 0 });
    expect(empty.totals.requests).toBe(0);
    expect(empty.models).toEqual([]);
    expect(empty.heatmap.max).toBe(0);
    expect(empty).not.toHaveProperty('usageSince');
  });
});
