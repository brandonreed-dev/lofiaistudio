import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QuickDrawer } from '@/components/layout/QuickDrawer';
import { axeViolations, describeViolations } from '@/test/axe';

// Mock navigator clipboard
Object.assign(navigator, {
  clipboard: {
    writeText: vi.fn().mockResolvedValue(undefined),
  },
});

const closeDrawer = vi.fn();
const setDrawerTab = vi.fn();
const mockOrchestration = vi.fn();
const mockModelStore = vi.fn();

/**
 * The agent editor is a whole panel surface (its own queries, its own dialogs), so this
 * file asserts the *delegation contract* — that the drawer hands the agent kind over with
 * the right agent and tab — and leaves the lightbox's own behaviour to
 * `AgentLightbox.test.tsx`. Everything else here is about the side drawer, which still
 * serves the other five kinds.
 */
const lightbox = vi.hoisted(() => ({ render: vi.fn() }));

vi.mock('@/components/panels/agents/parts/lightbox/AgentLightbox', () => ({
  AgentLightbox: (props: Record<string, unknown>) => {
    lightbox.render(props);
    return <div data-testid="agent-lightbox" />;
  },
}));

/**
 * The integration editor is delegated the same way, so this file pins the delegation
 * contract and leaves its own behaviour to `IntegrationLightbox.test.tsx`.
 */
const integrationEditor = vi.hoisted(() => ({ render: vi.fn() }));

vi.mock('@/components/panels/integrations/parts/lightbox/IntegrationLightbox', () => ({
  IntegrationLightbox: (props: Record<string, unknown>) => {
    integrationEditor.render(props);
    return <div data-testid="integration-lightbox" />;
  },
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
  useCollection: () => ({ data: [] }),
  useWorkflowRuns: () => ({ data: [] }),
  useUsers: () => ({ data: [] }),
  ...collectionsActions,
}));

vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector?: (state: unknown) => unknown) => mockOrchestration(selector),
}));

vi.mock('@/lib/queries/models', () => ({
  useAllModels: () => ({ text: [], image: [], audio: [], video: [], '3d': [] }),
  useModels: () => ({ data: [] }),
  useChatModels: () => ({ data: [] }),
}));

vi.mock('@/stores', () => ({
  useModelStore: (selector?: (state: unknown) => unknown) => mockModelStore(selector),
}));

function orchestrationState(drawerKind: string | null, drawerEntityId: string | null = null) {
  return {
    drawerKind,
    drawerEntityId,
    drawerTab: 'configure',
    setDrawerTab,
    closeDrawer,
    pushToast: vi.fn(),
    openDrawer: vi.fn(),
    createEntity: vi.fn(),
    updateEntity: vi.fn(),
    loadCollection: vi.fn(),
    agents: [],
    workflows: [],
    skills: [],
    tasks: [],
    projects: [],
    integrations: [],
  };
}

function modelState() {
  return {};
}

function useKind(drawerKind: string | null, drawerEntityId: string | null = null) {
  mockOrchestration.mockImplementation((selector?: (s: unknown) => unknown) => {
    const state = orchestrationState(drawerKind, drawerEntityId);
    return selector ? selector(state) : state;
  });
}

describe('QuickDrawer', () => {
  beforeEach(() => {
    closeDrawer.mockClear();
    setDrawerTab.mockClear();
    lightbox.render.mockClear();
    integrationEditor.render.mockClear();
    useKind('workflow');
    mockModelStore.mockImplementation((selector?: (s: unknown) => unknown) => {
      const state = modelState();
      return selector ? selector(state) : state;
    });
  });

  it('renders its own form for a kind it still owns', () => {
    render(<QuickDrawer />);

    expect(screen.getByText('Workflow')).toBeDefined();
    expect(screen.getByText('Project')).toBeDefined();
  });

  it('delegates the agent kind to the panel lightbox', async () => {
    useKind('agent');
    render(<QuickDrawer />);

    expect(await screen.findByTestId('agent-lightbox')).toBeDefined();
    const props = lightbox.render.mock.calls[0]![0] as { tab: string; agent: unknown; onClose: () => void };
    expect(props.tab).toBe('configure');
    expect(props.agent).toBeUndefined();
    // The lightbox closes the drawer through the store, so the drawer hands it that call.
    props.onClose();
    expect(closeDrawer).toHaveBeenCalled();
  });

  it('passes the tab the store asked for, so Edit and a card click differ', async () => {
    useKind('agent', 'a1');
    render(<QuickDrawer />);
    await screen.findByTestId('agent-lightbox');

    const props = lightbox.render.mock.calls[0]![0] as { tab: string; onTabChange: unknown };
    expect(props.tab).toBe('configure');
    expect(props.onTabChange).toBe(setDrawerTab);
  });

  it('delegates the integration kind to the panel editor, with the row id', async () => {
    useKind('integration', 'cloud:openai');
    render(<QuickDrawer />);

    expect(await screen.findByTestId('integration-lightbox')).toBeDefined();
    const props = integrationEditor.render.mock.calls[0]![0] as {
      rowId: string | null;
      tab: string;
      onTabChange: unknown;
      onClose: () => void;
    };
    // The id is an integration *row* id (`'<kind>:<sourceId>'`), not a collection id —
    // the rows are derived from six sources.
    expect(props.rowId).toBe('cloud:openai');
    expect(props.onTabChange).toBe(setDrawerTab);
    props.onClose();
    expect(closeDrawer).toHaveBeenCalled();
  });

  it('passes a null row id when asked for a new integration, which opens the picker', () => {
    useKind('integration');
    render(<QuickDrawer />);

    const props = integrationEditor.render.mock.calls[0]![0] as { rowId: string | null };
    expect(props.rowId).toBeNull();
  });

  it('calls closeDrawer when the overlay is clicked', async () => {
    render(<QuickDrawer />);

    // Radix attaches its outside-`pointerdown` listener inside a `setTimeout(…, 0)`,
    // so the events must be dispatched on a later tick. With `button: 0` Radix also
    // *defers* to the following `click` rather than dismissing on the pointerdown
    // itself, and jsdom leaves `button` undefined unless it is passed explicitly.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const overlay = screen.getByTestId('drawer-overlay');
    fireEvent.pointerDown(overlay, { button: 0 });
    fireEvent.click(overlay);
    expect(closeDrawer).toHaveBeenCalled();
  });

  it('closes on Escape', () => {
    render(<QuickDrawer />);

    // Free with the Radix migration, and the reason the hand-rolled overlay was
    // replaced: Escape closes the drawer without a bespoke key handler.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closeDrawer).toHaveBeenCalled();
  });

  it('renders nothing when the drawer is closed', () => {
    useKind(null);
    const { container } = render(<QuickDrawer />);

    expect(container.innerHTML).toBe('');
  });

  it('has no accessibility violations', async () => {
    render(<QuickDrawer />);

    // `document.body`: the drawer is a portalled Radix dialog (see `test/axe.ts`).
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
