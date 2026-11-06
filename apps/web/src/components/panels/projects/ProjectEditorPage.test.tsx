import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { Project, RuntimeStatus } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { axeViolations, describeViolations } from '@/test/axe';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { ProjectEditorPage } from './ProjectEditorPage';

/**
 * The canvas renders ReactFlow, which needs layout APIs jsdom does not provide
 * (`ResizeObserver`, real box sizes). Its wiring is covered by the hook and part
 * suites; here it is stubbed so this file can focus on the page's toolbar, save,
 * health popover and not-found state — the split `WorkflowsPanel.test.tsx` uses.
 * The stub still renders `children`, so the overlays the page positions over the
 * stage (the health popover) are exercised.
 */
vi.mock('./parts/editor/ProjectCanvas', () => ({
  ProjectCanvas: ({ children }: { children?: ReactNode }) => <div data-testid="canvas-stub">{children}</div>,
}));

const PROJECT: Project = {
  id: 'project-1',
  name: 'AI Clips',
  description: 'Short-form content.',
  status: 'active',
  environment: 'local',
  members: [],
  retentionDays: 90,
  nodes: [
    { id: 'n1', type: 'environment.dev', label: 'Dev', x: 0, y: 0, config: {} },
    { id: 'n2', type: 'service', label: 'Service', x: 300, y: 0, config: {} },
  ],
  edges: [{ id: 'e1', from: 'n1', to: 'n2' }],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const RUNTIMES: RuntimeStatus[] = [
  { type: 'ollama', connected: true, endpoint: 'http://localhost:11434', models: [] },
  { type: 'comfyui', connected: false, endpoint: 'http://localhost:8188', models: [] },
];

const writes: { method: string; url: string; body: unknown }[] = [];

installMsw(
  http.get('/api/projects', () => apiOk([PROJECT])),
  http.put('/api/projects/:id', async ({ request, params }) => {
    writes.push({ method: 'PUT', url: `/api/projects/${String(params.id)}`, body: await request.json() });
    return apiOk(PROJECT);
  }),
  http.get('/api/agents', () => apiOk([])),
  http.get('/api/workflows', () => apiOk([])),
  http.get('/api/runtimes', () => apiOk(RUNTIMES)),
  http.get('/api/projects/:id/status', () =>
    apiOk({
      projectId: 'project-1',
      checkedAt: '2026-11-05T10:00:00.000Z',
      nodes: [
        { nodeId: 'n1', type: 'repo', label: 'Dev', state: 'ok', measured: true, detail: 'main, clean' },
        { nodeId: 'n2', type: 'service', label: 'Service', state: 'declared', measured: false, detail: 'Declared.' },
      ],
    }),
  ),
);

function renderPage(initialPath = '/projects/project-1') {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/projects/:projectId" element={<ProjectEditorPage />} />
        </Routes>
      </MemoryRouter>
    </Wrapper>,
  );
}

beforeEach(() => {
  writes.length = 0;
  useOrchestrationStore.setState({ toasts: [] });
});

describe('ProjectEditorPage', () => {
  it('opens the project named in the URL', async () => {
    renderPage();

    expect(await screen.findByLabelText('Project name')).toHaveProperty('value', 'AI Clips');
    expect(screen.getByText('active')).toBeTruthy();
    expect(screen.getByTestId('canvas-stub')).toBeTruthy();
  });

  it('reports what the reading covers, and says there is no checkout to read', async () => {
    renderPage();

    // `1 of 2 measured · 1 declared` is the sentence that stops a canvas of boxes reading as a canvas of
    // green: it names how much of the graph anything actually checked.
    const bar = await screen.findByTestId('project-run-bar');
    await waitFor(() => expect(bar.textContent).toContain('of 2 nodes measured'));
    expect(bar.textContent).toContain('1 declared');
    expect(bar.textContent).toContain('No checkout to read');
  });

  it('shows a not-found state for an unknown id', async () => {
    renderPage('/projects/missing');

    expect(await screen.findByText('Project not found')).toBeTruthy();
    expect(screen.queryByTestId('canvas-stub')).toBeNull();
  });

  it('reports the real runtime counts in the health button', async () => {
    renderPage();

    expect(await screen.findByText('1/2 services up')).toBeTruthy();
  });

  it('opens the health popover with the runtimes the server reported', async () => {
    renderPage();

    fireEvent.click(await screen.findByText('1/2 services up'));

    const popover = await screen.findByTestId('editor-health');
    expect(within(popover).getByText('Ollama (LLM)')).toBeTruthy();
    expect(within(popover).getByText('ComfyUI (Image)')).toBeTruthy();
    expect(within(popover).getByText('1 connected · 0 models')).toBeTruthy();
  });

  it('renames the project on blur', async () => {
    renderPage();
    const input = await screen.findByLabelText('Project name');

    fireEvent.change(input, { target: { value: 'Renamed' } });
    fireEvent.blur(input);

    await waitFor(() =>
      expect(writes).toContainEqual({ method: 'PUT', url: '/api/projects/project-1', body: { name: 'Renamed' } }),
    );
  });

  it('saves the canvas graph back to the project', async () => {
    renderPage();
    await screen.findByLabelText('Project name');

    fireEvent.click(screen.getByRole('button', { name: /Save/ }));

    await waitFor(() => expect(writes.some((write) => write.method === 'PUT')).toBe(true));
    const saved = writes.find((write) => write.method === 'PUT');
    expect(saved?.body).toMatchObject({
      nodes: [
        { id: 'n1', type: 'environment.dev', label: 'Dev', x: 0, y: 0, config: {} },
        { id: 'n2', type: 'service', label: 'Service', x: 300, y: 0, config: {} },
      ],
      edges: [{ id: 'e1', from: 'n1', to: 'n2' }],
    });
  });

  it('has no accessibility violations', async () => {
    renderPage();
    await screen.findByLabelText('Project name');

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
