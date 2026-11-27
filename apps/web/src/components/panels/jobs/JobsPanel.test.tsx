import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { Agent, AgentRun, TaskSchedule, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { QuickDrawer } from '@/components/layout/QuickDrawer';
import { axeViolations, describeViolations } from '@/test/axe';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { useJobsStore } from '@/stores/jobsStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { JobsPanel } from './JobsPanel';
import { JOB_TRIGGER_LABELS } from './jobCatalog';

installMemoryStorage();

/**
 * The Jobs panel, with the drawer it delegates to.
 *
 * The panel it replaces read one collection and one run list, so three of its four tabs rendered
 * the same view and every agent-backed job was invisible in every figure. What is pinned here: it
 * reads the **`taskSchedules`** collection (never `tasks`, which is the Kanban board); *Run* hits
 * `/api/taskSchedules/:id/run`; history merges **both** run sources; the switch writes `enabled`;
 * and the editor's payload names a target — the field the old drawer form never wrote, which left
 * a created job that could never fire.
 *
 * A handler for `/api/tasks` is installed on purpose: if the panel ever read the board's
 * collection again, that counter would move.
 */

const NOW = Date.now();

const schedules: TaskSchedule[] = [
  {
    id: 'sched-1',
    name: 'Daily Shorts Pipeline',
    workflowId: 'w1',
    cron: '0 6 * * *',
    enabled: true,
    nextRunAt: new Date(NOW + 30 * 60 * 1000).toISOString(),
    lastStatus: 'completed',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
  {
    id: 'sched-2',
    name: 'Inbox digest',
    agentId: 'agent-jayne',
    trigger: 'manual',
    enabled: true,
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

const agents = [{ id: 'agent-jayne', name: 'JAYNE' } as Agent];

const workflowRuns: WorkflowRun[] = [
  {
    id: 'run-1',
    workflowId: 'w1',
    workflowName: 'Daily Shorts',
    status: 'completed',
    trigger: 'task',
    startedAt: new Date(NOW - 3_600_000).toISOString(),
    completedAt: new Date(NOW - 3_540_000).toISOString(),
    // The only correlation between a workflow run and the schedule that started it.
    input: { taskId: 'sched-1' },
  },
];

const agentRuns: AgentRun[] = [
  {
    id: 'run-2',
    agentId: 'agent-jayne',
    label: 'Summarize my inbox',
    trigger: 'schedule',
    status: 'completed',
    modelId: 'gemma4:e4b',
    scheduleId: 'sched-2',
    startedAt: new Date(NOW - 7_200_000).toISOString(),
    durationMs: 1500,
  },
];

/** Requests the panel should not be making any more. */
const boardReads: string[] = [];
const runsTriggered: string[] = [];
const updates: Record<string, unknown>[] = [];
const creates: Record<string, unknown>[] = [];

installMsw(
  http.get('/api/taskSchedules', () => apiOk(schedules)),
  http.get('/api/workflows', () => apiOk(workflows)),
  http.get('/api/agents', () => apiOk(agents)),
  // `QuickDrawer` subscribes to every collection it can edit, so the shell asks for these three
  // even though the Jobs panel itself does not read them.
  http.get('/api/skills', () => apiOk([])),
  http.get('/api/projects', () =>
    apiOk([
      { id: 'project-internal', name: 'Internal', description: '', status: 'active' },
      { id: 'project-lofiaistudio', name: 'LoFi AI Studio', description: '', status: 'active' },
    ]),
  ),
  http.get('/api/integrations', () => apiOk([])),
  http.get('/api/workflow-runs', () => apiOk(workflowRuns)),
  http.get('/api/agentRuns', () => apiOk(agentRuns)),
  http.post('/api/taskSchedules/:id/run', ({ params }) => {
    runsTriggered.push(String(params.id));
    return apiOk({ ...workflowRuns[0], id: 'run-3' }, 201);
  }),
  http.put('/api/taskSchedules/:id', async ({ params, request }) => {
    updates.push({ id: params.id, ...((await request.json()) as Record<string, unknown>) });
    return apiOk(schedules[0]);
  }),
  http.post('/api/taskSchedules', async ({ request }) => {
    creates.push((await request.json()) as Record<string, unknown>);
    return apiOk({ ...schedules[0], id: 'sched-3' }, 201);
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
        {/* The shell renders this in the real app; the editor is reached through it. */}
        <QuickDrawer />
      </MemoryRouter>
    </Wrapper>,
  );
}

/**
 * Waits for the job cards to render.
 *
 * Not `findByText('Daily Shorts Pipeline')`: that name also labels the timeline's lane, so the
 * query would be ambiguous. The card's Run button is unique to the card.
 */
async function ready() {
  // The full suite runs these files in parallel; a cold query can exceed the 1 s default.
  await screen.findByRole('button', { name: 'Run' }, { timeout: 5000 });
}

beforeEach(() => {
  boardReads.length = 0;
  runsTriggered.length = 0;
  updates.length = 0;
  creates.length = 0;
  // Both stores are module-level, so a test that switched tabs or opened the editor would
  // otherwise leak into the next.
  useJobsStore.setState({ tab: 'schedule', selectedRunId: null, status: 'all', jobId: '', query: '' });
  useOrchestrationStore.setState({ drawerKind: null, drawerEntityId: null });
});

describe('JobsPanel', () => {
  it('lists the schedules it reads from taskSchedules, never from the board', async () => {
    renderPanel();
    await ready();

    // The name is on the card and on the timeline's lane; both come from the same record.
    expect(screen.getAllByText('Daily Shorts Pipeline').length).toBeGreaterThan(0);
    expect(screen.getByText('0 6 * * *')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Jobs' })).toBeTruthy();
    expect(boardReads).toEqual([]);
  });

  it('counts each tab by the trigger its jobs carry', async () => {
    renderPanel();
    await ready();

    // One scheduled (the seeded default), one manual, and two runs on History.
    expect(screen.getByRole('button', { name: /Scheduled\s*1/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Manual\s*1/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /History\s*2/ })).toBeTruthy();
  });

  it('renders the six measured figures', async () => {
    renderPanel();
    await ready();

    for (const label of [
      'Active jobs',
      'Runs · 7 days',
      'Success rate',
      'Avg duration',
      'Next run in',
      'Failed · 7 days',
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    // Two jobs, both enabled — a count of rows, so this is a real figure rather than a `—`.
    expect(screen.getByText('2 / 2')).toBeTruthy();
  });

  it('runs a schedule through the taskSchedules endpoint', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getAllByRole('button', { name: 'Run' })[0]!);

    await waitFor(() => expect(runsTriggered).toEqual(['sched-1']));
  });

  it('writes enabled when a job is switched off', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('switch', { name: 'Pause Daily Shorts Pipeline' }));

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]).toMatchObject({ id: 'sched-1', enabled: false });
  });

  it('shows both run sources in history', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /History/ }));

    // The workflow run's target and the agent run's agent. The second is what reading only
    // `workflowRuns` used to hide.
    expect(await screen.findByText('Daily Shorts')).toBeTruthy();
    expect(await screen.findByText('JAYNE')).toBeTruthy();
  });

  it('opens the run drawer from a history row', async () => {
    renderPanel();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /History/ }));
    await screen.findByText('Daily Shorts');

    // The run's name is the button; the row itself is not a click target.
    fireEvent.click(screen.getAllByRole('button', { name: 'Daily Shorts' })[0]!);

    expect(await screen.findByRole('complementary', { name: /Run details for Daily Shorts/ })).toBeTruthy();
    expect(screen.getByText('run-1')).toBeTruthy();
  });

  it('creates a job through the editor, naming what to run', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /New job/ }));
    // The editor is a lazy chunk; under the full suite's parallel load the first import can take
    // longer than Testing Library's 1 s default.
    fireEvent.change(await screen.findByLabelText('Job name', {}, { timeout: 5000 }), {
      target: { value: 'Nightly' },
    });
    fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: 'w1' } });

    fireEvent.click(screen.getByRole('button', { name: 'Create job' }));

    await waitFor(() => expect(creates).toHaveLength(1));
    // `workflowId` is the field the drawer's old form never wrote — without it the scheduler's
    // due-filter could never fire the job it had just created.
    expect(creates[0]).toMatchObject({ name: 'Nightly', workflowId: 'w1', agentId: '', trigger: 'schedule' });
    expect(creates[0]?.cron).toBe('0 9 * * *');
  });

  it('offers the Event trigger, and only the events a source emits', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /New job/ }));
    await screen.findByLabelText('Job name');

    // A trigger is offered only while something emits it. `IMPLEMENTED_JOB_EVENTS` is the subset of
    // the catalogue with a source behind it, so this flips the moment a watcher ships — and the
    // picker cannot offer a trigger that can never fire.
    fireEvent.click(screen.getByRole('button', { name: JOB_TRIGGER_LABELS.event }));

    const picker = await screen.findByLabelText('Event');
    const options = Array.from(picker.querySelectorAll('option')).map((option) => option.textContent);

    expect(options).toContain('A workflow run fails');
    expect(options).toContain('A generation produces an output');
    // `email.needs_reply` is offered now that it has a source (`EmailAIService.classifyMessage`).
    // The picker reads the same flag, so a future event without one disappears from here too.
    expect(options).toContain('A new email needs a reply');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderPanel();
    await ready();

    expect(describeViolations(await axeViolations(container))).toBe('');
  });
});

describe('the Studio-wide project scope', () => {
  it('renders the picker and narrows the scheduled jobs to the chosen project', async () => {
    const { container } = renderPanel();
    await ready();

    expect(await screen.findByRole('option', { name: 'LoFi AI Studio' })).toBeTruthy();
    // The job's name appears on its card and in the upcoming timeline, so count rather than get.
    expect(screen.getAllByText('Daily Shorts Pipeline').length).toBeGreaterThan(0);

    // The fixture jobs carry no projectId, so they resolve to Internal — and another project has none.
    act(() => useProjectScopeStore.setState({ scopeId: 'project-lofiaistudio' }));

    await waitFor(() => expect(screen.queryAllByText('Daily Shorts Pipeline')).toHaveLength(0));
    expect(describeViolations(await axeViolations(container))).toBe('');
  });
});
