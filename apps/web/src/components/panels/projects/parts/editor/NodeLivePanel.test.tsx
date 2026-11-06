import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ProjectNode, SupervisorSnapshot } from '@lofiaistudio/shared';
import { NodeLivePanel } from './NodeLivePanel';

/**
 * The node's process panel.
 *
 * The tests are about **what is offered**, not how it looks: a node with no service must show no buttons, a
 * stopped process must offer Start and not Stop, a running one the reverse — and the log tail must show the
 * lines the server returned, or say plainly that it has captured nothing.
 */
const h = vi.hoisted(() => ({
  supervisor: { enabled: true, services: [] } as SupervisorSnapshot,
  logs: { lines: [] as Array<{ seq: number; at: string; level: string; text: string }>, nextSince: 0 },
  logsLoading: false,
  mutate: vi.fn(),
  pending: false,
}));

vi.mock('@/lib/queries/runtimes', () => ({
  useRuntimeSupervisor: () => ({ data: h.supervisor }),
  useRuntimeLogs: () => ({ data: h.logs, isLoading: h.logsLoading }),
  useRuntimeProcessAction: () => ({ mutate: h.mutate, isPending: h.pending, error: null }),
}));

function node(overrides: Partial<ProjectNode> = {}): ProjectNode {
  return { id: 'n1', type: 'service', label: 'ComfyUI', x: 0, y: 0, config: { service: 'comfyui' }, ...overrides };
}

function running(): SupervisorSnapshot {
  return {
    enabled: true,
    services: [
      {
        service: 'comfyui',
        label: 'ComfyUI',
        kind: 'external',
        adapters: ['comfyui'],
        state: 'running',
        restarts: 1,
        pid: 4242,
      },
    ] as SupervisorSnapshot['services'],
  };
}

beforeEach(() => {
  h.supervisor = running();
  h.logs = { lines: [], nextSince: 0 };
  h.logsLoading = false;
  h.mutate.mockClear();
});

describe('NodeLivePanel', () => {
  it('offers no controls for a node that names no service', () => {
    render(<NodeLivePanel node={node({ config: {} })} />);

    expect(screen.getByText('no service')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Start/ })).toBeNull();
    expect(screen.getByText(/names no supervised runtime/)).toBeTruthy();
  });

  it('offers Restart and Stop for a running process, and reports its pid and restarts', () => {
    render(<NodeLivePanel node={node()} />);

    expect(screen.getByText('pid 4242')).toBeTruthy();
    expect(screen.getByText('1 restart')).toBeTruthy();
    expect((screen.getByRole('button', { name: /Start/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Stop/ }) as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /Restart/ }));
    expect(h.mutate).toHaveBeenCalledWith('comfyui');
  });

  it('offers Start only, once the process is stopped', () => {
    h.supervisor = { ...running(), services: [{ ...running().services[0]!, state: 'stopped' }] };
    render(<NodeLivePanel node={node()} />);

    expect((screen.getByRole('button', { name: /Start/ }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: /Stop/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('hides the controls when supervision is off, naming the flag', () => {
    h.supervisor = { ...running(), enabled: false };
    render(<NodeLivePanel node={node()} />);

    expect(screen.queryByRole('button', { name: /Restart/ })).toBeNull();
    expect(screen.getByText(/LOFIAISTUDIO_SUPERVISOR/)).toBeTruthy();
  });

  it('tails the captured output, and says when nothing has been captured', async () => {
    render(<NodeLivePanel node={node()} />);

    fireEvent.click(screen.getByRole('button', { name: /Logs/ }));
    expect(await screen.findByTestId('node-log-tail')).toBeTruthy();
    expect(screen.getByText('Nothing captured yet.')).toBeTruthy();

    h.logs = {
      lines: [{ seq: 1, at: '2026-11-05T10:00:00.000Z', level: 'error', text: 'runtime refused the port' }],
      nextSince: 1,
    };
    fireEvent.click(screen.getByRole('button', { name: /Hide logs/ }));
    fireEvent.click(screen.getByRole('button', { name: /Logs/ }));

    await waitFor(() => expect(screen.getByText(/runtime refused the port/)).toBeTruthy());
  });
});
