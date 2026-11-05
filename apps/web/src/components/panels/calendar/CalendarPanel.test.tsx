import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { CalendarEvent, InboxMessage, TaskSchedule } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useCalendarStore } from '@/stores/calendarStore';
import { CalendarPanel } from './CalendarPanel';

installMemoryStorage();

/**
 * Harness for the Calendar panel.
 *
 * The wire is MSW (the sanctioned mock style) so the real `api()` client and the
 * real `calendarEvents` CRUD path run; the Inbox store is stubbed because the
 * panel only reads its accounts, messages and AI caches — the Inbox panel itself
 * is covered by `InboxPanel.test.tsx`.
 */
const h = vi.hoisted(() => ({
  store: {
    emailAccounts: [] as unknown[],
    messages: {} as Record<string, InboxMessage[]>,
    aiTags: {} as Record<string, { spam: boolean; spamScore: number; urgency: string; tags: string[] }>,
    aiSummaries: {} as Record<
      string,
      { messageId: string; bullets: string[]; actionItems: string[]; deadlines: string[]; generatedAt: string }
    >,
    aiError: null as string | null,
    loadEmailAccounts: vi.fn(async () => {}),
    loadMessages: vi.fn(async () => {}),
    requestOpenMessage: vi.fn(),
    summarizeMessage: vi.fn(async () => null),
  },
  pushToast: vi.fn(),
  confirm: vi.fn(async () => false),
}));

vi.mock('@/stores/inboxStore', () => ({
  useInboxStore: Object.assign((selector?: (state: unknown) => unknown) => (selector ? selector(h.store) : h.store), {
    getState: () => h.store,
  }),
}));

vi.mock('@/stores/orchestrationStore', () => {
  const store = { pushToast: h.pushToast };
  return {
    useOrchestrationStore: Object.assign(
      (selector?: (state: typeof store) => unknown) => (selector ? selector(store) : store),
      { getState: () => store },
    ),
  };
});

vi.mock('@/components/ui/dialog', () => ({
  useAppDialog: () => ({ dialog: null, info: vi.fn(), prompt: vi.fn(), confirm: h.confirm }),
}));

// The drawer body is a react-query consumer; this suite only asserts that the
// pill opens it, so the body itself is stubbed (the shared params UI has its own
// coverage in the Chat panel's suite).
vi.mock('../shared/params/TextModelParams', () => ({ TextModelParams: () => <div>PARAMS_BODY</div> }));

/** Thursday, 15 October 2026 — the day the seeded events sit on. */
const CURSOR = '2026-10-15';

/**
 * The clock the suite runs on — the same day as the fixtures.
 *
 * The panel resolves a day word and a suggestion's fallback day against **today**,
 * not against the focused date:
 *
 *   `parseQuickAdd(text, new Date())`                (the mock's parser: "tomorrow" is real tomorrow)
 *   `cursor >= todayKey() ? cursor : todayKey()`     (a suggestion lands on the focused day, or today)
 *
 * so the suite has to fix "today". Left on the wall clock, the two assertions that
 * depend on it drift with the run date: "tomorrow" becomes the day after whenever
 * the suite runs, and a cursor of 2026-10-15 falls into the past, which sends the
 * suggestion to today instead of the focused day. That is exactly how those two
 * tests broke.
 *
 * Only `Date` is faked, so `waitFor`'s polling and MSW keep their real timers.
 */
const NOW = new Date(2026, 9, 15, 7, 0, 0);

