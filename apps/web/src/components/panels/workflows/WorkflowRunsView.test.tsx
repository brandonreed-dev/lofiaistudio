import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { WorkflowRun } from '@lofiaistudio/shared';
import { RunListWithPolling } from './WorkflowRunsView';

/**
 * The run history.
 *
 * Runs are the only place a failure is explained, so the list has to carry the error text — not just a
 * red badge — and the detail pane has to show the output blob the runner recorded. The list polls, so
 * the timer is pinned here too: an interval left running after a tab switch keeps refetching the whole
 * collection forever.
 */
const useWorkflowRuns = vi.hoisted(() => vi.fn());
const refreshCollections = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/lib/queries/collections', () => ({
  useWorkflowRuns,
  refreshCollections,
  // The run list now reads the Studio-wide scope, which asks for the projects collection. An empty
  // list is "no projects yet", so nothing is narrowed and the suite stays about the run rows.
  useCollection: () => ({ data: [] }),
}));

function run(overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: 'run-1',
    workflowId: 'wf-1',
    workflowName: 'Nightly export',
    status: 'completed',
    trigger: 'manual',
    startedAt: '2026-10-15T09:00:00.000Z',
    ...overrides,
  } as WorkflowRun;
}

function setup(runs: WorkflowRun[]) {
  useWorkflowRuns.mockReturnValue({ data: runs });
  return render(<RunListWithPolling />);
}

beforeEach(() => {
  refreshCollections.mockClear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RunListWithPolling', () => {
  it('says how to start the first run when there are none', () => {
    setup([]);

    expect(screen.getByText('No runs yet. Click "Run" in the editor to start one.')).toBeTruthy();
    expect(screen.getByText('0 total · auto-refreshing')).toBeTruthy();
  });

  it('lists each run with its status and what triggered it', () => {
    setup([run(), run({ id: 'run-2', workflowName: 'Morning digest', trigger: 'schedule', status: 'running' })]);

    expect(screen.getByText('Nightly export')).toBeTruthy();
    expect(screen.getByText('completed')).toBeTruthy();
    expect(screen.getByText('Triggered by manual')).toBeTruthy();
    expect(screen.getByText('Triggered by schedule')).toBeTruthy();
    expect(screen.getByText('2 total · auto-refreshing')).toBeTruthy();
  });

  it('shows the failure where the status is, not only in the detail pane', () => {
    setup([run({ status: 'failed', error: 'ComfyUI is not running' })]);

    expect(screen.getByText('failed')).toBeTruthy();
    expect(screen.getByText('ComfyUI is not running')).toBeTruthy();
    expect(screen.queryByText('Triggered by manual')).toBeNull();
  });

  it('opens a detail pane for the chosen run and closes it again on a second click', () => {
    setup([run({ completedAt: '2026-10-15T09:05:00.000Z', output: { n1: { ok: true } } })]);

    fireEvent.click(screen.getByText('Nightly export'));

    expect(screen.getByText('Run details')).toBeTruthy();
    expect(screen.getByText('Completed')).toBeTruthy();
    expect(screen.getByText('Output')).toBeTruthy();
    expect(screen.getByText(/"ok": true/)).toBeTruthy();

    fireEvent.click(screen.getByText('Nightly export'));
    expect(screen.queryByText('Run details')).toBeNull();
  });

  it('omits the completed, error and output blocks a run does not have', () => {
    setup([run({ status: 'running' })]);

    fireEvent.click(screen.getByText('Nightly export'));

    expect(screen.getByText('Run details')).toBeTruthy();
    expect(screen.queryByText('Completed')).toBeNull();
    expect(screen.queryByText('Error')).toBeNull();
    expect(screen.queryByText('Output')).toBeNull();
  });

  it('polls the collection every five seconds and stops on unmount', () => {
    const { unmount } = setup([run()]);

    act(() => void vi.advanceTimersByTime(15_000));
    expect(refreshCollections).toHaveBeenCalledTimes(3);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
