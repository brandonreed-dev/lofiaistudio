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
const mockOrchestration = vi.fn();
const mockModelStore = vi.fn();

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
  useOrchestrationStore: (selector?: (state: unknown) => unknown) => mockOrchestration(selector),
}));

vi.mock('@/lib/queries/models', () => ({
  useAllModels: () => ({ text: [], image: [], audio: [], video: [], '3d': [] }),
  useModels: () => ({ data: [] }),
}));

vi.mock('@/stores', () => ({
  useModelStore: (selector?: (state: unknown) => unknown) => mockModelStore(selector),
}));

function orchestrationState(drawerKind: string | null) {
  return {
    drawerKind,
    drawerEntityId: null,
    closeDrawer,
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

describe('QuickDrawer', () => {
  beforeEach(() => {
    closeDrawer.mockClear();
    mockOrchestration.mockImplementation((selector?: (s: unknown) => unknown) => {
      const state = orchestrationState('quick-create');
      return selector ? selector(state) : state;
    });
    mockModelStore.mockImplementation((selector?: (s: unknown) => unknown) => {
      const state = modelState();
      return selector ? selector(state) : state;
    });
  });

  it('renders the quick-create drawer when drawerKind is quick-create', () => {
    render(<QuickDrawer />);

    expect(screen.getByText('Quick Create')).toBeDefined();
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
    mockOrchestration.mockImplementation((selector?: (s: unknown) => unknown) => {
      const state = orchestrationState(null);
      return selector ? selector(state) : state;
    });
    const { container } = render(<QuickDrawer />);

    expect(container.innerHTML).toBe('');
  });

  it('has no accessibility violations', async () => {
    render(<QuickDrawer />);

    // `document.body`: the drawer is a portalled Radix dialog (see `test/axe.ts`).
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
