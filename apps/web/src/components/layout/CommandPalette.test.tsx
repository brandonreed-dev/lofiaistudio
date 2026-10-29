import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { CommandPalette } from './CommandPalette';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The command palette.
 *
 * It is the keyboard-first way through the shell, so what is pinned is what a keystroke can reach:
 * navigation goes through `pathForView` (not a hard-coded string), create opens the right drawer,
 * and every stored workflow adds a run command that actually runs *that* workflow. Choosing a
 * command closes the palette — otherwise the overlay would cover the panel it just navigated to.
 */
const runWorkflow = vi.hoisted(() => vi.fn());
const useCollection = vi.hoisted(() => vi.fn());
vi.mock('@/lib/queries/collections', () => ({ runWorkflow, useCollection }));

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="path">{location.pathname}</div>;
}

function setup() {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <CommandPalette />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  runWorkflow.mockReset();
  useCollection.mockReturnValue({
    data: [
      { id: 'wf-1', name: 'Nightly export' },
      { id: 'wf-2', name: 'Morning digest' },
    ],
  });
  useOrchestrationStore.setState({ commandOpen: true, setCommandOpen: vi.fn(), openDrawer: vi.fn() });
});

describe('CommandPalette', () => {
  it('renders nothing at all while it is closed', () => {
    useOrchestrationStore.setState({ commandOpen: false });

    const { container } = setup();

    expect(screen.queryByPlaceholderText('Search commands...')).toBeNull();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('lists navigation, creation and per-workflow run commands', () => {
    setup();

    expect(screen.getByText('Go to Dashboard')).toBeTruthy();
    expect(screen.getByText('Add New Agent')).toBeTruthy();
    expect(screen.getByText('Run Nightly export')).toBeTruthy();
    expect(screen.getByText('Run Morning digest')).toBeTruthy();
  });

  it('filters on the label, case-insensitively', () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText('Search commands...'), { target: { value: 'GO TO A' } });

    expect(screen.getByText('Go to Agents')).toBeTruthy();
    expect(screen.getByText('Go to Audio')).toBeTruthy();
    expect(screen.queryByText('Go to Dashboard')).toBeNull();
    expect(screen.queryByText('Run Nightly export')).toBeNull();
  });

  it('says so when nothing matches', () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText('Search commands...'), { target: { value: 'zzzz' } });

    expect(screen.getByText('No commands found.')).toBeTruthy();
  });

  it('navigates through pathForView and closes behind itself', () => {
    const setCommandOpen = vi.fn();
    useOrchestrationStore.setState({ setCommandOpen });
    setup();

    fireEvent.click(screen.getByText('Go to Agents'));

    expect(screen.getByTestId('path').textContent).toBe('/agents');
    expect(setCommandOpen).toHaveBeenCalledWith(false);
  });

  it('opens the drawer a create command names', () => {
    const openDrawer = vi.fn();
    const setCommandOpen = vi.fn();
    useOrchestrationStore.setState({ openDrawer, setCommandOpen });
    setup();

    fireEvent.click(screen.getByText('New workflow'));

    expect(openDrawer).toHaveBeenCalledWith('workflow');
    expect(setCommandOpen).toHaveBeenCalledWith(false);
  });

  it('runs the workflow the command names', () => {
    setup();

    fireEvent.click(screen.getByText('Run Morning digest'));

    expect(runWorkflow).toHaveBeenCalledWith('wf-2');
  });

  it('closes from the close button', () => {
    const setCommandOpen = vi.fn();
    useOrchestrationStore.setState({ setCommandOpen });
    setup();

    fireEvent.click(screen.getByLabelText('Close'));

    expect(setCommandOpen).toHaveBeenCalledWith(false);
  });
});
