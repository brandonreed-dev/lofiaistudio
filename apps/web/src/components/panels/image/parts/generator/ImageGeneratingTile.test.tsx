import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { ImageGeneratingTile } from './ImageGeneratingTile';

/**
 * The in-flight placeholder for images — the video tile's sibling, reporting elapsed seconds and the
 * batch size, because a batch of four otherwise looks like one slow image.
 */
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ImageGeneratingTile', () => {
  it('counts elapsed seconds', () => {
    render(<ImageGeneratingTile />);
    expect(screen.getByText('0s')).toBeTruthy();

    act(() => void vi.advanceTimersByTime(4000));

    expect(screen.getByText('4s')).toBeTruthy();
  });

  it('mentions the batch size only when it is more than one', () => {
    const single = render(<ImageGeneratingTile total={1} />);
    expect(screen.getByText('0s')).toBeTruthy();
    single.unmount();

    render(<ImageGeneratingTile total={4} />);
    expect(screen.getByText(/0s · 4 images/)).toBeTruthy();
  });

  it('takes its shape from the requested size and defaults to square', () => {
    const sized = render(<ImageGeneratingTile width={512} height={768} />);
    expect(screen.getByRole('status').style.aspectRatio).toBe('512 / 768');
    sized.unmount();

    render(<ImageGeneratingTile />);
    expect(screen.getByRole('status').style.aspectRatio).toBe('1 / 1');
  });

  it('stops its clock when the render finishes', () => {
    const { unmount } = render(<ImageGeneratingTile />);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});
