import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Agent, AgentRun } from '@lofiaistudio/shared';
import { apiOk, http, installMsw, server } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useAgentsStore } from '@/stores/agentsStore';
import { axeViolations, describeViolations } from '@/test/axe';
import { AgentsPanel } from './AgentsPanel';

installMemoryStorage();

/**
 * Harness for the Agents panel.
 *
 * The wire is MSW, so the real `api()` client and the real query cache run. Three
 * side channels are stubbed — the toast sink, the drawer, and the two dialogs — because
 * the assertions are about *what the panel asks for*, not about how a Radix dialog
 * paints. The run prompt is stubbed to return a fixed brief so the run path can be
 * driven without a real prompt UI.
 */
const h = vi.hoisted(() => ({
  pushToast: vi.fn(),
  openDrawer: vi.fn(),
  closeDrawer: vi.fn(),
  setAgentChatOpen: vi.fn(),
  setSelectedAgentChatId: vi.fn(),
  prompt: vi.fn(async () => 'Summarise the inbox'),
  confirm: vi.fn(async () => true),
  writes: [] as Array<{ method: string; url: string; body: unknown }>,
}));

vi.mock('@/stores/orchestrationStore', () => {
  const store = {
    pushToast: h.pushToast,
    openDrawer: h.openDrawer,
    // The panel reads these two only to close the editor on Escape; the lightbox itself
    // is not mounted here (the store is stubbed), so a null kind is the honest default.
    drawerKind: null as string | null,
    closeDrawer: h.closeDrawer,
    setAgentChatOpen: h.setAgentChatOpen,
    setSelectedAgentChatId: h.setSelectedAgentChatId,
  };
  return {
    useOrchestrationStore: Object.assign(
      (selector?: (state: typeof store) => unknown) => (selector ? selector(store) : store),
      { getState: () => store },
    ),
  };
});

vi.mock('@/components/ui/dialog', () => ({
  triggerDownload: vi.fn(),
  useAppDialog: () => ({ dialog: null, info: vi.fn(), prompt: h.prompt, confirm: h.confirm }),
}));

const AGENTS: Agent[] = [
  {
    id: 'a1',
    name: 'JAYNE',
    role: 'Spokesperson',
    model: 'gemma4:e4b',
    systemPrompt: 'You are JAYNE.',
    status: 'busy',
    project: 'Internal',
    avatar: 'J',
    colorA: '#0ea5e9',
    colorB: '#6366f1',
    skillIds: ['sk1'],
    workflowIds: [],
    runCount: 0,
    capabilities: {
      skillRead: true,
      skillCreate: false,
      skillUpdate: false,
      skillDelete: false,
      projectRead: false,
      projectWrite: false,
    },
    lastRunAt: new Date().toISOString(),
    lastRunStatus: 'completed',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'a2',
    name: 'Scout',
    role: 'Researcher',
    model: 'qwen3:4b',
    systemPrompt: 'You research things.',
    status: 'idle',
    project: 'Clips',
    avatar: 'S',
    colorA: '#14b8a6',
    colorB: '#0ea5e9',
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
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
  },
];

/** One finished run for JAYNE and one still open, both inside the window. */
const RUNS: AgentRun[] = [
  {
    id: 'run-done',
    agentId: 'a1',
    label: 'Draft the launch note',
    trigger: 'manual',
    status: 'completed',
    modelId: 'gemma4:e4b',
    startedAt: new Date(Date.now() - 60_000).toISOString(),
    completedAt: new Date(Date.now() - 58_000).toISOString(),
    durationMs: 2000,
    rounds: 2,
    tokens: { completion: 30 },
  },
  {
    id: 'run-open',
    agentId: 'a2',
    label: 'Benchmark the models',
    trigger: 'chat',
    status: 'running',
    modelId: 'qwen3:4b',
    startedAt: new Date(Date.now() - 5_000).toISOString(),
  },
];

