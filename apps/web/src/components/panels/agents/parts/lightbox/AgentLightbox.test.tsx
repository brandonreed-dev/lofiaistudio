import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Agent, AgentRun } from '@lofiaistudio/shared';
import { apiOk, http, installMsw, server } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { axeViolations, describeViolations } from '@/test/axe';
import { AgentLightbox } from './AgentLightbox';

installMemoryStorage();

/**
 * Harness for the agent editor lightbox.
 *
 * The wire is MSW, so the real query cache and the real write paths run — which is what
 * makes the assertions about *what saving sends* meaningful. The store and the dialogs are
 * stubbed because the questions here are "which tab", "what does the draft say" and "what
 * was written", not how a Radix dialog paints.
 */
const h = vi.hoisted(() => ({
  pushToast: vi.fn(),
  confirm: vi.fn(async () => true),
  openDrawer: vi.fn(),
  closeDrawer: vi.fn(),
  writes: [] as Array<{ method: string; url: string; body: unknown }>,
}));

vi.mock('@/stores/orchestrationStore', () => {
  const store = {
    pushToast: h.pushToast,
    openDrawer: h.openDrawer,
    closeDrawer: h.closeDrawer,
    drawerKind: 'agent' as string | null,
    drawerEntityId: null as string | null,
    drawerTab: 'configure' as const,
    setDrawerTab: vi.fn(),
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
  useAppDialog: () => ({ dialog: null, info: vi.fn(), prompt: vi.fn(), confirm: h.confirm }),
}));

const AGENT: Agent = {
  id: 'a1',
  name: 'Scout',
  role: 'Researcher',
  model: 'qwen3:4b',
  systemPrompt: 'You research things.',
  status: 'active',
  project: 'Clips',
  avatar: 'S',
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
    projectRead: true,
    projectWrite: false,
  },
  greeting: 'Ready when you are.',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const RUNS: AgentRun[] = [
  {
    id: 'r1',
    agentId: 'a1',
    label: 'Summarise the inbox',
    trigger: 'manual',
    status: 'completed',
    modelId: 'qwen3:4b',
    startedAt: new Date(Date.now() - 60_000).toISOString(),
    completedAt: new Date(Date.now() - 55_000).toISOString(),
    durationMs: 4200,
    rounds: 2,
    tokens: { completion: 120 },
    toolsEnabled: true,
  },
  {
    id: 'r2',
    agentId: 'a1',
    label: 'Check the board',
    trigger: 'schedule',
    status: 'failed',
    modelId: 'qwen3:4b',
    startedAt: new Date(Date.now() - 3_600_000).toISOString(),
    durationMs: 900,
    toolsEnabled: true,
  },
];

installMsw(
  http.get('/api/agentRuns', () => apiOk(RUNS)),
  http.post('/api/agents', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    h.writes.push({ method: 'POST', url: '/api/agents', body });
    return apiOk({ ...AGENT, id: 'created', ...body }, 201);
  }),
  http.put('/api/agents/:id', async ({ request, params }) => {
    const body = (await request.json()) as Record<string, unknown>;
    h.writes.push({ method: 'PUT', url: `/api/agents/${String(params.id)}`, body });
    return apiOk({ ...AGENT, id: String(params.id), ...body });
  }),
  http.post('/api/agents/:id/run', async ({ request, params }) => {
    const body = (await request.json()) as Record<string, unknown>;
    h.writes.push({ method: 'POST', url: `/api/agents/${String(params.id)}/run`, body });
    return apiOk({ run: { ...RUNS[0], id: 'run-new' }, reply: 'done', toolsEnabled: true }, 201);
  }),
  http.post('/api/agentRuns/:id/cancel', ({ params }) => {
    h.writes.push({ method: 'POST', url: `/api/agentRuns/${String(params.id)}/cancel`, body: null });
    return apiOk({ ...RUNS[0], status: 'cancelled' });
  }),
  http.delete('/api/agents/:id', ({ params }) => {
    h.writes.push({ method: 'DELETE', url: `/api/agents/${String(params.id)}`, body: null });
    return apiOk(true);
  }),
  http.get('/api/skills', () =>
    apiOk([
      { id: 'sk1', name: 'inbox.read', category: 'Inbox', enabled: true },
      { id: 'sk2', name: 'notes.write', category: 'Notes', enabled: true },
    ]),
  ),
  http.get('/api/workflows', () => apiOk([{ id: 'w1', name: 'Nightly digest', project: 'Internal' }])),
  http.get('/api/projects', () => apiOk([{ id: 'p1', name: 'Fresh project', description: '', status: 'active' }])),
  http.get('/api/tasks', () => apiOk([])),
  http.get('/api/taskSchedules', () => apiOk([])),
  http.get('/api/channels', () => apiOk({ channels: [] })),
  // The Integrations section reads these on Configure. An empty directory is the honest "nothing
  // configured yet" and keeps the test from tripping the MSW unhandled-request guard.
  http.get('/api/craft/apps', () => apiOk({ enabled: false, apps: [] })),
  http.get('/api/mcp/servers', () => apiOk([])),
  http.get('/api/mcp/servers/status', () => apiOk([])),
  // The MCP add form defaults its working folder to the Studio's outputs folder.
  http.get('/api/settings/storage-paths', () => apiOk({ outputsDir: '/studio/outputs' })),
  // The model pickers read every modality; an empty list is the honest "no runtime has
  // reported anything yet", and keeps the console free of unhandled-request noise.
  http.get('/api/models/text', () => apiOk([])),
  http.get('/api/models/audio', () => apiOk([])),
  http.get('/api/models/image', () => apiOk([])),
  http.get('/api/models/video', () => apiOk([])),
  http.get('/api/models/3d', () => apiOk([])),
  // The Integrations section's subagent list reads every agent.
  http.get('/api/agents', () => apiOk([])),
);

