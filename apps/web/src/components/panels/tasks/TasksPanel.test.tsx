import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { Agent, Integration, Project, Task, Workflow } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useChatStore } from '@/stores/chatStore';
import { useTasksStore } from '@/stores/tasksStore';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { axeViolations, describeViolations } from '@/test/axe';
import { TasksPanel } from './TasksPanel';

installMemoryStorage();

/**
 * Harness for the Tasks board.
 *
 * The wire is MSW (the sanctioned mock style), so the real `api()` client and the real
 * `tasks` CRUD path run. Only two things are stubbed: the toast sink and the confirm
 * dialog, because both are side channels rather than the behaviour under test.
 *
 * Drag and drop is not simulated end to end: jsdom has no `DataTransfer`, so the drop
 * *rules* are covered by `taskBoardHelpers.test.ts` (`planDrop`) and this suite drives the
 * same handler with a `dragStart` on the card and a `drop` on the column.
 */
const h = vi.hoisted(() => ({
  pushToast: vi.fn(),
  confirm: vi.fn(async () => true),
}));

vi.mock('@/stores/orchestrationStore', () => {
  const store = { pushToast: h.pushToast };
  return {
    useOrchestrationStore: Object.assign(
      (selector?: (state: typeof store) => unknown) => (selector ? selector(store) : store),
      { getState: () => store },
    ),
  };
});

vi.mock('@/components/ui/dialog', () => ({
  useAppDialog: () => ({ dialog: null, info: vi.fn(), prompt: vi.fn(), confirm: h.confirm }),
}));

const agent: Agent = {
  id: 'agent-jayne',
  name: 'JAYNE',
  role: 'assistant',
  model: 'gemma4:e4b',
  systemPrompt: '',
  status: 'active',
  project: 'Internal',
  avatar: 'J',
  colorA: '#0ea5e9',
  colorB: '#6366f1',
  skillIds: [],
  workflowIds: [],
  runCount: 0,
  capabilities: {
    skillRead: false,
    skillCreate: false,
    skillUpdate: false,
    skillDelete: false,
    projectRead: false,
    projectWrite: false,
  },
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};

const project: Project = {
  id: 'project-internal',
  name: 'Internal',
  description: 'Workspace automation.',
  status: 'active',
  nodes: [],
  edges: [],
  members: [],
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};

/** A second project, so the scope picker has something to narrow to. */
const lofiProject: Project = {
  ...project,
  id: 'project-lofiaistudio',
  name: 'LoFi AI Studio',
  description: 'The reference project.',
};

const workflow: Workflow = {
  id: 'workflow-health',
  name: 'Runtime Health Check',
  description: '',
  project: 'Internal',
  category: 'General',
  enabled: true,
  nodes: [],
  edges: [],
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};

const integration: Integration = {
  id: 'integration-linear',
  name: 'Linear',
  category: 'Issue tracker',
  status: 'connected',
  environment: 'LoFi team',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};

function makeTask(overrides: Partial<Task> & { id: string }): Task {
  return {
    name: 'A card',
    status: 'todo',
    priority: 'medium',
    labels: [],
    subtasks: [],
    comments: [],
    order: 0,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

const TASKS: Task[] = [
  makeTask({
    id: 't1',
    name: 'Finish auth & user roles',
    key: 'LFS-101',
    status: 'in_progress',
    priority: 'urgent',
    labels: ['Feature'],
    assigneeId: 'agent-jayne',
    projectId: 'project-internal',
    dueDate: '2026-10-01',
    subtasks: [{ id: 's1', title: 'Login + sessions', done: true }],
  }),
  makeTask({ id: 't2', name: 'Record narrative demo', key: 'LFS-102', status: 'todo', priority: 'high' }),
  makeTask({ id: 't3', name: 'Licensing notes', key: 'LFS-103', status: 'done', priority: 'low' }),
];

/** Records what the panel writes, so a test can assert the wire payload. */
const writes: { method: string; url: string; body: unknown }[] = [];

installMsw(
  http.get('/api/tasks', () => apiOk(TASKS)),
  http.post('/api/tasks', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    writes.push({ method: 'POST', url: '/api/tasks', body });
    return apiOk(makeTask({ id: 'created', ...(body as Partial<Task>) }), 201);
  }),
  http.put('/api/tasks/:id', async ({ request, params }) => {
    const body = (await request.json()) as Record<string, unknown>;
    writes.push({ method: 'PUT', url: `/api/tasks/${String(params.id)}`, body });
    return apiOk(makeTask({ id: String(params.id), ...(body as Partial<Task>) }));
  }),
  http.delete('/api/tasks/:id', ({ params }) => {
    writes.push({ method: 'DELETE', url: `/api/tasks/${String(params.id)}`, body: null });
    return apiOk(true);
  }),
  http.get('/api/agents', () => apiOk([agent])),
  http.get('/api/users', () => apiOk([])),
  http.get('/api/projects', () => apiOk([project, lofiProject])),
  http.get('/api/workflows', () => apiOk([workflow])),
  http.get('/api/integrations', () => apiOk([integration])),
  http.put('/api/integrations/:id', async ({ request, params }) => {
    const body = (await request.json()) as Record<string, unknown>;
    writes.push({ method: 'PUT', url: `/api/integrations/${String(params.id)}`, body });
    return apiOk({ ...integration, id: String(params.id), ...body });
  }),
  http.post('/api/workflows/:id/run', () =>
    apiOk({
      id: 'run-1',
      workflowName: 'Runtime Health Check',
      status: 'completed',
      trigger: 'manual',
      startedAt: '2026-10-18T00:00:00.000Z',
      toastMessages: [],
    }),
  ),
);

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={['/tasks']}>
        <Routes>
          <Route path="/tasks" element={<TasksPanel />} />
          <Route path="/text" element={<div>CHAT</div>} />
          <Route path="/integrations" element={<div>INTEGRATIONS</div>} />
        </Routes>
      </MemoryRouter>
    </Wrapper>,
  );
}

