import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { RuntimeDiscoveryRow } from '@lofiaistudio/shared';
import { DiscoveryDialog } from './DiscoveryDialog';

/**
 * Auto-discover.
 *
 * It probes the addresses Studio already knows, and the dialog's job is to be honest about the
 * outcome: a reachable server offers "Use this", one that is already configured says so instead of
 * offering a no-op, and an unreachable port shows the reason it gave (or says it gave none). It scans
 * on open, because a Scan button the user must press first would be a step with no purpose.
 */
const useDiscoverRuntimes = vi.hoisted(() => vi.fn());
vi.mock('@/lib/queries/runtimes', () => ({ useDiscoverRuntimes }));

function row(overrides: Partial<RuntimeDiscoveryRow> = {}): RuntimeDiscoveryRow {
  return {
    port: 11434,
    label: 'Ollama',
    service: 'ollama',
    url: 'http://127.0.0.1:11434',
    reachable: true,
    status: 200,
    latencyMs: 12,
    configured: false,
    commandHint: 'ollama serve',
    ...overrides,
  };
}

function setup(
  state: { data?: RuntimeDiscoveryRow[]; isPending?: boolean; isError?: boolean; error?: unknown } = {},
  props: { using?: boolean } = {},
) {
  const mutate = vi.fn();
  const onClose = vi.fn();
  const onUse = vi.fn();
  useDiscoverRuntimes.mockReturnValue({
    mutate,
    data: state.data,
    isPending: state.isPending ?? false,
    isError: state.isError ?? false,
    error: state.error,
  });
  render(<DiscoveryDialog onClose={onClose} onUse={onUse} using={props.using ?? false} />);
  return { mutate, onClose, onUse };
}

beforeEach(() => {
  useDiscoverRuntimes.mockReset();
});

describe('DiscoveryDialog', () => {
  it('scans as soon as it opens', () => {
    const { mutate } = setup();

    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it('says it is probing while the scan is in flight', () => {
    setup({ isPending: true });

    expect(screen.getByText('Probing…')).toBeTruthy();
  });

  it('reports a failed scan with the error it was given', () => {
    setup({ isError: true, error: new Error('network down') });

    expect(screen.getByRole('alert').textContent).toContain('The scan failed: network down');
  });

  it('does not guess at a reason it was not given', () => {
    setup({ isError: true, error: undefined });

    expect(screen.getByRole('alert').textContent).toContain('unknown error');
  });

  it('describes a reachable server with its latency, status and launch command', () => {
    setup({ data: [row()] });

    // The label and the port share one line, so the label is matched loosely.
    expect(screen.getAllByText(/Ollama/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Answered in 12 ms \(HTTP 200\)/)).toBeTruthy();
    expect(screen.getByText(/typical command: ollama serve/)).toBeTruthy();
    expect(screen.getByText('Use this')).toBeTruthy();
  });

  it('offers nothing to use for a port that did not answer, and shows its reason', () => {
    setup({ data: [row({ reachable: false, error: 'ECONNREFUSED' })] });

    expect(screen.getByText(/ECONNREFUSED/)).toBeTruthy();
    expect(screen.queryByText('Use this')).toBeNull();
  });

  it('says No answer when an unreachable port gave no reason at all', () => {
    setup({ data: [row({ reachable: false, error: undefined })] });

    expect(screen.getByText(/No answer/)).toBeTruthy();
  });

  it('marks an already-configured server instead of offering it again', () => {
    setup({ data: [row({ configured: true })] });

    expect(screen.getByText('already configured')).toBeTruthy();
    expect(screen.queryByText('Use this')).toBeNull();
  });

  it('hands the chosen row to the panel, and disables the button while it is being saved', () => {
    const { onUse } = setup({ data: [row()] }, { using: true });
    const button = screen.getByText('Use this') as HTMLButtonElement;

    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    // Disabled, so nothing is handed over while a previous choice is still saving.
    expect(onUse).not.toHaveBeenCalled();
  });

  it('hands the chosen row to the panel when idle', () => {
    const { onUse } = setup({ data: [row()] });

    fireEvent.click(screen.getByText('Use this'));

    expect(onUse).toHaveBeenCalledWith(row());
  });

  it('rescans and closes on request', () => {
    const { mutate, onClose } = setup({ data: [] });
    mutate.mockClear();

    fireEvent.click(screen.getByText('Rescan'));
    expect(mutate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
