import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { DashboardMetrics, DashboardSummary, RuntimeStatus, WorkflowRun } from '@lofiaistudio/shared';
import { DashboardPanel } from './DashboardPanel';
import { useDashboardStore } from '@/stores/dashboardStore';
import { apiOk, http, installMsw } from '@/test/msw';
import { axeViolations, describeViolations } from '@/test/axe';

const exportSpy = vi.hoisted(() => vi.fn());
vi.mock('@/lib/services/dashboardExport', () => ({ exportDashboardCsv: exportSpy }));

let connectCalls = 0;

const zeros = { text: 0, image: 0, audio: 0, video: 0, '3d': 0 };
function series(values: Partial<Record<keyof typeof zeros, number[]>>) {
  return Object.fromEntries(
    Object.entries(zeros).map(([modality]) => [
      modality,
      values[modality as keyof typeof zeros] ?? Array.from({ length: 7 }, () => 0),
    ]),
  ) as DashboardMetrics['series']['requests'];
}

const METRICS: DashboardMetrics = {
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
    computeMs: series({ text: [1000, 0, 0, 0, 0, 0, 2000] }),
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
    {
      modelId: 'gemma',
      runtime: 'ollama',
      modality: 'text',
      requests: 2,
      errors: 0,
      avgLatencyMs: 1000,
      tokens: 100,
      tokensPerSecond: 50,
      lastUsedAt: '2026-03-10T14:00:00.000Z',
    },
    {
      modelId: 'flux',
      runtime: 'comfyui',
      modality: 'image',
      requests: 1,
      errors: 0,
      avgLatencyMs: 2000,
      tokens: 0,
      tokensPerSecond: null,
    },
  ],
  heatmap: { counts: Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0)), max: 3 },
  tokenCoverage: {
    textRequests: 2,
    textRequestsWithTokens: 1,
    textRuntimes: ['llama-cpp', 'ollama'],
    reportingRuntimes: ['ollama'],
  },
  usageSince: '2026-01-01T00:00:00.000Z',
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
};
METRICS.heatmap.counts[2]![14] = 3;

const SUMMARY: DashboardSummary = {
  agents: { total: 3, active: 2, running: 1, runs24h: 2, recentRuns: [] },
  workflows: { total: 5, runs24h: 2, running: 1 },
  jobs: { total: 2, enabled: 2, nextRunAt: '2026-03-10T16:00:00.000Z' },
  skills: { total: 4, enabled: 3 },
  runtimes: {
    total: 3,
    connected: 2,
    models: 10,
    loaded: 4,
    byModality: { text: 6, image: 3, audio: 1, video: 0, '3d': 0 },
  },
  activity: [
    {
      id: 'a1',
      type: 'workflow.run.completed',
      title: 'Workflow completed',
      message: 'Health Check finished.',
      tone: 'green',
      createdAt: '2026-03-10T14:00:00.000Z',
    },
  ],
  recentRuns: [],
};

const RUNS = [
  {
    id: 'r1',
    workflowId: 'w1',
    workflowName: 'Health Check',
    status: 'completed',
    trigger: 'schedule',
    startedAt: '2026-03-05T10:00:00.000Z',
    completedAt: '2026-03-05T10:00:02.000Z',
  },
  {
    id: 'r2',
    workflowId: 'w2',
    workflowName: 'Flaky Sync',
    status: 'failed',
    trigger: 'manual',
    startedAt: '2026-03-06T10:00:00.000Z',
    completedAt: '2026-03-06T10:00:01.000Z',
    error: 'ComfyUI offline',
  },
  {
    id: 'r3',
    workflowId: 'w3',
    workflowName: 'Digest',
    status: 'running',
    trigger: 'task',
    startedAt: '2026-03-10T14:00:00.000Z',
  },
] as WorkflowRun[];

const RUNTIMES = [
  { type: 'ollama', connected: true, endpoint: 'http://localhost:11434', models: [] },
  { type: 'comfyui', connected: false, endpoint: 'http://localhost:8188', models: [] },
  { type: 'llama-cpp', connected: true, endpoint: 'local', models: [] },
] as RuntimeStatus[];