function renderLightbox(props: { agent?: Agent | undefined; tab?: 'overview' | 'configure' | 'runs' } = {}) {
  const client = new QueryClient({ defaultOptions: queryDefaults });
  const onTabChange = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/agents']}>
        <Routes>
          <Route path="/agents" element={<div>Agents panel</div>} />
          <Route path="/text" element={<div>Chat panel</div>} />
        </Routes>
        <AgentLightbox agent={props.agent} tab={props.tab ?? 'overview'} onTabChange={onTabChange} onClose={onClose} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, onClose, onTabChange };
}

beforeEach(() => {
  h.pushToast.mockClear();
  h.confirm.mockClear();
  h.openDrawer.mockClear();
  h.closeDrawer.mockClear();
  h.writes = [];
});

describe('AgentLightbox', () => {
  it('opens an existing agent on its recorded work', async () => {
    renderLightbox({ agent: AGENT });

    // The title and the three tabs.
    expect(await screen.findByRole('heading', { name: 'Scout' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Configure' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Runs' })).toBeTruthy();

    // The figures are the two recorded runs: one completed, one failed, both measured.
    expect(await screen.findByText('Runs (7d)')).toBeTruthy();
    expect(await screen.findByText('50%')).toBeTruthy();
    // The mean of the two measured durations (4.2s and 900ms).
    expect(screen.getByText('2.5s')).toBeTruthy();
    expect(screen.getByText('120')).toBeTruthy();
    expect(screen.getByText('1 reported')).toBeTruthy();
    expect(screen.getByText('Summarise the inbox')).toBeTruthy();
  });

  it('lists every run on the Runs tab, with its trigger', async () => {
    renderLightbox({ agent: AGENT, tab: 'runs' });

    const table = await screen.findByRole('table');
    const text = table.textContent ?? '';
    expect(text).toContain('Summarise the inbox');
    expect(text).toContain('Check the board');
    expect(text).toContain('manual');
    expect(text).toContain('schedule');
    expect(text).toContain('4.2s');
  });

  it('switches tab through the store, so Overview and Runs share one open editor', async () => {
    const { onTabChange } = renderLightbox({ agent: AGENT });

    fireEvent.click(await screen.findByRole('tab', { name: 'Runs' }));
    expect(onTabChange).toHaveBeenCalledWith('runs');

    fireEvent.click(screen.getByRole('tab', { name: 'Configure' }));
    expect(onTabChange).toHaveBeenCalledWith('configure');
  });

  it('offers the full run list from Overview once there is more than a handful', async () => {
    // Six runs, so the five-row preview cannot hold them all.
    const many: AgentRun[] = Array.from({ length: 6 }, (_, index) => ({
      ...RUNS[0]!,
      id: `r${index}`,
      label: `Run ${index}`,
      startedAt: new Date(Date.now() - index * 60_000).toISOString(),
    }));
    server.use(http.get('/api/agentRuns', () => apiOk(many)));

    const { onTabChange } = renderLightbox({ agent: AGENT });

    fireEvent.click(await screen.findByRole('button', { name: /View all 6 runs/ }));
    expect(onTabChange).toHaveBeenCalledWith('runs');
  });

  it('renders the draft, not the saved row, in the live preview', async () => {
    renderLightbox({ agent: AGENT, tab: 'configure' });

    const name = await screen.findByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Renamed' } });

    // Header, preview card and the avatar initial all follow the draft.
    expect(screen.getByRole('heading', { name: 'Renamed' })).toBeTruthy();
    expect(screen.getByLabelText('Live preview').textContent).toContain('Renamed');
    expect(screen.getByText('● Unsaved changes')).toBeTruthy();
  });

  it('saves with Ctrl+S, writing every capability the runner honours', async () => {
    const { onClose } = renderLightbox({ agent: AGENT, tab: 'configure' });

    // Grant project write — the flag the old drawer's payload builder dropped.
    fireEvent.click(await screen.findByRole('switch', { name: 'Write project files' }));
    fireEvent.keyDown(document, { key: 's', ctrlKey: true });

    await waitFor(() => expect(h.writes.length).toBe(1));
    const write = h.writes[0]!;
    expect(write.method).toBe('PUT');
    expect(write.url).toBe('/api/agents/a1');
    expect(write.body).toMatchObject({
      name: 'Scout',
      capabilities: {
        skillRead: true,
        skillCreate: false,
        skillUpdate: false,
        skillDelete: false,
        projectRead: true,
        projectWrite: true,
      },
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('refuses to save without a name and says why', async () => {
    renderLightbox({ tab: 'configure' });

    // A new agent opens on the picker, so name it, then clear it again.
    fireEvent.click(await screen.findByRole('button', { name: /Coder/ }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: '   ' } });

    expect(screen.getByRole('button', { name: 'Create agent' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));
    expect(h.writes).toEqual([]);
  });

  it('asks before discarding unsaved edits', async () => {
    const { onClose } = renderLightbox({ agent: AGENT, tab: 'configure' });

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Renamed' } });
    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(h.confirm).toHaveBeenCalled());
    expect(h.confirm.mock.calls[0]![0]).toMatchObject({ title: 'Discard changes?' });
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps the editor open when the discard is refused', async () => {
    h.confirm.mockResolvedValueOnce(false);
    const { onClose } = renderLightbox({ agent: AGENT, tab: 'configure' });

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Renamed' } });
    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(h.confirm).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Renamed' })).toBeTruthy();
  });

  it('closes without asking when nothing was edited', async () => {
    const { onClose } = renderLightbox({ agent: AGENT, tab: 'configure' });

    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.confirm).not.toHaveBeenCalled();
  });
});

describe('AgentLightbox — creating', () => {
  it('opens a new agent on the template picker, with no tabs yet', async () => {
    renderLightbox();

    expect(await screen.findByText('Start from')).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('fills the draft from a template, then creates it', async () => {
    renderLightbox();

    fireEvent.click(await screen.findByRole('button', { name: /Coder/ }));

    const name = (await screen.findByLabelText('Name')) as HTMLInputElement;
    expect(name.value).toBe('Coder');
    // The persona's prompt, not the blank default.
    expect((screen.getByLabelText('System prompt') as HTMLTextAreaElement).value).toBe(
      'You are a senior engineer. Read the project files, propose the smallest change that works, and explain the trade-offs.',
    );
    expect(screen.getByText('● Unsaved changes')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));

    await waitFor(() => expect(h.writes.length).toBe(1));
    expect(h.writes[0]!.method).toBe('POST');
    expect(h.writes[0]!.url).toBe('/api/agents');
    expect(h.writes[0]!.body).toMatchObject({
      name: 'Coder',
      role: 'Coding agent',
      avatar: 'C',
      runCount: 0,
      capabilities: {
        skillRead: false,
        skillCreate: false,
        skillUpdate: false,
        skillDelete: false,
        projectRead: false,
        projectWrite: false,
      },
    });
  });

  it('can skip the templates and start from scratch', async () => {
    renderLightbox();

    fireEvent.click(await screen.findByRole('button', { name: /Start from scratch/ }));

    // The form, with the blank persona's defaults and no name yet.
    expect(((await screen.findByLabelText('Name')) as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: 'Create agent' }).hasAttribute('disabled')).toBe(true);
  });
});

describe('AgentLightbox — the other footer actions', () => {
  it('duplicates the agent', async () => {
    renderLightbox({ agent: AGENT, tab: 'configure' });

    fireEvent.click(await screen.findByRole('button', { name: 'Duplicate' }));

    await waitFor(() => expect(h.writes.some((write) => write.method === 'POST')).toBe(true));
    const created = h.writes.find((write) => write.method === 'POST')!;
    expect(created.url).toBe('/api/agents');
    expect(String((created.body as { name: string }).name)).toContain('Scout');
  });

  it('deletes the agent once the impact is confirmed', async () => {
    renderLightbox({ agent: AGENT, tab: 'configure' });

    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(h.confirm).toHaveBeenCalled());
    // The prompt says what still points at it, rather than a bare "are you sure".
    expect(String((h.confirm.mock.calls[0]![0] as { message: string }).message)).toContain('Scout');
    await waitFor(() => expect(h.writes.some((write) => write.method === 'DELETE')).toBe(true));
  });
});

describe('AgentLightbox accessibility', () => {
  it('has no violations on Configure', async () => {
    renderLightbox({ agent: AGENT, tab: 'configure' });
    await screen.findByLabelText('Name');

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });

  it('has no violations on the template picker', async () => {
    renderLightbox();
    await screen.findByText('Start from');

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
