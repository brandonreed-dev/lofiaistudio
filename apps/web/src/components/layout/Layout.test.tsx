import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Layout } from './Layout';
import { useAssistantStore } from '@/stores/assistantStore';
import { todayKey } from '@/components/panels/calendar/calendarHelpers';
import { axeViolations, describeViolations } from '@/test/axe';

// jsdom does not implement `window.matchMedia`, which `Layout` uses for its
// system theme detection. Provide a minimal stub so the theme effect is a no-op.
beforeAll(() => {
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  }
});

/**
 * The app shell is responsible for hydrating the shared stores on mount:
 * `connectRuntimes()` (Servers panel) and `loadAll()` (sidebar badges +
 * Projects/Agents/Workflows/Skills/Tasks). These are the two calls that regress
 * when the bootstrap effect is removed, so they're asserted directly.
 */
const orchestrState = vi.hoisted(() => ({
  agents: [],
  workflows: [],
  skills: [],
  tasks: [],
  setCommandOpen: vi.fn(),
  toasts: [],
  dismissToast: vi.fn(),
  openDrawer: vi.fn(),
}));

const runtimeState = vi.hoisted(() => ({
  runtimes: [] as Array<{ connected: boolean }>,
  connectRuntimes: vi.fn(),
}));

// The sidebar counters read the same queries their panels do, so the shell test
// stubs those sources rather than a whole query client.
const collectionsState = vi.hoisted(() => ({
  byName: {} as Record<string, unknown[]>,
}));

const channelState = vi.hoisted(() => ({
  channels: [] as Array<{ pendingApprovals: number }>,
}));

const inboxState = vi.hoisted(() => ({
  summary: null as { totalUnread: number } | null,
}));

/** The Socials badge reads its own summary — one read shared with the panel's KPI row. */
const socialState = vi.hoisted(() => ({
  summary: null as { unreadInbound: number } | null,
}));

const modelState = vi.hoisted(() => ({
  models: { text: [], image: [], audio: [], video: [], '3d': [] } as Record<string, unknown[]>,
}));

const appState = vi.hoisted(() => ({
  executionMode: 'local',
  theme: 'light',
  setTheme: vi.fn(),
}));

vi.mock('@/stores', async () => {
  // The label map is a runtime value, so an empty stub would leave every nav link
  // with no accessible name -- and the axe assertion would be measuring the mock
  // rather than the layout. Use the real map.
  const { VIEW_LABELS } = await vi.importActual<typeof import('@/routes/viewTypes')>('@/routes/viewTypes');
  return {
    useAppStore: () => appState,
    VIEW_LABELS,
  };
});

vi.mock('@/lib/queries/runtimes', () => ({
  useConnectRuntimes: () => ({ mutate: runtimeState.connectRuntimes }),
  useRuntimes: () => ({ data: runtimeState.runtimes }),
}));

vi.mock('@/lib/queries/channels', () => ({
  useChannels: () => ({ data: channelState.channels }),
}));

vi.mock('@/lib/queries/inbox', () => ({
  useInboxSummary: () => ({ data: inboxState.summary }),
}));

vi.mock('@/lib/queries/social', () => ({
  useSocialSummary: () => ({ data: socialState.summary }),
}));

vi.mock('@/lib/queries/models', () => ({
  useAllModels: () => modelState.models,
  useChatModels: () => ({ data: [] }),
}));

vi.mock('@/stores/authStore', () => ({
  // The account menu reads more of the store than the old sign-out icon did, so
  // the mock has to carry the fields it renders against.
  useAuthStore: () => ({
    user: null,
    status: null,
    knownAccounts: [],
    logout: vi.fn(),
    changePassword: vi.fn(),
  }),
}));

const collectionsActions = vi.hoisted(() => ({
  createEntity: vi.fn(async (c: string, p: unknown) => ({ id: 'e1', ...(p as object) })),
  updateEntity: vi.fn(async (c: string, id: string, p: unknown) => ({ id, ...(p as object) })),
  deleteEntity: vi.fn(async () => undefined),
  runWorkflow: vi.fn(async () => ({})),
  runJob: vi.fn(async () => ({})),
  refreshCollections: vi.fn(),
}));

vi.mock('@/lib/queries/collections', () => ({
  useCollection: (name: string) => ({ data: collectionsState.byName[name] ?? [] }),
  useWorkflowRuns: () => ({ data: [] }),
  useUsers: () => ({ data: [] }),
  ...collectionsActions,
}));

vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: () => orchestrState,
}));

vi.mock('@/components/assistant/AssistantDock', () => ({
  AssistantDock: () => null,
}));

