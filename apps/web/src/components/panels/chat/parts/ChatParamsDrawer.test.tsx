import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ChatParamsDrawer } from './ChatParamsDrawer';

vi.mock('./TextParamsPanel', () => ({
  TextParamsPanel: ({ onClose }: { onClose?: () => void }) => (
    <div>
      PARAMS_BODY
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Close parameters">
          close
        </button>
      )}
    </div>
  ),
}));

describe('ChatParamsDrawer', () => {
  it('renders the parameters body inside the drawer', () => {
    render(<ChatParamsDrawer onClose={vi.fn()} />);

    expect(screen.getByRole('complementary', { name: 'Parameters' })).toBeTruthy();
    expect(screen.getByText('PARAMS_BODY')).toBeTruthy();
  });

  it('closes through the close button', () => {
    const onClose = vi.fn();
    render(<ChatParamsDrawer onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Close parameters' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
