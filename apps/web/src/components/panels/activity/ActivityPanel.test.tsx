import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ActivityEvent } from '@lofiaistudio/shared';
import { ActivityPanel } from './ActivityPanel';
import { useActivityStore } from '@/stores/activityStore';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { axeViolations, describeViolations } from '@/test/axe';

const h = vi.hoisted(() => ({
  activity: {
    events: [] as ActivityEvent[],
    isLoading: false,
    error: null as Error | null,
    refetch: vi.fn(),
  },
  createEntity: vi.fn(async () => ({})),
  downloadActivity: vi.fn(),
  pushToast: vi.fn(),
}));

vi.mock('@/lib/queries/orchestration', () => ({
  useActivity: () => ({
    data: h.activity.events,
    isLoading: h.activity.isLoading,
    error: h.activity.error,
    refetch: h.activity.refetch,
    dataUpdatedAt: Date.now(),
  }),
}));

vi.mock('@/lib/queries/collections', () => ({
  useCollection: (name: string) => ({
    data: name === 'projects' ? [{ id: 'p1', name: 'LoFi AI Studio' }] : [],
  }),
  createEntity: h.createEntity,
}));

vi.mock('@/lib/services/activityExport', () => ({ downloadActivity: h.downloadActivity }));

vi.mock('@/stores', () => ({
  useOrchestrationStore: (selector: (state: { pushToast: typeof h.pushToast }) => unknown) =>
    selector({ pushToast: h.pushToast }),
}));

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const EVENTS: ActivityEvent[] = [
  {
    id: 'e1',
    type: 'runtime.text.completed',
    title: 'Text generation completed',
    message: 'ollama completed a prompt with gemma4:e4b.',
    tone: 'green',
    status: 'success',
    durationMs: 840,
    modelId: 'gemma4:e4b',
    runtime: 'ollama',
    tokens: { prompt: 10, completion: 20, total: 30 },
    entityType: 'runtime',
    entityId: 'ollama',
    projectId: 'p1',
    environment: 'local',
    createdAt: minutesAgo(5),
  },
  {
    id: 'e2',
    type: 'workflow.run.failed',
    title: 'Workflow failed',
    message: 'Nightly render failed: ComfyUI offline',
    tone: 'red',
    status: 'error',
    error: 'ComfyUI offline',
    durationMs: 12_000,
    entityType: 'workflow',
    entityId: 'w1',
    trigger: 'schedule',
    createdAt: minutesAgo(10),
  },
  {
    id: 'e3',
    type: 'skills.created',
    title: 'skill created',
    message: 'Summarizer was created.',
    tone: 'green',
    status: 'success',
    entityType: 'skills',
    entityId: 's1',
    createdAt: minutesAgo(15),
  },
  {
    id: 'e4',
    type: 'system.seeded',
    title: 'Legacy event',
    message: 'Recorded before instrumentation',
    tone: 'cyan',
    entityType: 'workspace',
    createdAt: minutesAgo(20),
  },
];

const EMPTY_FILTERS = { types: [], statuses: [], models: [], entities: [], environments: [] };

function resetStore() {
  useActivityStore.setState({
    range: '24h',
    density: 'detailed',
    live: false,
    anchor: Date.now(),
    search: '',
    filters: EMPTY_FILTERS,
    preset: 'all',
    sortKey: 'time',
    sortDirection: -1,
    visibleCount: 40,
    window: null,
    selectedEventId: null,
  });
}

beforeEach(() => {
  h.activity.events = EVENTS;
  h.activity.isLoading = false;
  h.activity.error = null;
  h.createEntity.mockClear();
  h.downloadActivity.mockClear();
  h.pushToast.mockClear();
  h.activity.refetch.mockClear();
  resetStore();
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  });
});

const renderPanel = () =>
  render(
    <MemoryRouter>
      <ActivityPanel />
    </MemoryRouter>,
  );

