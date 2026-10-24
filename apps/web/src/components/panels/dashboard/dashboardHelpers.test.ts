import { describe, expect, it } from 'vitest';
import type {
  CalendarEvent,
  DashboardMetrics,
  DashboardSummary,
  ModelUsageRow,
  Task,
  WorkflowRun,
} from '@lofiaistudio/shared';
import {
  agentTaskDetail,
  buildDashboardCsv,
  buildInsights,
  buildKpis,
  filteredRuns,
  formatCompact,
  formatMetricValue,
  heatmapPeak,
  modelErrorRate,
  nextCalendarEvent,
  percentDelta,
  runDurationLabel,
  runSuccessRate,
  sortModelRows,
  sumSeries,
  taskDeadlines,
  throughput,
  tokenCoverageLabel,
  workflowReliability,
} from './dashboardHelpers';

const run = (overrides: Partial<WorkflowRun>): WorkflowRun =>
  ({
    id: 'r1',
    workflowId: 'w1',
    workflowName: 'Health Check',
    status: 'completed',
    trigger: 'manual',
    startedAt: '2026-03-05T10:00:00.000Z',
    completedAt: '2026-03-05T10:00:02.000Z',
    ...overrides,
  }) as WorkflowRun;

const model = (overrides: Partial<ModelUsageRow>): ModelUsageRow => ({
  modelId: 'gemma',
  runtime: 'ollama',
  modality: 'text',
  requests: 2,
  errors: 0,
  avgLatencyMs: 1000,
  tokens: 100,
  tokensPerSecond: 50,
  ...overrides,
});

const zeros = { text: 0, image: 0, audio: 0, video: 0, '3d': 0 };
const series = (values: Partial<Record<keyof typeof zeros, number[]>>) =>
  Object.fromEntries(
    Object.entries(zeros).map(([modality, zero]) => [
      modality,
      values[modality as keyof typeof zeros] ?? Array.from({ length: 7 }, () => zero),
    ]),
  ) as Record<keyof typeof zeros, number[]>;

const metrics = {
  range: '7d',
  window: {
    range: '7d',
    bucket: 'day',
    from: '2026-03-04T00:00:00.000Z',
    to: '2026-03-10T15:00:00.000Z',
    previousFrom: '2026-02-25T00:00:00.000Z',
    previousTo: '2026-03-04T00:00:00.000Z',
    bucketStarts: [],
    labels: ['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue'],
  },
  series: {
    requests: series({ text: [1, 0, 0, 0, 0, 0, 2], image: [0, 1, 0, 0, 0, 0, 0] }),
    computeMs: series({ text: [1000, 0, 0, 0, 0, 0, 2000], image: [0, 2000, 0, 0, 0, 0, 0] }),
    assets: series({ image: [0, 2, 0, 0, 0, 0, 0] }),
    tokens: series({ text: [50, 0, 0, 0, 0, 0, 50] }),
  },
  previousSeries: {
    requests: series({ text: [1, 0, 0, 0, 0, 0, 0] }),
    computeMs: series({ text: [500, 0, 0, 0, 0, 0, 0] }),
    assets: series({}),
    tokens: series({ text: [25, 0, 0, 0, 0, 0, 0] }),
  },
  totals: { requests: 4, errors: 1, computeMs: 3000, assets: 2, tokens: 100 },
  previousTotals: { requests: 1, errors: 0, computeMs: 500, assets: 0, tokens: 25 },
  models: [
    model({}),
    model({ modelId: 'flux', runtime: 'comfyui', modality: 'image', tokens: 0, tokensPerSecond: null }),
  ],
  heatmap: { counts: Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0)), max: 0 },
  tokenCoverage: {
    textRequests: 2,
    textRequestsWithTokens: 1,
    textRuntimes: ['llama-cpp', 'ollama'],
    reportingRuntimes: ['ollama'],
  },
  // Recorded agent work: two runs in the window, one of them measured.
  agents: {
    runs: 2,
    completed: 1,
    failed: 1,
    cancelled: 0,
    successRate: 50,
    avgDurationMs: 1500,
    measuredDurations: 1,
    tokens: 40,
    tokensMeasured: 1,
    series: [0, 0, 0, 0, 0, 0, 2],
    previous: {
      runs: 1,
      completed: 1,
      failed: 0,
      cancelled: 0,
      successRate: 100,
      avgDurationMs: 900,
      measuredDurations: 1,
      tokens: 20,
      tokensMeasured: 1,
    },
  },
  usageSince: '2026-01-01T00:00:00.000Z',
} as DashboardMetrics;
metrics.heatmap.counts[2]![14] = 3;
metrics.heatmap.max = 3;