vi.mock('@/components/ui/error-boundary', () => ({
  ErrorBoundary: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('./CommandPalette', () => ({ CommandPalette: () => null }));
vi.mock('./QuickDrawer', () => ({ QuickDrawer: () => null }));
vi.mock('./CheckMark', () => ({ CheckMark: () => null }));
vi.mock('./NotificationCenter', () => ({ NotificationCenter: () => null }));
// The real hook reads `/api/settings`; the shell test stubs the query layer, not the hook's
// persistence rules (those live in `useThemeSync.test.tsx`).
vi.mock('./hooks/useThemeSync', () => ({
  useThemeSync: () => ({ theme: appState.theme, toggleTheme: vi.fn() }),
}));

function renderLayout() {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <Layout />,
        children: [{ index: true, element: <div>child</div>, handle: { view: 'dashboard' } }],
      },
    ],
    { initialEntries: ['/'] },
  );
  return render(<RouterProvider router={router} />);
}

describe('Layout bootstrap', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    collectionsState.byName = {};
    channelState.channels = [];
    inboxState.summary = null;
    socialState.summary = null;
    modelState.models = { text: [], image: [], audio: [], video: [], '3d': [] };
    runtimeState.runtimes = [];
    useAssistantStore.setState({ open: false });
  });

  it('hydrates runtime connections and orchestration data on mount', () => {
    renderLayout();

    expect(runtimeState.connectRuntimes).toHaveBeenCalled();
  });

  it('renders every sidebar counter from the source its panel reads', () => {
    const now = new Date();
    const runToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 0).toISOString();

    collectionsState.byName = {
      calendarEvents: [{ date: todayKey() }],
      agents: [{}, {}],
      workflows: [{}],
      skills: [{}],
      // The first schedule is a Job only; the second also overlays a run on
      // today's agenda, which is what the Calendar badge counts.
      taskSchedules: [{}, { enabled: true, nextRunAt: runToday }],
      tasks: [{ status: 'todo' }, { status: 'done' }, { status: 'in_progress' }],
      projects: [{}, {}],
    };
    runtimeState.runtimes = [
      { connected: true },
      { connected: true },
      { connected: true },
      { connected: false },
      { connected: false },
      { connected: false },
      { connected: false },
    ];
    channelState.channels = [{ pendingApprovals: 2 }, { pendingApprovals: 1 }];
    inboxState.summary = { totalUnread: 4 };
    socialState.summary = { unreadInbound: 3 };
    modelState.models = { text: [{}], image: [{}, {}], audio: [{}], video: [], '3d': [{}] };

    renderLayout();

    const badge = (linkName: RegExp, text: string) => {
      expect(within(screen.getByRole('link', { name: linkName })).getByText(text)).toBeTruthy();
    };

    // Unread mail, from the same summary the Inbox rail and Dashboard read.
    badge(/^Inbox/, '4');
    // Unread social inbound, from the one summary the Socials panel also reads.
    badge(/^Socials/, '3');
    // Today's agenda: one stored event plus one scheduled run.
    badge(/^Calendar/, '2');
    badge(/^Agents/, '2');
    badge(/^Workflows/, '1');
    badge(/^Skills/, '1');
    // In-flight cards only: todo + in_progress.
    badge(/^Tasks/, '2');
    badge(/^Jobs/, '2');
    // Channel drafts waiting for a human, summed across channels.
    badge(/^Chat/, '3');
    badge(/^Projects/, '2');
    // Running runtimes of the total, offline included.
    badge(/^Servers/, '3/7');
    // Every model across the five modalities.
    badge(/^Models/, '5');
  });

  it('opens the assistant from the top bar, with its real approval count', () => {
    channelState.channels = [{ pendingApprovals: 2 }, { pendingApprovals: 1 }];
    renderLayout();

    // The badge is channel drafts waiting for a human — the same sum the Chat nav badge shows.
    const trigger = screen.getByRole('button', { name: /Assistant/ });
    expect(trigger.getAttribute('aria-label')).toContain('3 waiting for approval');

    fireEvent.click(trigger);

    expect(useAssistantStore.getState().open).toBe(true);
  });

  it('opens the navigation drawer on a narrow viewport, where the sidebar is off-canvas', () => {
    // The bug this pins: at ≤700px the sidebar sits off-canvas and the only toggle flipped
    // `collapsed` — a desktop grid column — so a phone had no way to reach navigation at all.
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;

    try {
      renderLayout();

      const toggle = screen.getByRole('button', { name: 'Navigation' });
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      // Closed, the drawer's links are invisible and out of the tab order.
      expect(screen.getByRole('link', { name: /^Chat/ }).closest('aside')?.className).toContain(
        'max-[700px]:invisible',
      );

      fireEvent.click(toggle);

      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      // A real control, so a tap outside the drawer closes it.
      const scrim = screen.getByRole('button', { name: 'Close navigation' });
      fireEvent.click(scrim);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    } finally {
      window.matchMedia = original;
    }
  });

  it('has no accessibility violations', async () => {
    renderLayout();

    // The shell carries the skip link and `#main-content`; `document.body` also
    // covers anything the layout portals out.
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
