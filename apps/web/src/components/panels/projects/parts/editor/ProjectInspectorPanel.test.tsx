import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import type { Project } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { axeViolations, describeViolations } from '@/test/axe';
import { useProjectEditor } from '../../hooks/useProjectEditor';
import { ProjectInspectorPanel } from './ProjectInspectorPanel';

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
    { id: 'n2', type: 'service', label: 'Service', x: 300, y: 0, config: { port: 3001 } },
  ],
  edges: [{ id: 'e1', from: 'n1', to: 'n2' }],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

installMsw(
  http.get('/api/agents', () => apiOk([])),
  http.get('/api/workflows', () => apiOk([])),
);

/**
 * The inspector is rendered against a real `useProjectEditor`, so the test
 * exercises the write-through path (rename / environment / delete) rather than a
 * hand-rolled fake that could agree with the component and be wrong.
 */
function Harness({ selectedId, onClose }: { selectedId: string; onClose: () => void }) {
  const editor = useProjectEditor({ project: PROJECT, onSave: async () => {} });
  const selectNode = editor.selectNode;

  useEffect(() => {
    selectNode(selectedId);
  }, [selectNode, selectedId]);

  return <ProjectInspectorPanel editor={editor} onClose={onClose} />;
}

function renderInspector(selectedId = 'n2', onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  render(
    <Wrapper>
      <Harness selectedId={selectedId} onClose={onClose} />
    </Wrapper>,
  );
  return { onClose };
}

describe('ProjectInspectorPanel', () => {
  it('shows the selected node identity and its connections', async () => {
    renderInspector();

    expect(await screen.findByDisplayValue('Service')).toBeTruthy();
    expect(screen.getByDisplayValue('service')).toBeTruthy();
    // n2 is the target of e1, whose source is the Dev environment node.
    expect(screen.getByText(/← Dev/)).toBeTruthy();
    expect(screen.getByText(/→ nothing/)).toBeTruthy();
  });

  it('renames the node as it is typed', async () => {
    renderInspector();
    const name = await screen.findByLabelText('Name');

    fireEvent.change(name, { target: { value: 'Renamed service' } });

    await waitFor(() => expect(screen.getByDisplayValue('Renamed service')).toBeTruthy());
  });

  it('moves a node into an environment by parenting it', async () => {
    renderInspector();

    const environment = await screen.findByLabelText('Environment');
    expect(environment).toHaveProperty('value', '');

    fireEvent.change(environment, { target: { value: 'dev' } });

    await waitFor(() => expect(screen.getByLabelText('Environment')).toHaveProperty('value', 'dev'));
  });

  it('disables an environment the graph has no node for', async () => {
    renderInspector();

    const environment = await screen.findByLabelText('Environment');
    const options = Array.from(environment.querySelectorAll('option'));

    expect(options.find((option) => option.value === 'dev')).toHaveProperty('disabled', false);
    expect(options.find((option) => option.value === 'prod')).toHaveProperty('disabled', true);
  });

  it('writes a config field through to the node', async () => {
    renderInspector();
    const notes = await screen.findByLabelText('Notes');

    fireEvent.change(notes, { target: { value: 'Owns the API' } });

    await waitFor(() => expect(screen.getByDisplayValue('Owns the API')).toBeTruthy());
  });

  it('deletes the node and closes itself', async () => {
    const { onClose } = renderInspector();

    fireEvent.click(await screen.findByRole('button', { name: 'Delete node' }));

    expect(onClose).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId('project-inspector')).toBeNull());
  });

  it('has no accessibility violations', async () => {
    renderInspector();
    await screen.findByDisplayValue('Service');

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
