import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ResourceRow } from './ResourceRow';

/**
 * A resource bar.
 *
 * The number and the bar have to agree: a 78 % figure beside a bar drawn at the wrong width is the
 * kind of thing only noticed when the numbers stop matching what Task Manager says.
 */
describe('ResourceRow', () => {
  it('shows the label, the figure and a bar of that width', () => {
    const { container } = render(<ResourceRow label="CPU" pct={78} fill="bg-[var(--accent)]" />);

    expect(screen.getByText('CPU')).toBeTruthy();
    expect(screen.getByText('78%')).toBeTruthy();
    // The track is the flex item; the child with `h-full` is the fill.
    const bar = container.querySelector('.h-full') as HTMLDivElement;
    expect(bar.style.width).toBe('78%');
    expect(bar.className).toContain('bg-[var(--accent)]');
  });

  it('draws an empty bar at zero', () => {
    const { container } = render(<ResourceRow label="GPU" pct={0} fill="bg-red-500" />);

    expect(screen.getByText('0%')).toBeTruthy();
    expect((container.querySelector('.h-full') as HTMLDivElement).style.width).toBe('0%');
  });
});
