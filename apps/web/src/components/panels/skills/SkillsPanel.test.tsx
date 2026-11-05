import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Skill, SkillRun } from '@lofiaistudio/shared';
import { apiOk, http, installMsw, server } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useSkillsStore } from '@/stores/skillsStore';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { SkillsPanel } from './SkillsPanel';

installMemoryStorage();

/**
 * Harness for the Skills panel.
 *
 * The wire is MSW, so the real `api()` client and the real query cache run. The drawer and the
 * toast sink are stubbed, because the assertions are about *what the panel asks for* and about the
 * figures it derives from the rows it was given.
 */
const h = vi.hoisted(() => ({
  pushToast: vi.fn(),
  openDrawer: vi.fn(),
  closeDrawer: vi.fn(),
}));

vi.mock('@/stores/orchestrationStore', () => {
  const store = {
    pushToast: h.pushToast,
    openDrawer: h.openDrawer,
    drawerKind: null as string | null,
    closeDrawer: h.closeDrawer,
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
  useAppDialog: () => ({ dialog: null, info: vi.fn(), prompt: vi.fn(), confirm: vi.fn(async () => true) }),
}));

const NOW = new Date().toISOString();

const SKILLS: Skill[] = [
  {
    id: 's1',
    name: 'domain.check_availability',
    category: 'Domain',
    description: 'Track domain availability.',
    cost: 'Free',
    enabled: true,
    executionType: 'http',
    endpoint: 'https://api.test/{domain}',
    method: 'GET',
    runInputDefaults: { domain: 'example.com' },
    source: 'seed',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 's2',
    name: 'custom.never_ran',
    category: 'Custom',
    description: 'Written by hand, never called.',
    cost: 'Free',
    enabled: true,
    executionType: 'internal',
    source: 'user',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 's3',
    name: 'comfyui.KSampler',
    category: 'ComfyUI',
    description: 'Imported node class.',
    cost: 'Free',
    enabled: true,
    executionType: 'internal',
    requires: 'comfyui',
    source: 'comfyui',
    createdAt: NOW,
    updatedAt: NOW,
  },
];

const RUNS: SkillRun[] = [
  {
    id: 'r1',
    skillId: 's1',
    skillName: 'domain.check_availability',
    trigger: 'workflow',
    status: 'completed',
    startedAt: NOW,
    durationMs: 400,
    httpStatus: 200,
  },
  {
    id: 'r2',
    skillId: 's1',
    skillName: 'domain.check_availability',
    trigger: 'agent',
    status: 'failed',
    startedAt: NOW,
    durationMs: 200,
    error: 'HTTP 503',
  },
];

installMsw(
  http.get('/api/skills', () => apiOk(SKILLS)),
  // The scope picker's options; the fixtures carry no project, so they resolve to Internal — the
  // scope that shows them.
  http.get('/api/projects', () =>
    apiOk([
      { id: 'project-internal', name: 'Internal', description: '', status: 'active' },
      { id: 'project-lofiaistudio', name: 'LoFi AI Studio', description: '', status: 'active' },
    ]),
  ),
  http.get('/api/skillRuns', () => apiOk(RUNS)),
  http.get('/api/skillVersions', () => apiOk([])),
  http.get('/api/agents', () => apiOk([{ id: 'a1', name: 'JAYNE', skillIds: ['s1'] }])),
  http.get('/api/workflows', () => apiOk([{ id: 'w1', name: 'Node-less' }])),
  http.get('/api/runtimes', () => apiOk([{ type: 'comfyui', connected: false, endpoint: '', models: [] }])),
);

