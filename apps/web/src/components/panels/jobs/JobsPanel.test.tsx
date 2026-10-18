import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { TaskSchedule, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { JobsPanel } from './JobsPanel';

installMemoryStorage();

/**
 * The Jobs panel — the renamed "Tasks & Jobs".
 *
 * Two things are worth pinning after the rename (migration 0001):
 *  - it reads the **`taskSchedules`** collection, not `tasks` (which is now the Kanban
 *    board), and
 *  - *Run now* hits `/api/taskSchedules/:id/run`.
 *
 * A handler for `/api/tasks` is installed on purpose: if the panel ever read the board's
 * collection again, that counter would move.
 */
const schedules: TaskSchedule[] = [
  {
    id: 'sched-1',
    name: 'Daily Shorts Pipeline',
    workflowId: 'w1',
    agentId: 'agent-jayne',
    cron: '0 6 * * *',
    enabled: true,
    nextRunAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    lastStatus: 'completed',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
];

const workflows: Workflow[] = [
  {
    id: 'w1',
    name: 'Daily Shorts',
    description: '',
    project: 'Internal',
    category: 'General',
    enabled: true,
    nodes: [],
    edges: [],
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
];

const runs: WorkflowRun[] = [
  {
    id: 'run-1',
    workflowId: 'w1',
    workflowName: 'Daily Shorts',
    status: 'completed',
    trigger: 'task',
    startedAt: '2026-10-18T06:00:00.000Z',
    completedAt: '2026-10-18T06:01:00.000Z',
  },
];

/** Requests the panel should not be making any more. */
const boardReads: string[] = [];
const runsTriggered: string[] = [];

installMsw(
  http.get('/api/taskSchedules', () => apiOk(schedules)),
  http.get('/api/workflows', () => apiOk(workflows)),
  http.get('/api/workflow-runs', () => apiOk(runs)),
  http.get('/api/agents', () => apiOk([])),
  http.post('/api/taskSchedules/:id/run', ({ params }) => {
    runsTriggered.push(String(params.id));
    return apiOk({ ...runs[0], id: 'run-2', trigger: 'task' }, 201);
  }),
  http.get('/api/tasks', () => {
    boardReads.push('/api/tasks');
    return apiOk([]);
  }),
);

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={['/jobs']}>
        <JobsPanel />
      </MemoryRouter>
    </Wrapper>,
  );
}

beforeEach(() => {
  boardReads.length = 0;
  runsTriggered.length = 0;
});

describe('JobsPanel', () => {
  it('lists the schedules it reads from taskSchedules, never from the board', async () => {
    renderPanel();

    expect(await screen.findByText('Daily Shorts Pipeline')).toBeTruthy();
    expect(screen.getByText('0 6 * * *')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Jobs' })).toBeTruthy();
    expect(boardReads).toEqual([]);
  });

  it('runs a schedule through the taskSchedules endpoint', async () => {
    renderPanel();
    await screen.findByText('Daily Shorts Pipeline');

    fireEvent.click(screen.getByTitle('Run now'));

    await waitFor(() => expect(runsTriggered).toEqual(['sched-1']));
  });

  it('shows the run history tab from the workflow-runs list', async () => {
    renderPanel();
    await screen.findByText('Daily Shorts Pipeline');

    fireEvent.click(screen.getByRole('button', { name: 'History' }));

    expect(await screen.findByText('Daily Shorts')).toBeTruthy();
  });
});