beforeEach(() => {
  writes.length = 0;
  h.pushToast.mockClear();
  h.confirm.mockResolvedValue(true);
  useChatStore.setState({ input: '' });
  useTasksStore.setState({
    view: 'board',
    query: '',
    assigneeId: '',
    priority: 'all',
    label: 'all',
    selectedTaskId: null,
    quickAddColumn: null,
  });
  // The project scope is a separate, Studio-wide store now: reset it so one test's project cannot
  // hide the next test's cards.
  useProjectScopeStore.setState({ scopeId: '' });
});

describe('TasksPanel', () => {
  it('renders the five columns with the real cards and counts', async () => {
    renderPanel();

    expect(await screen.findByText('Finish auth & user roles')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Backlog column' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'In progress column' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Todo column' })).getByText('Record narrative demo')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Done column' })).getByText('Licensing notes')).toBeTruthy();
    // The count line states the board's size.
    expect(screen.getByRole('status').textContent).toBe('3 tasks');
  });

  it('creates a card from a column quick-add, with the next key and that column status', async () => {
    renderPanel();
    await screen.findByText('Record narrative demo');

    const todo = screen.getByRole('region', { name: 'Todo column' });
    fireEvent.click(within(todo).getByRole('button', { name: 'Add a card to Todo' }));

    const input = within(todo).getByLabelText('New card in Todo');
    fireEvent.change(input, { target: { value: 'Write the release notes' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() =>
      expect(writes).toContainEqual({
        method: 'POST',
        url: '/api/tasks',
        body: {
          name: 'Write the release notes',
          key: 'LFS-104',
          status: 'todo',
          priority: 'medium',
          labels: [],
          subtasks: [],
          comments: [],
          order: 1,
          // Stamped from the Studio-wide scope: under All projects a new card lands in Internal,
          // so a card can never be created with no project at all.
          projectId: 'project-internal',
        },
      }),
    );
  });

  it('opens a card in the drawer and writes an edited title on blur', async () => {
    renderPanel();

    fireEvent.click(await screen.findByText('Finish auth & user roles'));
    const drawer = await screen.findByLabelText('Task details');
    const title = within(drawer).getByLabelText('Title');
    fireEvent.change(title, { target: { value: 'Finish auth, roles and sessions' } });
    fireEvent.blur(title);

    await waitFor(() =>
      expect(writes).toContainEqual({
        method: 'PUT',
        url: '/api/tasks/t1',
        body: { name: 'Finish auth, roles and sessions' },
      }),
    );
  });

  it('moves a card with the drawer status select (the keyboard path for a drag)', async () => {
    renderPanel();

    fireEvent.click(await screen.findByText('Record narrative demo'));
    const drawer = await screen.findByLabelText('Task details');
    fireEvent.change(within(drawer).getByLabelText('Status'), { target: { value: 'review' } });

    await waitFor(() =>
      expect(writes).toContainEqual({ method: 'PUT', url: '/api/tasks/t2', body: { status: 'review' } }),
    );
  });
});

