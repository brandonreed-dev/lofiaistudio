import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ServersPanel } from './ServersPanel';
import { axeViolations, describeViolations } from '@/test/axe';
import type { RuntimeStatus } from '@lofiaistudio/shared';

/**
 * Harness for the runtimes query. `ServersPanel` reads `data`/`error` and invokes the
 * connect mutation when the user hits Refresh, so all three are faked.
 */
const storeState = vi.hoisted(() => ({
  runtimes: [] as RuntimeStatus[],
  connectRuntimes: vi.fn(),
  error: null as Error | null,
}));

vi.mock('@/lib/queries/runtimes', () => ({
  useRuntimes: () => ({ data: storeState.runtimes, error: storeState.error }),
  useConnectRuntimes: () => ({ mutate: storeState.connectRuntimes }),
}));

describe('ServersPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storeState.runtimes = [];
    storeState.error = null;
  });

  it('renders a single Refresh button (no duplicate "Refresh runtimes")', () => {
    render(<ServersPanel />);

    const refreshButtons = screen.getAllByRole('button', { name: /refresh/i });
    expect(refreshButtons).toHaveLength(1);
    expect(screen.queryByText('Refresh runtimes')).toBeNull();
  });

  it('shows the empty state when no runtimes are connected', () => {
    render(<ServersPanel />);
    expect(screen.getByText('No runtime connections found.')).toBeTruthy();
  });

  it('lists connected runtimes when present', () => {
    storeState.runtimes = [{ type: 'ollama', connected: true, endpoint: 'http://localhost:11434', models: [] }];

    render(<ServersPanel />);

    expect(screen.getByText('Ollama')).toBeTruthy();
    expect(screen.queryByText('No runtime connections found.')).toBeNull();
  });

  it('invokes connectRuntimes when Refresh is clicked', () => {
    render(<ServersPanel />);

    screen.getByRole('button', { name: /refresh/i }).click();

    expect(storeState.connectRuntimes).toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    render(<ServersPanel />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
