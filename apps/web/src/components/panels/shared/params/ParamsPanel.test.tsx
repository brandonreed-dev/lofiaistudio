import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ParamsPanel, ParamsPill } from './ParamsPanel';

describe('ParamsPanel', () => {
  it('renders the shared header, body and footer', () => {
    render(
      <ParamsPanel onClose={() => {}} footer={<button type="button">Save as template</button>}>
        <p>body</p>
      </ParamsPanel>,
    );

    expect(screen.getByText('Parameters')).toBeTruthy();
    expect(screen.getByText('body')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save as template' })).toBeTruthy();
  });

  it('closes from the shared close button', () => {
    const onClose = vi.fn();
    render(
      <ParamsPanel onClose={onClose}>
        <p>body</p>
      </ParamsPanel>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Close parameters' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('reports the rail state on the header pill', () => {
    const onToggle = vi.fn();
    const { rerender } = render(<ParamsPill open={false} onToggle={onToggle} />);

    expect(screen.getByRole('button', { name: 'Parameters' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Parameters' }));
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(<ParamsPill open onToggle={onToggle} />);
    expect(screen.getByRole('button', { name: 'Parameters' }).getAttribute('aria-pressed')).toBe('true');
  });
});