function makeEvent(overrides: Partial<CalendarEvent> & { id: string }): CalendarEvent {
  return {
    name: 'Event',
    date: CURSOR,
    startMinutes: 540,
    endMinutes: 600,
    calendarId: 'local',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

const EVENTS: CalendarEvent[] = [
  makeEvent({ id: 'e1', name: 'Team standup', startMinutes: 540, endMinutes: 570 }),
  makeEvent({
    id: 'e2',
    name: 'Call with Priya',
    startMinutes: 840,
    endMinutes: 885,
    linkedMessageId: 'm1',
    linkedMessageSubject: 'Quote',
  }),
  makeEvent({ id: 'e3', name: 'Deep work', startMinutes: 780, endMinutes: 900 }),
];

const TASKS: TaskSchedule[] = [
  {
    id: 't1',
    name: 'Runtime Health Check',
    cron: '*/15 * * * *',
    enabled: true,
    nextRunAt: new Date(2026, 9, 15, 8, 0).toISOString(),
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
];

/**
 * One inbox message the AI has already read, so the rail offers a suggestion:
 * `suggestionsFromInbox` needs either a summary deadline or a classification tag.
 */
function seedSuggestion() {
  h.store.messages = {
    all: [
      {
        id: 'm1',
        accountId: 'acc',
        provider: 'gmail',
        folder: 'inbox',
        from: 'Priya Nair <priya@northwind.io>',
        subject: 'Quote for the dashboard rebuild?',
        read: true,
        starred: false,
        flagged: false,
        answered: false,
      },
    ],
  };
  h.store.aiSummaries = {
    m1: { messageId: 'm1', bullets: [], actionItems: [], deadlines: ['Friday'], generatedAt: 'x' },
  };
}

/** Records what the panel writes, so a test can assert the wire payload. */
const writes: { method: string; url: string; body: unknown }[] = [];

installMsw(
  http.get('/api/calendarEvents', () => apiOk(EVENTS)),
  http.post('/api/calendarEvents', async ({ request }) => {
    writes.push({ method: 'POST', url: '/api/calendarEvents', body: await request.json() });
    return apiOk(makeEvent({ id: 'created' }), 201);
  }),
  http.put('/api/calendarEvents/:id', async ({ request, params }) => {
    writes.push({ method: 'PUT', url: `/api/calendarEvents/${String(params.id)}`, body: await request.json() });
    return apiOk(makeEvent({ id: String(params.id) }));
  }),
  http.delete('/api/calendarEvents/:id', ({ params }) => {
    writes.push({ method: 'DELETE', url: `/api/calendarEvents/${String(params.id)}`, body: null });
    return apiOk(true);
  }),
  http.get('/api/taskSchedules', () => apiOk(TASKS)),
  http.get('/api/calendarEvents/sources', () => apiOk([])),
  http.post('/api/calendarEvents/sync', () => apiOk([])),
);

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={['/calendar']}>
        <Routes>
          <Route path="/calendar" element={<CalendarPanel />} />
          <Route path="/inbox" element={<div>INBOX</div>} />
        </Routes>
      </MemoryRouter>
    </Wrapper>,
  );
}

beforeEach(() => {
  // Pin "today" to the fixture day (see `NOW`): the panel's day-word parsing and
  // the suggestion's day rule both read the clock, so the assertions below would
  // otherwise depend on when the suite runs.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);

  writes.length = 0;
  h.confirm.mockResolvedValue(false);
  h.store.messages = {};
  h.store.aiTags = {};
  h.store.aiSummaries = {};
  h.store.emailAccounts = [];
  useCalendarStore.setState({
    view: 'week',
    cursor: CURSOR,
    visibleCalendarIds: ['local', 'agents'],
    selectedEventId: null,
    dismissedSuggestionIds: [],
    modal: { open: false, draft: null },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('CalendarPanel', () => {
  it('renders stored events and the read-only scheduled-run overlay', async () => {
    renderPanel();

    expect(await screen.findByText('Team standup')).toBeTruthy();
    expect(await screen.findByText('Runtime Health Check')).toBeTruthy();
    // The inbox data the suggestions depend on is requested on mount.
    expect(h.store.loadEmailAccounts).toHaveBeenCalled();
    expect(h.store.loadMessages).toHaveBeenCalled();
  });

  it('switches to the Month view and shows event chips', async () => {
    renderPanel();
    await screen.findByText('Team standup');

    fireEvent.click(screen.getByRole('button', { name: 'Month' }));

    expect(await screen.findByTitle('Team standup · 9 AM')).toBeTruthy();
  });

  it('flags an overlap in the detail panel and offers a free slot', async () => {
    renderPanel();

    fireEvent.click(await screen.findByText('Call with Priya'));

    const panel = await screen.findByLabelText('Event details');
    expect(within(panel).getByText(/Overlaps another event/)).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Find a free slot' })).toBeTruthy();
    // The linked email's subject is shown, with the path back to Inbox.
    expect(within(panel).getByText('Quote')).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Open in Inbox' })).toBeTruthy();
  });

  it('moves a conflicting event to the first free slot', async () => {
    renderPanel();

    fireEvent.click(await screen.findByText('Call with Priya'));
    const panel = await screen.findByLabelText('Event details');
    fireEvent.click(within(panel).getByRole('button', { name: 'Find a free slot' }));

    // 9:00 is taken by the standup, so the first free 45-minute slot is 9:30.
    await waitFor(() =>
      expect(writes).toContainEqual({
        method: 'PUT',
        url: '/api/calendarEvents/e2',
        body: { startMinutes: 570, endMinutes: 615 },
      }),
    );
  });

  it('deletes the selected event only after confirmation', async () => {
    h.confirm.mockResolvedValue(true);
    renderPanel();

    fireEvent.click(await screen.findByText('Team standup'));
    const panel = await screen.findByLabelText('Event details');
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete event' }));

    await waitFor(() => expect(writes).toContainEqual({ method: 'DELETE', url: '/api/calendarEvents/e1', body: null }));
  });

  it('does not delete when the confirmation is declined', async () => {
    renderPanel();

    fireEvent.click(await screen.findByText('Team standup'));
    const panel = await screen.findByLabelText('Event details');
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete event' }));

    expect(writes).toEqual([]);
  });

  it('creates an event from the New event modal', async () => {
    renderPanel();
    await screen.findByText('Team standup');

    fireEvent.click(screen.getByRole('button', { name: 'New event' }));
    const dialog = await screen.findByRole('dialog', { name: 'New event' });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Focus block' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(writes).toContainEqual({
        method: 'POST',
        url: '/api/calendarEvents',
        body: {
          name: 'Focus block',
          date: CURSOR,
          startMinutes: 540,
          endMinutes: 600,
          calendarId: 'local',
          // Stamped from the Studio-wide scope (All projects → Internal).
          projectId: 'project-internal',
        },
      }),
    );
  });

  it('opens the modal prefilled from the quick-add box', async () => {
    renderPanel();
    await screen.findByText('Team standup');

    const quickAdd = screen.getByLabelText('Add or ask');
    fireEvent.change(quickAdd, { target: { value: 'Focus block tomorrow 2-4pm' } });
    fireEvent.keyDown(quickAdd, { key: 'Enter' });

    const dialog = await screen.findByRole('dialog', { name: 'New event' });
    expect((within(dialog).getByLabelText('Title') as HTMLInputElement).value).toBe('Focus block');
    expect((within(dialog).getByLabelText('Date') as HTMLInputElement).value).toBe('2026-10-16');
  });

  it('has no Edit action for a read-only scheduled run', async () => {
    renderPanel();

    fireEvent.click(await screen.findByText('Runtime Health Check'));

    const panel = await screen.findByLabelText('Event details');
    expect(within(panel).getByText(/Scheduled run/)).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('switches view with the d/w/m/a hotkeys', async () => {
    renderPanel();
    await screen.findByText('Team standup');

    fireEvent.keyDown(document, { key: 'm' });
    expect(useCalendarStore.getState().view).toBe('month');

    fireEvent.keyDown(document, { key: 'a' });
    expect(useCalendarStore.getState().view).toBe('agenda');
  });

  it('opens the model & parameters drawer from the model pill', async () => {
    renderPanel();
    await screen.findByText('Team standup');

    expect(screen.queryByText('PARAMS_BODY')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Model and parameters/ }));

    expect(screen.getByText('PARAMS_BODY')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Model & parameters' })).toBeTruthy();
  });

  it('opens the linked email in the Inbox, asking for that message', async () => {
    renderPanel();

    fireEvent.click(await screen.findByText('Call with Priya'));
    const panel = await screen.findByLabelText('Event details');
    fireEvent.click(within(panel).getByRole('button', { name: 'Open in Inbox' }));

    expect(h.store.requestOpenMessage).toHaveBeenCalledWith('m1');
    expect(await screen.findByText('INBOX')).toBeTruthy();
  });

  it('adds an inbox suggestion as an event linked to its message', async () => {
    seedSuggestion();
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'Add to calendar' }));

    await waitFor(() =>
      expect(writes).toContainEqual({
        method: 'POST',
        url: '/api/calendarEvents',
        body: {
          name: 'Follow up: Friday',
          date: CURSOR,
          startMinutes: 540,
          endMinutes: 570,
          calendarId: 'local',
          linkedMessageId: 'm1',
          linkedMessageSubject: 'Quote for the dashboard rebuild?',
          projectId: 'project-internal',
        },
      }),
    );
  });

  it('lands an inbox suggestion on today when the focused day is in the past', async () => {
    seedSuggestion();
    // A week behind the pinned clock, so the suggestion's day rule takes its
    // fallback branch: `cursor >= todayKey() ? cursor : todayKey()`.
    useCalendarStore.setState({ cursor: '2026-10-08' });
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'Add to calendar' }));

    await waitFor(() =>
      expect(writes).toContainEqual(
        expect.objectContaining({
          method: 'POST',
          url: '/api/calendarEvents',
          body: expect.objectContaining({ name: 'Follow up: Friday', date: '2026-10-15' }),
        }),
      ),
    );
  });
});
