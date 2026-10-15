import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { axeViolations, describeViolations } from '@/test/axe';
import { ProjectResourcePicker } from './ProjectResourcePicker';

function renderPicker() {
  const onPick = vi.fn();
  const onClose = vi.fn();
  render(<ProjectResourcePicker anchor={{ left: 10, top: 10 }} onPick={onPick} onClose={onClose} />);
  return { onPick, onClose };
}

describe('ProjectResourcePicker', () => {
  it('lists every catalogue category', () => {
    renderPicker();

    expect(screen.getByText('Environments')).toBeTruthy();
    expect(screen.getByText('Containers')).toBeTruthy();
    expect(screen.getByText('Resources')).toBeTruthy();
    expect(screen.getByText('Compute')).toBeTruthy();
    expect(screen.getByText('Network')).toBeTruthy();
  });

  it('filters the rows by the query', () => {
    renderPicker();

    fireEvent.change(screen.getByLabelText('Search resources'), { target: { value: 'vector' } });

    expect(screen.getByRole('button', { name: /Vector Store/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Repository/ })).toBeNull();
    // A category whose rows are all filtered out disappears entirely.
    expect(screen.queryByText('Environments')).toBeNull();
  });

  it('reports no matches rather than an empty box', () => {
    renderPicker();

    fireEvent.change(screen.getByLabelText('Search resources'), { target: { value: 'zzzz' } });

    expect(screen.getByText('No matches')).toBeTruthy();
  });

  it('picks a row on click', () => {
    const { onPick } = renderPicker();

    fireEvent.click(screen.getByRole('button', { name: /Database/ }));

    expect(onPick).toHaveBeenCalledWith({ type: 'database', label: 'Database' });
  });

  it('picks the highlighted row on Enter and walks it with the arrow keys', () => {
    const { onPick } = renderPicker();
    const input = screen.getByLabelText('Search resources');

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });

    // Row 0 is `environment.dev`, so one step down is `environment.staging`.
    expect(onPick).toHaveBeenCalledWith({ type: 'environment.staging', label: 'Staging Environment' });
  });

  it('closes on Escape', () => {
    const { onClose } = renderPicker();

    fireEvent.keyDown(screen.getByLabelText('Search resources'), { key: 'Escape' });

    expect(onClose).toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    renderPicker();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
