import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { useWorkflowsStore } from '@/stores/workflowsStore';
import { axeViolations, describeViolations } from '@/test/axe';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { WorkflowsPanel } from './WorkflowsPanel';

// The stores read persisted state at creation time, so the in-memory storage has
// to be installed before any store module is imported for real.
installMemoryStorage();

/**
 * The editor renders ReactFlow, which needs layout APIs jsdom does not provide
 * (`ResizeObserver`, real box sizes). Its wiring is covered by the editor's own
 * suites; here the tab is stubbed so this file can focus on the panel's header,
 * tabs, card grid and store behaviour — the split `ChatPanel.test.tsx` uses.
 */
vi.mock('./parts/editor/WorkflowEditorTab', () => ({
  WorkflowEditorTab: ({ workflow }: { workflow: Workflow }) => <div>EDITOR_STUB:{workflow.name}</div>,
}));

const WORKFLOWS: Workflow[] = [
  {
    id: 'wf-1',
    name: 'Runtime Health Check',
    description: 'Pings the local runtime and notifies when it is down.',
    project: 'General',
    category: 'General',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    nodes: [
      { id: 'n1', type: 'trigger.manual', label: 'Manual trigger', x: 40, y: 150, config: {} },
      { id: 'n2', type: 'skill', label: 'Check Ollama health', x: 300, y: 150, config: {} },
    ],
    edges: [{ id: 'e1', from: 'n1', to: 'n2' }],
  },
  {
    id: 'wf-2',
    name: 'Daily inbox digest',
    description: 'Summarises the inbox every morning.',
    project: 'Inbox',
    category: 'Email',
    enabled: false,
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    nodes: [{ id: 'n1', type: 'trigger.schedule', label: 'Schedule', x: 40, y: 80, config: {} }],
    edges: [],
  },
];

const creates: Record<string, unknown>[] = [];

const RUNS: WorkflowRun[] = [
  {
    id: 'run-1',
    workflowId: 'wf-1',
    workflowName: 'Runtime Health Check',
    status: 'completed',
    trigger: 'manual',
    startedAt: '2026-01-05T10:00:00.000Z',
    completedAt: '2026-01-05T10:00:01.800Z',
    output: { n2: { ok: true, models: 12 } },
  },
];

installMsw(
  http.get('/api/workflows', () => apiOk(WORKFLOWS)),
  http.get('/api/skills', () => apiOk([])),
  http.get('/api/agents', () => apiOk([])),
  // The scope picker's options. Both fixtures below name a project that is not a row ("General",
  // "Inbox"), so they resolve to Internal — which is what the scope test relies on.
  http.get('/api/projects', () =>
    apiOk([
      { id: 'project-internal', name: 'Internal', description: '', status: 'active' },
      { id: 'project-lofiaistudio', name: 'LoFi AI Studio', description: '', status: 'active' },
    ]),
  ),
  http.get('/api/workflow-runs', () => apiOk(RUNS)),
  // The import path writes a workflow; without this handler the request would be an
  // unhandled error and the "imported" assertion below would pass for the wrong reason.
  http.post('/api/workflows', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    creates.push(body);
    return apiOk({ id: 'wf-imported', ...body });
  }),
  http.post('/api/skills', async ({ request }) => apiOk({ id: 'skill-imported', ...(await request.json()) })),
);

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<WorkflowsPanel />, { wrapper: Wrapper });
}

beforeEach(() => {
  localStorage.clear();
  creates.length = 0;
  useWorkflowsStore.setState({
    tab: 'editor',
    selectedWorkflowId: null,
    view: 'grid',
    categoryFilter: 'All categories',
  });
  useOrchestrationStore.setState({ drawerKind: null, drawerEntityId: null, toasts: [] });
  useProjectScopeStore.setState({ scopeId: '' });
});

describe('WorkflowsPanel — a workflow handed over by the Code panel', () => {
  it('imports the pending JSON, selects it and clears the request', async () => {
    renderPanel();

    useWorkflowsStore.getState().requestImport({
      name: 'workflow-512.json',
      text: JSON.stringify({ name: 'From the Code panel', nodes: [], edges: [] }),
    });

    await waitFor(() => expect(useWorkflowsStore.getState().pendingImport).toBeNull());
    // The panel lands on the editor, which is where an imported workflow can be seen —
    // and the toast proves the import ran, rather than being reported as a failure.
    expect(useWorkflowsStore.getState().tab).toBe('editor');
    expect(useOrchestrationStore.getState().toasts.at(-1)?.message).toBe('Imported workflow: From the Code panel');
  });

  it('reports a payload it cannot use instead of failing silently', async () => {
    renderPanel();

    useWorkflowsStore.getState().requestImport({ name: 'notes.json', text: 'not json at all' });

    await waitFor(() => expect(useWorkflowsStore.getState().pendingImport).toBeNull());
    expect(useOrchestrationStore.getState().toasts.at(-1)?.message).toContain('Could not parse notes.json');
  });
});