describe('ActivityPanel', () => {
  it('renders the KPIs and the log from one window', () => {
    renderPanel();

    expect(screen.getByRole('heading', { name: 'Activity' })).not.toBeNull();
    expect(screen.getByText('Text generation completed')).not.toBeNull();
    expect(screen.getByText('Workflow failed')).not.toBeNull();
    expect(screen.getByText('66.7%')).not.toBeNull();
    expect(screen.getByText('3 of 4 report a status')).not.toBeNull();
    expect(screen.getByText('2 of 4 measured')).not.toBeNull();
  });

  it('shows the loading and error states without a loaded window', () => {
    h.activity.events = [];
    h.activity.isLoading = true;
    const { unmount } = renderPanel();
    expect(screen.getByText('Loading...')).not.toBeNull();
    unmount();

    h.activity.isLoading = false;
    h.activity.error = new Error('store unavailable');
    renderPanel();
    expect(screen.getByText('Error loading activity')).not.toBeNull();
    expect(screen.getByText('store unavailable')).not.toBeNull();
  });

  it('filters by the search box without issuing another request', () => {
    renderPanel();

    fireEvent.change(screen.getByLabelText('Search activity'), { target: { value: 'ComfyUI' } });

    expect(screen.getByText('Workflow failed')).not.toBeNull();
    expect(screen.queryByText('Text generation completed')).toBeNull();
  });

  it('filters by a facet and a preset', () => {
    renderPanel();

    const typeGroup = screen.getByRole('group', { name: 'Type' });
    fireEvent.click(within(typeGroup).getByRole('checkbox', { name: /Workflow/ }));
    expect(screen.queryByText('Text generation completed')).toBeNull();
    expect(screen.getByText('Workflow failed')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Errors only' }));
    expect(screen.getByText('Workflow failed')).not.toBeNull();
    expect(screen.queryByText('skill created')).toBeNull();
  });

  it('sorts the log from the headers', () => {
    renderPanel();

    const table = screen.getByRole('table', { name: /Activity events/i });
    const duration = within(table).getByRole('columnheader', { name: /Duration/ });
    expect(duration.getAttribute('aria-sort')).toBe('none');

    fireEvent.click(within(duration).getByRole('button', { name: /Duration/ }));
    expect(duration.getAttribute('aria-sort')).toBe('descending');
    expect(within(table).getAllByRole('row')[1]?.textContent).toContain('Workflow failed');

    fireEvent.click(within(duration).getByRole('button', { name: /Duration/ }));
    expect(duration.getAttribute('aria-sort')).toBe('ascending');
    expect(within(table).getAllByRole('row')[1]?.textContent).toContain('Text generation completed');
  });

  it('opens the drawer with the real fields and creates a task from a failure', async () => {
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /Open Workflow failed/ }));
    const drawer = screen.getByRole('dialog');

    expect(within(drawer).getByText('e2')).not.toBeNull();
    expect(within(drawer).getAllByText(/ComfyUI offline/).length).toBeGreaterThan(0);
    expect(within(drawer).getByText('schedule')).not.toBeNull();
    expect(within(drawer).getByRole('button', { name: /Open in Workflows/ })).not.toBeNull();

    fireEvent.click(within(drawer).getByRole('button', { name: /Create task/ }));
    await waitFor(() =>
      expect(h.createEntity).toHaveBeenCalledWith(
        'tasks',
        expect.objectContaining({ name: 'Investigate: Workflow failed', status: 'todo' }),
      ),
    );
  });

  it('closes the drawer with Escape and steps with j/k', () => {
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /Open Legacy event/ }));
    expect(screen.getByRole('dialog')).not.toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.keyDown(document, { key: 'j' });
    expect(screen.getByRole('dialog')).not.toBeNull();
    expect(within(screen.getByRole('dialog')).getByText('e1')).not.toBeNull();
  });

  it('exports the rows on screen', () => {
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));

    expect(h.downloadActivity).toHaveBeenCalledWith(expect.any(Array), 'csv');
    expect(h.downloadActivity.mock.calls[0]?.[0]).toHaveLength(4);
  });

  it('zooms into a chart bucket and clears the window', () => {
    renderPanel();

    fireEvent.click(screen.getByText('Data table'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Zoom' })[0]!);

    const chip = screen.getByTitle('Clear the zoomed window');
    expect(chip).not.toBeNull();

    fireEvent.click(chip);
    expect(screen.queryByTitle('Clear the zoomed window')).toBeNull();
  });

  it('has no axe violations', async () => {
    renderPanel();
    await screen.findByText('Text generation completed');

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});

describe('the project scope', () => {
  afterEach(() => useProjectScopeStore.setState({ scopeId: '' }));

  it('cuts the window to the scoped project and says what it left out', () => {
    useProjectScopeStore.setState({ scopeId: 'p1' });
    renderPanel();

    // Only `e1` is attributed to `p1`; the other three are Internal, so they leave the window.
    expect(screen.getByText('Text generation completed')).not.toBeNull();
    expect(screen.queryByText('Workflow failed')).toBeNull();

    // The caption is the denominator: 1 of 4, and 3 predate attribution rather than having vanished.
    const caption = screen.getByTestId('scope-coverage').textContent ?? '';
    expect(caption).toContain('LoFi AI Studio');
    expect(caption).toContain('3 of 4 predate project attribution');
  });

  it('shows every event under All projects', () => {
    renderPanel();

    expect(screen.getByText('Text generation completed')).not.toBeNull();
    expect(screen.getByText('Workflow failed')).not.toBeNull();
    // Nothing is scoped, so there is no fraction to explain.
    expect(screen.queryByTestId('scope-coverage')).toBeNull();
  });
});
