import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { VideoGeneratingTile } from './VideoGeneratingTile';

/**
 * The in-flight placeholder.
 *
 * There is no progress channel behind a video render (`POST /api/video/*` answers in one response),
 * so the tile reports elapsed time instead of inventing a step counter — and it has to keep that
 * clock honest past a minute, because a Wan render is measured in minutes.
 */
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('VideoGeneratingTile', () => {
  it('starts at zero and ticks in seconds', () => {
    render(<VideoGeneratingTile />);
    expect(screen.getByText('0:00')).toBeTruthy();

    act(() => void vi.advanceTimersByTime(3000));
    expect(screen.getByText('0:03')).toBeTruthy();
  });

  it('formats a multi-minute render as m:ss', () => {
    render(<VideoGeneratingTile />);

    act(() => void vi.advanceTimersByTime(125_000));

    expect(screen.getByText('2:05')).toBeTruthy();
  });

  it('names the frame count when the run asked for one', () => {
    render(<VideoGeneratingTile frames={81} />);

    expect(screen.getByText(/0:00 · 81 frames/)).toBeTruthy();
  });

  it('takes its shape from the requested size and defaults to 16:9', () => {
    const sized = render(<VideoGeneratingTile width={832} height={480} />);
    expect(screen.getByRole('status').style.aspectRatio).toBe('832 / 480');
    sized.unmount();

    render(<VideoGeneratingTile />);
    expect(screen.getByRole('status').style.aspectRatio).toBe('16 / 9');
  });

  it('stops its clock when the render finishes', () => {
    const { unmount } = render(<VideoGeneratingTile />);
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});