const summary = {
  agents: { total: 3, active: 2, running: 1, runs24h: 2, recentRuns: [] },
  workflows: { total: 5, runs24h: 2, running: 1 },
  jobs: { total: 2, enabled: 2 },
  skills: { total: 4, enabled: 3 },
  runtimes: {
    total: 3,
    connected: 2,
    models: 10,
    loaded: 4,
    byModality: { text: 6, image: 3, audio: 1, video: 0, '3d': 0 },
  },
  activity: [],
  recentRuns: [],
} as DashboardSummary;

describe('formatting and deltas', () => {
  it('compacts counts and formats the chart units', () => {
    expect(formatCompact(999)).toBe('999');
    expect(formatCompact(1250)).toBe('1.3k');
    expect(formatCompact(2_500_000)).toBe('2.50M');
    expect(formatMetricValue(1500, 'computeMs')).toBe('1.5s');
    expect(formatMetricValue(1250, 'tokens')).toBe('1.3k');
    expect(formatMetricValue(4, 'requests')).toBe('4');
  });

  it('returns no delta without a baseline', () => {
    expect(percentDelta(10, 0)).toBeNull();
    expect(percentDelta(15, 10)).toBe(50);
  });
});

describe('series and coverage', () => {
  it('sums only the visible modalities', () => {
    expect(sumSeries(metrics.series.requests)).toEqual([1, 1, 0, 0, 0, 0, 2]);
    expect(sumSeries(metrics.series.requests, ['image'])).toEqual([1, 0, 0, 0, 0, 0, 2]);
  });

  it('states token coverage and weights throughput over reporting models', () => {
    expect(tokenCoverageLabel(metrics)).toBe('Reported by 1 of 2 text runtimes · 50% of requests');
    expect(throughput(metrics)).toBe(50);
  });
});

describe('runs and reliability', () => {
  const runs = [
    run({ id: 'r1' }),
    run({ id: 'r2', status: 'failed', completedAt: '2026-03-05T10:00:01.000Z' }),
    run({ id: 'r3', status: 'running', completedAt: undefined, workflowId: 'w2', workflowName: 'Digest' }),
    run({
      id: 'r4',
      status: 'completed',
      startedAt: '2026-02-20T10:00:00.000Z',
      workflowId: 'w3',
      workflowName: 'Archive',
    }),
  ];

  it('computes success rate from finished runs only', () => {
    expect(runSuccessRate(runs)).toBeCloseTo(66.67, 1);
  });

  it('groups reliability by workflow and averages durations', () => {
    const rows = workflowReliability(runs);
    expect(rows.find((row) => row.workflowId === 'w1')).toMatchObject({
      runs: 2,
      completed: 1,
      failed: 1,
      successRate: 50,
      avgDurationMs: 1500,
    });
  });

  it('filters runs, treating pending as running', () => {
    expect(filteredRuns(runs, 'failed').map((entry) => entry.id)).toEqual(['r2']);
    expect(
      filteredRuns([...runs, run({ id: 'r5', status: 'pending', completedAt: undefined })], 'running'),
    ).toHaveLength(2);
  });

  it('labels a finished duration and an in-flight elapsed time', () => {
    expect(runDurationLabel(runs[0]!, new Date('2026-03-05T12:00:00.000Z'))).toBe('2.0s');
    expect(runDurationLabel(runs[2]!, new Date('2026-03-05T10:00:05.000Z'))).toBe('5.0s (running)');
  });
});