installMsw(
  http.get('/api/dashboard/summary', () => apiOk(SUMMARY)),
  http.get('/api/dashboard/metrics', () => apiOk(METRICS)),
  http.get('/api/workflow-runs', () => apiOk(RUNS)),
  http.get('/api/runtimes', () => apiOk(RUNTIMES)),
  http.post('/api/runtimes/connect', () => {
    connectCalls += 1;
    return apiOk(RUNTIMES);
  }),
  http.get('/api/agents', () =>
    apiOk([{ id: 'a1', name: 'JAYNE', model: 'gemma', status: 'active', colorA: '#0ea5e9', skillIds: ['s1'] }]),
  ),
  http.get('/api/tasks', () => apiOk([{ id: 't1', status: 'todo', dueDate: '2026-03-01' }])),
  http.get('/api/calendarEvents', () => apiOk([])),
  http.get('/api/inbox/summary', () => apiOk({ totalUnread: 3, totalStarred: 1, accounts: [] })),
  http.get('/api/storage/sources', () =>
    apiOk([{ id: 'lofiaistudio', label: 'Outputs', path: '/outputs', exists: true }]),
  ),
  http.get('/api/system/resources', () =>
    apiOk({
      memory: { totalBytes: 16_000_000_000, freeBytes: 6_000_000_000, usedBytes: 10_000_000_000 },
      cpu: { cores: 8, model: 'Test CPU', usagePercent: 25 },
      disk: { path: '/outputs', totalBytes: 100_000_000_000, freeBytes: 40_000_000_000, usedBytes: 60_000_000_000 },
      sampledAt: '2026-03-10T15:00:00.000Z',
    }),
  ),
);

function LocationProbe() {
  return <div data-testid="location">{useLocation().pathname}</div>;
}

function renderPanel() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <DashboardPanel />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  connectCalls = 0;
  exportSpy.mockClear();
  useDashboardStore.setState({
    range: '7d',
    metric: 'requests',
    compare: true,
    hiddenModalities: [],
    runStatus: 'all',
    sortKey: 'requests',
    sortDirection: -1,
    selectedModelKey: null,
  });
});

describe('DashboardPanel', () => {
  it('renders the greeting and the measured KPI figures', async () => {
    renderPanel();

    // The local-first banner is deliberately **not** mounted: the UX pass replaced
    // it with the Resources / Today / Live activity row at the top of the panel, so
    // the execution-mode claim is not rendered here any more.
    //
    // The "Active agents" card is the readiness gate: it renders only once the
    // summary has arrived, which is the wait the banner assertion used to provide.
    expect(await screen.findByText('2 / 3')).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText('Requests').length).toBeGreaterThan(0));
    expect(screen.getAllByText(/Reported by 1 of 2 text runtimes/).length).toBeGreaterThan(0);
  });

  it('draws machine memory, CPU and disk from the system endpoint', async () => {
    renderPanel();

    const section = (await screen.findByText('Resources & storage')).closest('section')!;
    expect(await within(section).findByText('Machine memory (RAM)')).toBeTruthy();
    expect(within(section).getByText('CPU (8 cores)')).toBeTruthy();
    expect(within(section).getByText('25.0%')).toBeTruthy();
    expect(within(section).getByText('/outputs')).toBeTruthy();
  });

  it('shows the chart and switches its metric', async () => {
    renderPanel();

    expect(await screen.findByRole('img', { name: /Usage per day/i })).toBeTruthy();
    const chart = screen.getByRole('img', { name: /Usage per day/i }).closest('section')!;
    within(chart).getByRole('button', { name: 'Tokens' }).click();

    await waitFor(() => expect(screen.getByText('Tokens over time')).toBeTruthy());
  });

  it('opens model details from the leaderboard', async () => {
    renderPanel();

    (await screen.findByRole('button', { name: 'gemma' })).click();

    const drawer = await screen.findByLabelText('Model usage details');
    expect(within(drawer).getByText('Ollama · text')).toBeTruthy();
    expect(within(drawer).getByRole('button', { name: 'Chat with this model' })).toBeTruthy();
  });

  it('filters the recent runs table by status', async () => {
    renderPanel();

    const section = (await screen.findByText('Recent workflow runs')).closest('section')!;
    expect(await within(section).findByText('Flaky Sync')).toBeTruthy();

    within(section).getByRole('button', { name: 'Failed' }).click();

    await waitFor(() => expect(within(section).queryByText('Health Check')).toBeNull());
    expect(within(section).getByText('Flaky Sync')).toBeTruthy();
  });

  it('renders real signals and navigates from an insight', async () => {
    renderPanel();

    expect(await screen.findByText('1 runtime offline')).toBeTruthy();
    screen.getByRole('button', { name: /Open Servers/ }).click();

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/servers'));
  });

  it('exports the chart series as CSV', async () => {
    renderPanel();

    await screen.findByRole('img', { name: /Usage per day/i });
    screen.getByRole('button', { name: 'Export CSV' }).click();

    expect(exportSpy).toHaveBeenCalledWith(expect.stringContaining('date,text,image,audio,video,3d'), 'requests', '7d');
  });

  it('refreshes the runtimes from the header action', async () => {
    renderPanel();

    await screen.findByRole('img', { name: /Usage per day/i });
    screen.getByRole('button', { name: 'Refresh' }).click();

    await waitFor(() => expect(connectCalls).toBeGreaterThan(0));
  });

  it('has no axe violations', async () => {
    renderPanel();

    await screen.findByRole('img', { name: /Usage per day/i });
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