installMsw(
  http.get('/api/agents', () => apiOk(AGENTS)),
  http.post('/api/agents', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    h.writes.push({ method: 'POST', url: '/api/agents', body });
    return apiOk({ ...AGENTS[0], id: 'created', ...body }, 201);
  }),
  http.put('/api/agents/:id', async ({ request, params }) => {
    const body = (await request.json()) as Record<string, unknown>;
    h.writes.push({ method: 'PUT', url: `/api/agents/${String(params.id)}`, body });
    return apiOk({ ...AGENTS[0], id: String(params.id), ...body });
  }),
  http.post('/api/agents/:id/run', async ({ request, params }) => {
    const body = (await request.json()) as Record<string, unknown>;
    h.writes.push({ method: 'POST', url: `/api/agents/${String(params.id)}/run`, body });
    return apiOk(
      {
        run: { ...RUNS[0], id: 'run-new', agentId: String(params.id), label: String(body.prompt) },
        reply: 'done',
        toolsEnabled: false,
      },
      201,
    );
  }),
  http.get('/api/agentRuns', () => apiOk(RUNS)),
  http.post('/api/agentRuns/:id/cancel', ({ params }) => {
    h.writes.push({ method: 'POST', url: `/api/agentRuns/${String(params.id)}/cancel`, body: null });
    return apiOk({ ...RUNS[1], status: 'cancelled' });
  }),
  http.get('/api/skills', () => apiOk([{ id: 'sk1', name: 'inbox.read', category: 'Inbox' }])),
  // A workflow and a project as the quick-create drawer writes them: a project row is
  // `{ name, description, status }` with **no `nodes`**, which is what crashed the
  // panel. Both are here so the association lookups run over real partial rows.
  http.get('/api/workflows', () => apiOk([{ id: 'w1', name: 'Node-less workflow', project: 'Internal' }])),
  http.get('/api/projects', () => apiOk([{ id: 'p1', name: 'Fresh project', description: '', status: 'active' }])),
  http.get('/api/tasks', () => apiOk([])),
  http.get('/api/taskSchedules', () => apiOk([])),
  http.get('/api/channels', () => apiOk({ channels: [] })),
);