function renderPanel() {
  const client = new QueryClient({ defaultOptions: queryDefaults });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/skills']}>
        <SkillsPanel />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The panel is ready once its table has painted. */
async function renderReady() {
  const view = renderPanel();
  await screen.findByRole('table');
  return view;
}

/** The table, so an assertion about a row cannot accidentally match the most-used card. */
function table() {
  return within(screen.getByRole('table'));
}

beforeEach(() => {
  h.pushToast.mockReset();
  h.openDrawer.mockReset();
  useProjectScopeStore.setState({ scopeId: '' });
  useSkillsStore.setState({
    view: 'table',
    tab: 'installed',
    search: '',
    category: '',
    execution: '',
    status: 'all',
    starredOnly: false,
    sort: 'name',
    selection: [],
  });
});

describe('SkillsPanel', () => {
  it('lists every installed skill, with the real installed count', async () => {
    await renderReady();

    expect(table().getByText('custom.never_ran')).toBeTruthy();
    expect(table().getByText('comfyui.KSampler')).toBeTruthy();
    expect(screen.getByText('Installed').textContent).toContain('3');
  });

  it('shows the measured figures, and a dash where nothing was measured', async () => {
    await renderReady();

    // Two recorded runs, one of each outcome.
    expect(screen.getByText('50.0%')).toBeTruthy();
    // 300ms, averaged over the two runs that measured a duration.
    expect(table().getByText('300ms')).toBeTruthy();
    // The skill that never ran shows no rate rather than 0%.
    expect(table().getByText('custom.never_ran').closest('tr')!.textContent).toContain('—');
  });

  it('counts only real references in the "Used by" column', async () => {
    await renderReady();

    // One agent lists it and no workflow references it — the retired `usedBy` counter was written
    // as `Math.max(usedBy, 1)` by the workflow runner, so it could not answer this question.
    const row = table().getByText('domain.check_availability').closest('tr')!;
    expect(row.querySelector('[title="agents: JAYNE"]')).toBeTruthy();
  });

  it('marks a skill unavailable when its declared runtime is offline', async () => {
    await renderReady();

    expect(table().getByText('comfyui.KSampler').closest('tr')!.textContent).toContain('Needs comfyui');
    expect(screen.getByText('Unavailable now')).toBeTruthy();
  });

  it('opens the editor from the name, which is the only control on the row', async () => {
    await renderReady();

    fireEvent.click(table().getByRole('button', { name: 'domain.check_availability' }));

    expect(h.openDrawer).toHaveBeenCalledWith('skill', 's1', 'overview');
  });

  it('filters to what the Studio did not write, on the Custom tab', async () => {
    await renderReady();

    // By role, because the category filter has an `option` with the same word in it.
    fireEvent.click(screen.getByRole('button', { name: /^Custom/ }));

    await waitFor(() => expect(table().queryByText('domain.check_availability')).toBeNull());
    expect(table().getByText('custom.never_ran')).toBeTruthy();
    // A ComfyUI node class was materialised, not written by a person.
    expect(table().queryByText('comfyui.KSampler')).toBeNull();
  });

  it('offers no Marketplace tab, because there is no registry behind one', async () => {
    await renderReady();

    expect(screen.queryByText('Marketplace')).toBeNull();
  });

  it('searches, and says so when nothing matches', async () => {
    await renderReady();

    fireEvent.change(screen.getByLabelText('Search skills'), { target: { value: 'zzz' } });

    await waitFor(() => expect(screen.getByText('No skills match these filters.')).toBeTruthy());
  });

  it('renders the empty state when nothing is installed', async () => {
    // `server.use` rather than `installMsw`: that helper registers `beforeAll`, so calling it from
    // inside a test would not change this test's wire at all.
    server.use(
      http.get('/api/skills', () => apiOk([])),
      http.get('/api/skillRuns', () => apiOk([])),
      http.get('/api/skillVersions', () => apiOk([])),
      http.get('/api/agents', () => apiOk([])),
      http.get('/api/workflows', () => apiOk([])),
      http.get('/api/runtimes', () => apiOk([])),
    );

    renderPanel();

    await waitFor(() => expect(screen.getByText('No skills installed yet.')).toBeTruthy());
  });
});

describe('the Studio-wide project scope', () => {
  it('says a project has no skills rather than reporting an empty install', async () => {
    await renderReady();

    // Every fixture carries no project, so they resolve to Internal; another project sees none.
    act(() => useProjectScopeStore.setState({ scopeId: 'project-lofiaistudio' }));

    await waitFor(() => expect(screen.getByText('No skills in this project.')).toBeTruthy());
    // The distinction matters: "installed yet" would read as data loss.
    expect(screen.queryByText('No skills installed yet.')).toBeNull();
    expect(screen.getByText(/live in Internal/)).toBeTruthy();
  });
});