describe('studio rows', () => {
  it('finds the next unfinished calendar event', () => {
    const events = [
      { id: 'e1', name: 'Past', date: '2026-03-09', startMinutes: 540, endMinutes: 600 },
      { id: 'e2', name: 'Next', date: '2026-03-10', startMinutes: 900, endMinutes: 960 },
    ] as CalendarEvent[];
    const next = nextCalendarEvent(events, new Date('2026-03-10T14:00:00'));

    expect(next?.name).toBe('Next');
    expect(next?.startsInMinutes).toBe(60);
  });

  it('counts overdue and upcoming board cards', () => {
    const tasks = [
      { id: 't1', status: 'todo', dueDate: '2026-03-09' },
      { id: 't2', status: 'todo', dueDate: '2026-03-12' },
      { id: 't3', status: 'done', dueDate: '2026-03-01' },
    ] as Task[];
    expect(taskDeadlines(tasks, new Date('2026-03-10T12:00:00'))).toEqual({ overdue: 1, dueThisWeek: 1 });
  });

  it('labels the busiest heatmap cell', () => {
    expect(heatmapPeak(metrics.heatmap.counts)).toMatchObject({
      day: 2,
      hour: 14,
      count: 3,
      label: 'Tue 2 PM',
    });
  });
});

describe('model rows', () => {
  it('sorts by requests and keeps unreported values last', () => {
    const rows = [model({ modelId: 'a' }), model({ modelId: 'b', requests: 5, tokensPerSecond: null })];
    expect(sortModelRows(rows, 'requests', -1)[0]?.modelId).toBe('b');
    expect(sortModelRows(rows, 'tokensPerSecond', -1).at(-1)?.modelId).toBe('b');
    expect(modelErrorRate(model({ requests: 4, errors: 1 }))).toBe(25);
  });
});

describe('KPI cards', () => {
  const kpis = buildKpis({
    summary,
    metrics,
    runs: [run({ id: 'r1' }), run({ id: 'r2', status: 'failed' })],
  });

  it('builds the cards in order, with the agent-task figure last', () => {
    // Eight, not the mock's nine. Two changes since the mock was drawn:
    //
    //   - "Cloud spend (est.)" was retired from the row (the UX pass), because a
    //     local-first studio records no cost and the card read `$0.00`;
    //   - "Agent tasks" was missing while `Agent.runCount` was unmaintained. It is
    //     a real measurement now that runs are recorded, and it sorts last.
    expect(kpis.map((kpi) => kpi.key)).toEqual([
      'requests',
      'tokens',
      'throughput',
      'compute',
      'runs',
      'assets',
      'agents',
      'agentTasks',
    ]);
  });

  it('reports the agent-task success rate with its measurement coverage', () => {
    const card = kpis.find((kpi) => kpi.key === 'agentTasks')!;

    expect(card.value).toBe('2');
    // One of two runs measured a duration, so the average says so rather than
    // reading as an average over both.
    expect(card.detail).toBe('50% ok · 1.5s avg · measured 1 of 2');
    expect(card.view).toBe('agents');
  });

  it('says there was no agent work rather than showing a zero average', () => {
    const idle = { ...metrics.agents, runs: 0, completed: 0, failed: 0, successRate: null, avgDurationMs: null };

    expect(agentTaskDetail(idle)).toBe('no agent work in this period');
  });

  it('carries token coverage and measured values', () => {
    expect(kpis.find((kpi) => kpi.key === 'tokens')).toMatchObject({
      value: '100',
      detail: 'Reported by 1 of 2 text runtimes · 50% of requests',
    });
    expect(kpis.find((kpi) => kpi.key === 'agents')?.value).toBe('2 / 3');
  });
});

describe('insights and export', () => {
  it('derives only real signals', () => {
    const insights = buildInsights({
      summary,
      metrics,
      runs: [run({ id: 'r1', status: 'failed' })],
      runtimes: [{ type: 'comfyui', connected: false, endpoint: 'x', models: [] }],
      tasks: [{ id: 't1', status: 'todo', dueDate: '2026-03-01' } as Task],
    });

    expect(insights.map((insight) => insight.id)).toEqual([
      'offline-runtimes',
      'failing-workflow',
      'overdue-tasks',
      'failed-requests',
    ]);
  });

  it('exports the chart series with a date and one column per modality', () => {
    const csv = buildDashboardCsv(metrics, 'requests').split('\n');
    expect(csv[0]).toBe('date,text,image,audio,video,3d');
    expect(csv[1]).toBe('Wed,1,0,0,0,0');
    expect(csv).toHaveLength(8);
  });
});
