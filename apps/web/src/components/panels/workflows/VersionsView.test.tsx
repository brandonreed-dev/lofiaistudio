import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { VersionsView } from './VersionsView';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * Workflow version history.
 *
 * A snapshot is a deliberate act with an optional message, and a restore is the thing that could ruin
 * someone's afternoon — so both outcomes (saved / failed) are reported, and the list is refetched after
 * a snapshot rather than assumed to have changed.
 */
const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api }));

function version(id: string, versionNumber: number, message?: string) {
  return { id, workflowId: 'wf-1', versionNumber, message, createdAt: '2026-10-15T09:00:00.000Z' };
}

function setup(first: unknown = [version('v2', 2, 'added a node'), version('v1', 1)]) {
  api.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (!init?.method && path.endsWith('/versions')) return first;
    return {};
  });
  const pushToast = vi.fn();
  useOrchestrationStore.setState({ pushToast });
  render(<VersionsView workflowId="wf-1" />);
  return { pushToast };
}

beforeEach(() => {
  api.mockReset();
});

describe('VersionsView', () => {
  it('shows a placeholder while it loads, then the versions', async () => {
    setup();
    expect(screen.getByText('Loading versions...')).toBeTruthy();

    expect(await screen.findByText('v2')).toBeTruthy();
    expect(screen.getByText('v1')).toBeTruthy();
  });

  it('marks the newest version and shows each note', async () => {
    setup();
    await screen.findByText('v2');

    expect(screen.getByText('latest')).toBeTruthy();
    expect(screen.getByText(/· added a node/)).toBeTruthy();
  });

  it('says there is nothing yet, and how to make one', async () => {
    setup([]);

    expect(await screen.findByText(/No versions saved\./)).toBeTruthy();
  });

  it('treats a failed load as an empty history rather than hanging on Loading', async () => {
    api.mockRejectedValue(new Error('offline'));
    render(<VersionsView workflowId="wf-1" />);

    expect(await screen.findByText(/No versions saved\./)).toBeTruthy();
  });

  it('snapshots with the message, reports it, and refetches', async () => {
    const { pushToast } = setup();
    await screen.findByText('v2');
    api.mockClear();

    fireEvent.click(screen.getByText('Snapshot'));
    fireEvent.change(screen.getByPlaceholderText('e.g. Added image gen node'), { target: { value: 'renamed a node' } });
    fireEvent.click(screen.getByText('Save snapshot'));

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Version snapshot saved'));
    const postCall = api.mock.calls.find((call) => (call[1] as { method?: string } | undefined)?.method === 'POST');
    expect(postCall?.[0]).toBe('/api/workflows/wf-1/versions');
    expect(postCall?.[1]).toEqual({ method: 'POST', body: JSON.stringify({ message: 'renamed a node' }) });
    // The list is re-read rather than patched by hand.
    expect(api.mock.calls.some((call) => call[0] === '/api/workflows/wf-1/versions' && !call[1])).toBe(true);
    // And the form closes behind it.
    expect(screen.queryByText('Save snapshot')).toBeNull();
  });

  it('reports a failed snapshot and keeps the form open', async () => {
    const { pushToast } = setup();
    await screen.findByText('v2');

    api.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (init?.method === 'POST') throw new Error('nope');
      return [version('v2', 2)];
    });
    fireEvent.click(screen.getByText('Snapshot'));
    fireEvent.click(screen.getByText('Save snapshot'));

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Failed to create snapshot'));
    expect(screen.getByText('Save snapshot')).toBeTruthy();
  });

  it('cancels the snapshot form without writing anything', async () => {
    setup();
    await screen.findByText('v2');
    api.mockClear();

    fireEvent.click(screen.getByText('Snapshot'));
    fireEvent.click(screen.getByText('Cancel'));

    expect(screen.queryByText('Save snapshot')).toBeNull();
    expect(api).not.toHaveBeenCalled();
  });

  it('restores a version and names it', async () => {
    const { pushToast } = setup();
    await screen.findByText('v2');

    fireEvent.click(screen.getAllByTitle('Restore this version')[1]!);

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Restored to v1'));
    expect(api).toHaveBeenCalledWith('/api/workflows/wf-1/versions/v1/restore', { method: 'POST' });
  });

  it('reports a failed restore', async () => {
    const { pushToast } = setup();
    await screen.findByText('v2');
    api.mockImplementation(async (_path: string, init?: { method?: string }) => {
      if (init?.method === 'POST') throw new Error('gone');
      return [version('v1', 1)];
    });

    fireEvent.click(screen.getAllByTitle('Restore this version')[0]!);

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Failed to restore version'));
  });
});