describe('TasksPanel, continued', () => {
  it('adds a subtask and posts a comment attributed to whoever is signed in', async () => {
    renderPanel();

    fireEvent.click(await screen.findByText('Record narrative demo'));
    const drawer = await screen.findByLabelText('Task details');

    const subtask = within(drawer).getByLabelText('Add a subtask');
    fireEvent.change(subtask, { target: { value: 'Script the demo' } });
    fireEvent.keyDown(subtask, { key: 'Enter' });

    await waitFor(() =>
      expect(
        writes.some(
          (write) => write.url === '/api/tasks/t2' && Array.isArray((write.body as { subtasks?: unknown[] }).subtasks),
        ),
      ).toBe(true),
    );

    const comment = within(drawer).getByLabelText('Write a comment');
    fireEvent.change(comment, { target: { value: 'Started on this.' } });
    fireEvent.keyDown(comment, { key: 'Enter' });

    await waitFor(() => {
      const posted = writes.find(
        (write) => write.url === '/api/tasks/t2' && Array.isArray((write.body as { comments?: unknown[] }).comments),
      );
      expect(posted).toBeTruthy();
      const comments = (posted!.body as { comments: { authorName: string; kind: string; body: string }[] }).comments;
      // No account is signed in in this harness, so the comment is honestly "You".
      expect(comments[0]).toMatchObject({ authorName: 'You', kind: 'user', body: 'Started on this.' });
    });
  });

  it('moves a card to another column when it is dropped there', async () => {
    renderPanel();
    const card = await screen.findByText('Record narrative demo');
    const done = screen.getByRole('region', { name: 'Done column' });

    fireEvent.dragStart(card);
    fireEvent.dragOver(done);
    fireEvent.drop(done);

    await waitFor(() =>
      expect(writes).toContainEqual({ method: 'PUT', url: '/api/tasks/t2', body: { status: 'done', order: 1 } }),
    );
  });

  it('filters the board and says how much is hidden', async () => {
    renderPanel();
    await screen.findByText('Record narrative demo');

    fireEvent.change(screen.getByLabelText('Search tasks'), { target: { value: 'licensing' } });

    expect(screen.queryByText('Record narrative demo')).toBeNull();
    expect(screen.getByText('Licensing notes')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('1 of 3 tasks');

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(await screen.findByText('Record narrative demo')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('3 tasks');
  });

  it('switches to the list view, grouped by column', async () => {
    renderPanel();
    await screen.findByText('Record narrative demo');

    fireEvent.click(screen.getByRole('button', { name: '☰ List' }));

    // The board's columns are gone; the list groups the same cards.
    expect(screen.queryByRole('region', { name: 'Todo column' })).toBeNull();
    expect(screen.getByText('In review')).toBeTruthy();
    expect(screen.getByText('Licensing notes')).toBeTruthy();
  });
});

describe('TasksPanel, overlays and the agent hand-off', () => {
  it('deletes a card only after the confirmation', async () => {
    renderPanel();

    fireEvent.click(await screen.findByText('Licensing notes'));
    const drawer = await screen.findByLabelText('Task details');
    fireEvent.click(within(drawer).getByRole('button', { name: 'Delete task' }));

    await waitFor(() => expect(writes).toContainEqual({ method: 'DELETE', url: '/api/tasks/t3', body: null }));

    // Declining leaves the card alone.
    h.confirm.mockResolvedValue(false);
    fireEvent.click(await screen.findByText('Record narrative demo'));
    fireEvent.click(within(await screen.findByLabelText('Task details')).getByRole('button', { name: 'Delete task' }));
    expect(writes.filter((write) => write.method === 'DELETE')).toHaveLength(1);
  });

  it('shows the real integrations and disconnects one', async () => {
    renderPanel();
    await screen.findByText('Record narrative demo');

    fireEvent.click(screen.getByRole('button', { name: /Integration/ }));

    // Linear is connected because a real integration row says so; the rest are not.
    expect(await screen.findByText('Connected · LoFi team')).toBeTruthy();
    expect(screen.getAllByText('Not set up in Integrations').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));

    await waitFor(() =>
      expect(writes).toContainEqual({
        method: 'PUT',
        url: '/api/integrations/integration-linear',
        body: { status: 'disconnected' },
      }),
    );
  });

  it('hands an agent-owned card to Chat with a brief that mentions the agent', async () => {
    renderPanel();

    fireEvent.click(await screen.findByText('Finish auth & user roles'));
    const drawer = await screen.findByLabelText('Task details');
    fireEvent.click(within(drawer).getByRole('button', { name: 'Ask @JAYNE' }));

    // The composer is prefilled (and the panel navigates to it) — nothing is sent.
    const input = useChatStore.getState().input;
    expect(input).toContain('Task LFS-101: Finish auth & user roles');
    expect(input).toContain('@JAYNE — what would you do first?');
    expect(await screen.findByText('CHAT')).toBeTruthy();
    expect(h.pushToast).toHaveBeenCalledWith('@JAYNE briefed in the Chat composer');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderPanel();
    await screen.findByText('Record narrative demo');

    expect(describeViolations(await axeViolations(container))).toBe('');
  });
});

describe('the Studio-wide project scope', () => {
  it('narrows the board, and All projects brings every card back', async () => {
    renderPanel();
    await screen.findByText('Record narrative demo');

    // Every fixture card is in Internal, so a project with no cards empties the board — including
    // the cards that carry no projectId at all (they resolve to Internal, which is the locked rule).
    act(() => useProjectScopeStore.setState({ scopeId: 'project-lofiaistudio' }));

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('0 tasks'));
    expect(screen.queryByText('Record narrative demo')).toBeNull();

    act(() => useProjectScopeStore.setState({ scopeId: '' }));

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('3 tasks'));
    expect(await screen.findByText('Record narrative demo')).toBeTruthy();
  });

  it('renders one picker, labelled, with the real projects', async () => {
    renderPanel();
    await screen.findByText('Record narrative demo');

    const picker = screen.getByLabelText('Project scope');
    expect(within(picker).getByRole('option', { name: 'All projects' })).toBeTruthy();
    expect(within(picker).getByRole('option', { name: 'LoFi AI Studio' })).toBeTruthy();
  });
});
