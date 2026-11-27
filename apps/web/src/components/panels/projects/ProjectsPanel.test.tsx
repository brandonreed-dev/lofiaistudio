import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { Project } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { axeViolations, describeViolations } from '@/test/axe';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useProjectsStore } from '@/stores/projectsStore';
import { ProjectsPanel } from './ProjectsPanel';

// The store reads persisted state at creation time, so the in-memory storage has
// to be installed before any store module is imported for real.
installMemoryStorage();

function makeProject(overrides: Partial<Project> & { id: string }): Project {
  return {
    name: 'Project',
    description: 'A project',
    status: 'active',
    environment: 'local',
    members: [],
    retentionDays: 90,
    nodes: [],
    edges: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const PROJECTS: Project[] = [
  makeProject({
    id: 'p1',
    name: 'AI Clips',
    description: 'Short-form content powered by local models.',
    environment: 'local',
    nodes: [
      { id: 'n1', type: 'environment.dev', label: 'Dev', x: 0, y: 0, config: {} },
      { id: 'n2', type: 'service', label: 'Service', x: 300, y: 0, config: {} },
    ],
    edges: [{ id: 'e1', from: 'n1', to: 'n2' }],
  }),
  makeProject({
    id: 'p2',
    name: 'Internal',
    description: 'Workspace automation.',
    status: 'paused',
    environment: 'staging',
  }),
  makeProject({
    id: 'p3',
    name: 'Archive me',
    description: 'Old work.',
    status: 'archived',
    environment: 'production',
  }),
];

/** Records what the panel writes, so a test can assert the wire payload. */
const writes: { method: string; url: string; body: unknown }[] = [];

installMsw(
  http.get('/api/projects', () => apiOk(PROJECTS)),
  http.post('/api/projects', async ({ request }) => {
    writes.push({ method: 'POST', url: '/api/projects', body: await request.json() });
    return apiOk(makeProject({ id: 'created' }), 201);
  }),
  http.put('/api/projects/:id', async ({ request, params }) => {
    writes.push({ method: 'PUT', url: `/api/projects/${String(params.id)}`, body: await request.json() });
    return apiOk(makeProject({ id: String(params.id) }));
  }),
  http.delete('/api/projects/:id', ({ params }) => {
    writes.push({ method: 'DELETE', url: `/api/projects/${String(params.id)}`, body: null });
    return apiOk(true);
  }),
);

function EditorStub() {
  const { projectId } = useParams<{ projectId: string }>();
  return <div>EDITOR:{projectId}</div>;
}

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={['/projects']}>
        <Routes>
          <Route path="/projects" element={<ProjectsPanel />} />
          <Route path="/projects/:projectId" element={<EditorStub />} />
        </Routes>
      </MemoryRouter>
    </Wrapper>,
  );
}

beforeEach(() => {
  localStorage.clear();
  writes.length = 0;
  useProjectsStore.setState({
    view: 'grid',
    statusFilter: 'all',
    envFilter: 'all',
    query: '',
    selectedIds: [],
  });
  useOrchestrationStore.setState({ drawerKind: null, drawerEntityId: null, toasts: [] });
});

