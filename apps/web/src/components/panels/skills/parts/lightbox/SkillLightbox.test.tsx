import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Skill } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { useCollection } from '@/lib/queries/collections';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { SkillLightbox } from './SkillLightbox';

installMemoryStorage();

/**
 * Harness for the skill editor.
 *
 * The shell owns three rules — a guarded close, `Ctrl+S`, and "a new skill is not a record yet" —
 * so those are what these tests pin. The wire is MSW; the drawer, the toast sink and the confirm
 * dialog are stubbed, because the assertions are about what the editor asks for.
 */
const h = vi.hoisted(() => ({
  pushToast: vi.fn(),
  openDrawer: vi.fn(),
  closeDrawer: vi.fn(),
  confirm: vi.fn(async () => true),
  writes: [] as Array<{ method: string; url: string; body: unknown }>,
}));

vi.mock('@/stores/orchestrationStore', () => {
  const store = {
    pushToast: h.pushToast,
    openDrawer: h.openDrawer,
    drawerKind: 'skill' as string | null,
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
  useAppDialog: () => ({ dialog: null, info: vi.fn(), prompt: vi.fn(), confirm: h.confirm }),
}));

const NOW = new Date().toISOString();

const SKILL: Skill = {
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
  configSchema: { type: 'object', properties: { domain: { type: 'string', description: 'Domain to check' } } },
  createdAt: NOW,
  updatedAt: NOW,
};

/** The stored rows, so a save is visible to the list the editor reads its `skill` prop from. */
let stored: Skill = SKILL;

installMsw(
  http.get('/api/skills', () => apiOk([stored])),
  http.get('/api/skillRuns', () => apiOk([])),
  http.get('/api/skillVersions', () => apiOk([])),
  http.get('/api/agents', () => apiOk([])),
  http.get('/api/workflows', () => apiOk([{ id: 'w1', name: 'Nested' }])),
  http.get('/api/runtimes', () => apiOk([{ type: 'comfyui', connected: true, endpoint: '', models: [] }])),
  http.put('/api/skills/:id', async ({ request, params }) => {
    const body = (await request.json()) as Record<string, unknown>;
    h.writes.push({ method: 'PUT', url: `/api/skills/${String(params.id)}`, body });
    stored = { ...SKILL, id: String(params.id), ...body } as Skill;
    return apiOk(stored);
  }),
  http.post('/api/skills', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    return apiOk({ ...SKILL, id: 'created', ...body }, 201);
  }),
);

/**
 * The tab is owned by the caller (that is the contract `QuickDrawer` implements), so the harness
 * holds it in state — a spy that never re-renders would leave the editor on the tab it started on.
 */
function renderLightbox(props: Partial<Parameters<typeof SkillLightbox>[0]> = {}) {
  const onClose = vi.fn();
  const onTabChange = vi.fn();
  const client = new QueryClient({ defaultOptions: queryDefaults });
  // Seed the list the harness reads, so the editor sees its row on the *first* render — otherwise
  // it would open on the "new skill" picker and re-mount into the form a tick later.
  if (props.skill) client.setQueryData(['collection', 'skills'], [stored]);

  function Harness() {
    const [tab, setTab] = useState<Parameters<typeof SkillLightbox>[0]['tab']>(props.tab ?? 'overview');
    // Read the row from the collection, the way `QuickDrawer` does, so a save is visible to the
    // editor: the prop it compares its draft against is the stored row, not a frozen fixture.
    const { data: skills = [] } = useCollection('skills');
    const skill = props.skill ? skills.find((candidate) => candidate.id === props.skill?.id) : undefined;

    return (
      <SkillLightbox
        {...props}
        skill={skill}
        tab={tab}
        onTabChange={(next) => {
          onTabChange(next);
          setTab(next);
        }}
        onClose={onClose}
      />
    );
  }

  const view = render(
    <QueryClientProvider client={client}>
      {/* The editor's actions hook navigates (Open Servers), so it needs a router. */}
      <MemoryRouter initialEntries={['/skills']}>
        <Harness />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, onClose, onTabChange };
}

beforeEach(() => {
  h.pushToast.mockReset();
  h.openDrawer.mockReset();
  h.confirm.mockClear();
  h.confirm.mockResolvedValue(true);
  h.writes = [];
  stored = SKILL;
});

describe('SkillLightbox', () => {
  it('opens a new skill on the four starting points, not on a form', () => {
    renderLightbox();

    expect(screen.getByText('Describe it')).toBeTruthy();
    expect(screen.getByText('From an HTTP endpoint')).toBeTruthy();
    expect(screen.getByText('From a ComfyUI node')).toBeTruthy();
    expect(screen.getByText('Blank skill')).toBeTruthy();
  });

  it('lands on the Definition tab once a starting point is picked', () => {
    const { onTabChange } = renderLightbox();

    fireEvent.click(screen.getByText('From an HTTP endpoint'));

    expect(onTabChange).toHaveBeenCalledWith('definition');
    expect(screen.getByLabelText('Name')).toBeTruthy();
    // The HTTP template arrives with a template endpoint and its input already declared.
    expect((screen.getByLabelText('Endpoint') as HTMLInputElement).value).toContain('{id}');
  });

  it('marks the draft dirty as soon as it differs from the stored skill', async () => {
    renderLightbox({ skill: SKILL, tab: 'definition' });

    expect(screen.queryByText('● Unsaved changes')).toBeNull();

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Reworded.' } });

    await waitFor(() => expect(screen.getByText('● Unsaved changes')).toBeTruthy());
  });

  it('saves the draft as a merge patch', async () => {
    renderLightbox({ skill: SKILL, tab: 'definition' });

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Reworded.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(h.writes).toHaveLength(1));
    expect(h.writes[0]).toMatchObject({ method: 'PUT', url: '/api/skills/s1' });
    expect(h.writes[0]!.body).toMatchObject({ description: 'Reworded.', endpoint: 'https://api.test/{domain}' });
    // The retired counters are never written back, whatever the row still carries.
    const body = h.writes[0]!.body as Record<string, unknown>;
    expect('usedBy' in body).toBe(false);
    expect('runs7d' in body).toBe(false);
    // The shared CRUD helper reports the save; nothing else did.
    expect(h.pushToast.mock.calls.map((call) => call[0])).toEqual(['Saved changes']);
  });

  it('asks before throwing unsaved work away', async () => {
    const { onClose } = renderLightbox({ skill: SKILL, tab: 'definition' });

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Reworded.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(h.confirm).toHaveBeenCalled());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('closes without a prompt when there is nothing to lose', async () => {
    const { onClose } = renderLightbox({ skill: SKILL, tab: 'definition' });

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.confirm).not.toHaveBeenCalled();
  });

  it('refuses to save a skill that could not run, and enables the button once it could', async () => {
    renderLightbox();

    fireEvent.click(screen.getByText('Blank skill'));

    // A blank draft has no name, which is the first rule the validator checks — said twice, as the
    // field's hint and as the reason the save is refused.
    expect(screen.getAllByText('Give the skill a name.').length).toBeGreaterThan(1);
    expect((screen.getByRole('button', { name: 'Create skill' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'custom.thing' } });
    fireEvent.change(screen.getByLabelText('Endpoint'), { target: { value: 'https://api.test/x' } });

    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Create skill' }) as HTMLButtonElement).disabled).toBe(false),
    );
  });
});