function renderPanel() {
  const client = new QueryClient({ defaultOptions: queryDefaults });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/agents']}>
        <Routes>
          <Route path="/agents" element={<AgentsPanel />} />
          <Route path="/text" element={<div>Chat panel</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Waits for the roster to arrive, so assertions do not race the first fetch. */
async function renderReady() {
  const view = renderPanel();
  // `findAll`: the name appears in the chart legend as well as on the card.
  await screen.findAllByText('JAYNE');
  return view;
}

/**
 * The card's own name button.
 *
 * Queried by *role*, not by text: the chart legend also renders the agent's name, and a
 * text query would pick that up first — which is exactly the kind of false positive a
 * filter test must not have.
 */
function nameButton(name: string): HTMLElement {
  return screen.getAllByRole('button', { name })[0]!;
}

beforeEach(() => {
  h.pushToast.mockClear();
  h.openDrawer.mockClear();
  h.setAgentChatOpen.mockClear();
  h.setSelectedAgentChatId.mockClear();
  h.prompt.mockClear();
  h.confirm.mockClear();
  h.writes = [];
  useAgentsStore.setState({ status: 'all', search: '', sort: 'name', project: '', starredOnly: false, view: 'grid' });
});

describe('AgentsPanel', () => {
  it('shows the measured figures, not the mock’s invented ones', async () => {
    await renderReady();

    expect(screen.getByText('Agents online')).toBeTruthy();
    expect(screen.getByText('2 / 2')).toBeTruthy();
    expect(screen.getByText('1 running now')).toBeTruthy();
    expect(screen.getByText('Agent tasks')).toBeTruthy();
    // Two runs in the window, one of which reported tokens — so the caption says so.
    expect(screen.getByText('30')).toBeTruthy();
    expect(screen.getByText('reported by 1 of 2 runs')).toBeTruthy();
  });

  it('lists the roster with its real association counts', async () => {
    await renderReady();

    const card = nameButton('JAYNE').closest('div.flex-col')!;
    expect(card.textContent).toContain('cards');
    expect(card.textContent).toContain('schedules');
    expect(card.textContent).toContain('channels');
  });

  it('filters the roster as the user types', async () => {
    await renderReady();

    fireEvent.change(screen.getByLabelText('Filter agents'), { target: { value: 'scout' } });

    expect(screen.queryAllByRole('button', { name: 'JAYNE' })).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: 'Scout' }).length).toBeGreaterThan(0);
  });

  it('opens the editor on Overview when a card is clicked', async () => {
    await renderReady();

    fireEvent.click(nameButton('JAYNE'));

    // The panel asks the store to open one agent, on one tab; the lightbox itself (and
    // the figures it shows) is `AgentLightbox.test.tsx`'s business.
    expect(h.openDrawer).toHaveBeenCalledWith('agent', 'a1', 'overview');
  });

  it('opens the editor on Configure from the card’s Edit button', async () => {
    await renderReady();

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);

    expect(h.openDrawer).toHaveBeenCalledWith('agent', 'a1', 'configure');
  });

  it('opens a new agent from the header and the add tile', async () => {
    await renderReady();

    // Both are named "Add new agent" (the header button and the grid's dashed tile), and
    // both must open the same thing: the editor, on the picker.
    const addButtons = screen.getAllByRole('button', { name: 'Add new agent' });
    expect(addButtons.length).toBeGreaterThanOrEqual(2);

    fireEvent.click(addButtons[0]!);
    expect(h.openDrawer).toHaveBeenCalledWith('agent');

    h.openDrawer.mockClear();
    fireEvent.click(addButtons[addButtons.length - 1]!);
    expect(h.openDrawer).toHaveBeenCalledWith('agent');
  });

  it('asks what the agent should do, then records the run', async () => {
    await renderReady();

    fireEvent.click(screen.getAllByRole('button', { name: /^Run$/ })[0]!);

    await waitFor(() => expect(h.prompt).toHaveBeenCalled());
    await waitFor(() =>
      expect(h.writes).toContainEqual({
        method: 'POST',
        url: '/api/agents/a1/run',
        body: { prompt: 'Summarise the inbox', trigger: 'manual' },
      }),
    );
    // The runtime had no tools, and the toast says so rather than implying they ran.
    expect(h.pushToast).toHaveBeenCalledWith(expect.stringContaining('tools were unavailable'));
  });

  it('stops an in-flight run', async () => {
    await renderReady();

    fireEvent.click(screen.getByRole('button', { name: /Stop/ }));

    await waitFor(() =>
      expect(h.writes).toContainEqual({ method: 'POST', url: '/api/agentRuns/run-open/cancel', body: null }),
    );
  });

  it('opens the shared drawer for a new agent', async () => {
    await renderReady();

    fireEvent.click(screen.getAllByRole('button', { name: /Add new agent/ })[0]!);

    expect(h.openDrawer).toHaveBeenCalledWith('agent');
  });

  it('persists the layout choice', async () => {
    await renderReady();

    fireEvent.click(screen.getByLabelText('List view'));

    expect(useAgentsStore.getState().view).toBe('list');
    expect(localStorage.getItem('localai-agents-view')).toContain('list');
  });

  it('renders with the partial project and workflow rows a real store holds', async () => {
    // Regression: the panel used to throw "Cannot read properties of undefined
    // (reading 'some')" because `agentAssociations` read `project.nodes.some(…)`,
    // and a project created through the quick-create drawer has no `nodes` at all.
    await renderReady();

    expect(screen.getAllByRole('button', { name: 'JAYNE' }).length).toBeGreaterThan(0);
    // The node-less graph rows read as "nothing references this agent", not as a crash.
    expect(screen.queryByText('Something went wrong')).toBeNull();
  });

  it('renders an agent row whose status is outside the union', async () => {
    // A row written by an older build can hold any status. The chip says what the row
    // holds; reading the status table directly threw on a missing entry.
    server.use(
      http.get('/api/agents', () =>
        apiOk([{ id: 'odd', name: 'Odd', role: '', model: '', systemPrompt: '', status: 'retired' }]),
      ),
    );

    renderPanel();

    expect(await screen.findByRole('button', { name: 'Odd' })).toBeTruthy();
    expect(screen.getByText('retired')).toBeTruthy();
  });

  it('has no axe violations', async () => {
    await renderReady();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
