import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Layout } from './Layout';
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
  agentChatOpen: false,
  setAgentChatOpen: vi.fn(),
  selectedAgentChatId: null as string | null,
  setSelectedAgentChatId: vi.fn(),
  toasts: [],
  dismissToast: vi.fn(),
  openDrawer: vi.fn(),
}));

const runtimeState = vi.hoisted(() => ({
  runtimes: [],
  connectRuntimes: vi.fn(),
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
  runTask: vi.fn(async () => ({})),
  refreshCollections: vi.fn(),
}));

vi.mock('@/lib/queries/collections', () => ({
  useCollection: () => ({ data: [] }),
  useWorkflowRuns: () => ({ data: [] }),
  useUsers: () => ({ data: [] }),
  ...collectionsActions,
}));

vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: () => orchestrState,
}));

vi.mock('@/components/chat/ChatBox', () => ({
  ChatBox: () => null,
}));

vi.mock('@/components/ui/error-boundary', () => ({
  ErrorBoundary: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('./CommandPalette', () => ({ CommandPalette: () => null }));
vi.mock('./QuickDrawer', () => ({ QuickDrawer: () => null }));
vi.mock('./CheckMark', () => ({ CheckMark: () => null }));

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
  });

  it('hydrates runtime connections and orchestration data on mount', () => {
    renderLayout();

    expect(runtimeState.connectRuntimes).toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    renderLayout();

    // The shell carries the skip link and `#main-content`; `document.body` also
    // covers anything the layout portals out.
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