describe('ProjectsPanel', () => {
  it('lists the projects with counts taken from the collection, not the mock', async () => {
    renderPanel();

    await screen.findByText('AI Clips');
    expect(screen.getByRole('button', { name: /^All 3$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Active 1$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Paused 1$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Archived 1$/ })).toBeTruthy();
  });

  it('shows the card chips and the empty-canvas preview for a graphless project', async () => {
    renderPanel();

    await screen.findByText('AI Clips');
    expect(screen.getByText('2 nodes')).toBeTruthy();
    expect(screen.getByText('1 env')).toBeTruthy();
    // Members are zero on every fixture, so assert the chip is rendered, not its count.
    expect(screen.getAllByText('0 members')).toHaveLength(3);
    // Two of the three projects have no nodes.
    expect(screen.getAllByText('Empty canvas')).toHaveLength(2);
  });

  it('filters by status chip', async () => {
    renderPanel();
    await screen.findByText('AI Clips');

    fireEvent.click(screen.getByRole('button', { name: /^Paused 1$/ }));

    await waitFor(() => expect(screen.queryByText('AI Clips')).toBeNull());
    expect(screen.getByText('Internal')).toBeTruthy();
    expect(screen.queryByText('Archive me')).toBeNull();
  });

  it('filters by search text', async () => {
    renderPanel();
    await screen.findByText('AI Clips');

    fireEvent.change(screen.getByLabelText('Search projects'), { target: { value: 'automation' } });

    await waitFor(() => expect(screen.queryByText('AI Clips')).toBeNull());
    expect(screen.getByText('Internal')).toBeTruthy();
  });

  it('filters by environment', async () => {
    renderPanel();
    await screen.findByText('AI Clips');

    fireEvent.change(screen.getByLabelText('Filter by environment'), { target: { value: 'production' } });

    await waitFor(() => expect(screen.queryByText('AI Clips')).toBeNull());
    expect(screen.getByText('Archive me')).toBeTruthy();
  });

  it('shows the filtered empty state when nothing matches', async () => {
    renderPanel();
    await screen.findByText('AI Clips');

    fireEvent.change(screen.getByLabelText('Search projects'), { target: { value: 'zzzz' } });

    await waitFor(() => expect(screen.getByText('No projects match')).toBeTruthy());
    expect(screen.queryByText('No projects yet')).toBeNull();
  });

  it('switches to the list layout and remembers it', async () => {
    renderPanel();
    await screen.findByText('AI Clips');

    fireEvent.click(screen.getByRole('button', { name: 'List view' }));

    expect(useProjectsStore.getState().view).toBe('list');
    expect(JSON.parse(localStorage.getItem('localai-projects-view')!)).toEqual({ view: 'list' });
    // The list layout drops the thumbnail.
    expect(screen.queryByText('Empty canvas')).toBeNull();
  });

  it('archives a project from its card', async () => {
    renderPanel();
    await screen.findByText('AI Clips');

    fireEvent.click(screen.getByRole('button', { name: 'Archive AI Clips' }));

    await waitFor(() =>
      expect(writes).toContainEqual({ method: 'PUT', url: '/api/projects/p1', body: { status: 'archived' } }),
    );
  });

  it('duplicates a project through the collection API', async () => {
    renderPanel();
    await screen.findByText('AI Clips');

    fireEvent.click(screen.getAllByRole('button', { name: 'Duplicate' })[0]!);

    await waitFor(() => expect(writes.some((write) => write.method === 'POST')).toBe(true));
    const created = writes.find((write) => write.method === 'POST');
    expect(created?.body).toMatchObject({ name: 'AI Clips (copy)', status: 'active' });
  });

  it('bulk-archives the selected projects and clears the selection', async () => {
    renderPanel();
    await screen.findByText('AI Clips');

    fireEvent.click(screen.getByLabelText('Select AI Clips'));
    fireEvent.click(screen.getByLabelText('Select Internal'));

    const bar = await screen.findByRole('toolbar', { name: 'Bulk actions' });
    expect(bar.textContent).toContain('2 selected');

    fireEvent.click(within(bar).getByRole('button', { name: 'Archive' }));

    await waitFor(() => expect(writes.filter((write) => write.method === 'PUT')).toHaveLength(2));
    await waitFor(() => expect(useProjectsStore.getState().selectedIds).toEqual([]));
  });

  it('opens a project in its own route', async () => {
    renderPanel();
    await screen.findByText('AI Clips');

    fireEvent.click(screen.getAllByRole('button', { name: 'Open editor' })[0]!);

    await screen.findByText('EDITOR:p1');
  });

  it('creates a project through its own modal, with the chosen accent', async () => {
    renderPanel();
    await screen.findByText('AI Clips');

    fireEvent.click(screen.getByRole('button', { name: /New project/ }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'New one' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'A fresh project' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));

    await waitFor(() =>
      expect(writes).toContainEqual({
        method: 'POST',
        url: '/api/projects',
        body: expect.objectContaining({ name: 'New one', description: 'A fresh project', color: '#7c5cff' }),
      }),
    );
  });

  it('has no accessibility violations', async () => {
    renderPanel();
    await screen.findByText('AI Clips');

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