describe('WorkflowsPanel', () => {
  it('renders the heading and every tab', () => {
    renderPanel();

    expect(screen.getByRole('heading', { name: 'Workflows' })).toBeTruthy();
    for (const label of ['All workflows', 'Editor', 'Categories', 'History', 'Triggers', 'Versions']) {
      expect(screen.getByRole('button', { name: new RegExp(label) })).toBeTruthy();
    }
  });

  it('offers no Marketplace tab, because there is no registry behind one', () => {
    renderPanel();

    // The tab this replaced listed a single hard-coded workflow as "1 available" and
    // installed it client-side. A marketplace without a registry is the fixture-as-feature
    // shape the Skills panel already removed (roadmap: community features).
    expect(screen.queryByRole('button', { name: /Marketplace/i })).toBeNull();
  });

  it('shows live counts rather than the mock’s placeholder numbers', async () => {
    renderPanel();

    await waitFor(
      () => {
        expect(within(screen.getByRole('button', { name: /All workflows/ })).getByText('2')).toBeTruthy();
      },
      { timeout: 4000 },
    );
    expect(within(screen.getByRole('button', { name: /History/ })).getByText('1')).toBeTruthy();
  });

  it('opens on the editor for the first workflow when nothing is selected', async () => {
    renderPanel();

    await waitFor(() => expect(screen.getByText('EDITOR_STUB:Runtime Health Check')).toBeTruthy());
  });

  it('opens the workflow recorded in the store', async () => {
    useWorkflowsStore.setState({ selectedWorkflowId: 'wf-2' });
    renderPanel();

    await waitFor(() => expect(screen.getByText('EDITOR_STUB:Daily inbox digest')).toBeTruthy());
  });

  it('lists the workflows as cards with their state and last run', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /All workflows/ }));

    await screen.findByText('Runtime Health Check');
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText('Off')).toBeTruthy();
    expect(screen.getByText(/2 nodes · General · last run success/)).toBeTruthy();
    expect(screen.getByText(/never run/)).toBeTruthy();
  });

  it('opens a card in the editor and remembers it', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /All workflows/ }));

    fireEvent.click(await screen.findByRole('button', { name: 'Daily inbox digest' }));

    await waitFor(() => expect(screen.getByText('EDITOR_STUB:Daily inbox digest')).toBeTruthy());
    expect(useWorkflowsStore.getState().selectedWorkflowId).toBe('wf-2');
    expect(useWorkflowsStore.getState().tab).toBe('editor');
  });

  it('filters the cards by category', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /All workflows/ }));
    await screen.findByText('Daily inbox digest');

    fireEvent.change(screen.getByLabelText('Filter by category'), { target: { value: 'Email' } });

    await waitFor(() => expect(screen.queryByText('Runtime Health Check')).toBeNull());
    expect(screen.getByText('Daily inbox digest')).toBeTruthy();
  });

  it('jumps from a category tile to the filtered list', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Categories' }));

    fireEvent.click(await screen.findByText('Email'));

    await waitFor(() => expect(useWorkflowsStore.getState().tab).toBe('all'));
    expect(useWorkflowsStore.getState().categoryFilter).toBe('Email');
  });

  it('persists the open tab and workflow so the panel reopens where it was left', () => {
    useWorkflowsStore.getState().openWorkflow('wf-2');

    const stored = JSON.parse(localStorage.getItem('localai-workflows-view') ?? '{}');
    expect(stored).toEqual({ tab: 'editor', selectedWorkflowId: 'wf-2', view: 'grid' });
  });

  it('starts a new workflow through its own modal', async () => {
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /New workflow/ }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Nightly digest' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Runs after midnight' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create workflow' }));

    await waitFor(() =>
      expect(creates).toContainEqual(
        expect.objectContaining({
          name: 'Nightly digest',
          description: 'Runs after midnight',
          category: 'General',
          enabled: true,
          nodes: [],
          edges: [],
        }),
      ),
    );
  });

  it('switches All workflows between the grid and list layouts', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /All workflows/ }));
    await screen.findByText('Runtime Health Check');

    fireEvent.click(screen.getByRole('button', { name: 'List view' }));

    expect(useWorkflowsStore.getState().view).toBe('list');
    expect(await screen.findByText(/2 nodes · General · last run success/)).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByText('EDITOR_STUB:Runtime Health Check')).toBeTruthy());

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});

describe('the Studio-wide project scope', () => {
  it('narrows the list and the editor by the project the workflows resolve to', async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByText('EDITOR_STUB:Runtime Health Check')).toBeTruthy());

    // Both fixtures name a project that is not a row, so they resolve to Internal — and the Internal
    // option is the scope that shows them.
    await waitFor(() => expect(screen.getByRole('option', { name: 'LoFi AI Studio' })).toBeTruthy());

    act(() => useProjectScopeStore.setState({ scopeId: 'project-lofiaistudio' }));

    // Nothing in that project: the editor has no workflow to show, and it says so rather than
    // editing a workflow the scope excludes.
    await waitFor(() => expect(screen.getByText(/No workflow selected/)).toBeTruthy());
    expect(screen.queryByText('EDITOR_STUB:Runtime Health Check')).toBeNull();
  });
});
