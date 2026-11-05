import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Project } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { axeViolations, describeViolations } from '@/test/axe';
import { ProjectScopeSelect } from './ProjectScopeSelect';

/**
 * The shared project scope picker.
 *
 * One control in sixteen headers, so its contract is pinned here rather than sixteen times: the
 * options are the real projects, choosing one writes the Studio-wide store, a scope naming a deleted
 * project falls back to All projects, and with no projects at all it renders nothing (a control
 * whose only option is "All projects" cannot act).
 */

const project = (id: string, name: string): Project => ({
  id,
  name,
  description: '',
  status: 'active',
  environment: 'local',
  members: [],
  retentionDays: 90,
  nodes: [],
  edges: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

let projects: Project[] = [project('project-internal', 'Internal'), project('project-lofiaistudio', 'LoFi AI Studio')];

installMsw(http.get('/api/projects', () => apiOk(projects)));

installMemoryStorage();

function renderSelect() {
  const client = new QueryClient({ defaultOptions: queryDefaults });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<ProjectScopeSelect id="test-scope" />, { wrapper });
}

beforeEach(() => {
  projects = [project('project-internal', 'Internal'), project('project-lofiaistudio', 'LoFi AI Studio')];
  useProjectScopeStore.setState({ scopeId: '' });
});

describe('ProjectScopeSelect', () => {
  it('offers All projects plus every real project', async () => {
    renderSelect();

    const select = await screen.findByLabelText('Project scope');
    await waitFor(() => expect(screen.getByRole('option', { name: 'LoFi AI Studio' })).toBeTruthy());

    expect(select).toHaveProperty('value', '');
    expect(screen.getByRole('option', { name: 'All projects' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Internal' })).toBeTruthy();
  });

  it('writes the Studio-wide scope, not a panel-local one', async () => {
    renderSelect();

    const select = await screen.findByLabelText('Project scope');
    await waitFor(() => expect(screen.getByRole('option', { name: 'LoFi AI Studio' })).toBeTruthy());
    fireEvent.change(select, { target: { value: 'project-lofiaistudio' } });

    expect(useProjectScopeStore.getState().scopeId).toBe('project-lofiaistudio');
    expect(select).toHaveProperty('value', 'project-lofiaistudio');
  });

  it('falls back to All projects when the stored scope names a deleted project', async () => {
    useProjectScopeStore.setState({ scopeId: 'project-gone' });
    renderSelect();

    const select = await screen.findByLabelText('Project scope');
    await waitFor(() => expect(screen.getByRole('option', { name: 'Internal' })).toBeTruthy());

    // The panel filters by All projects rather than rendering an empty page whose cause is invisible.
    expect(select).toHaveProperty('value', '');
  });

  it('renders nothing when the Studio has no projects', async () => {
    projects = [];
    const { container } = renderSelect();

    // A picker whose only option is "All projects" could not act, so the control is absent.
    await waitFor(() => expect(container.innerHTML).toBe(''));
    expect(screen.queryByLabelText('Project scope')).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderSelect();
    await waitFor(() => expect(screen.getByRole('option', { name: 'Internal' })).toBeTruthy());

    expect(describeViolations(await axeViolations(container))).toBe('');
  });
});
