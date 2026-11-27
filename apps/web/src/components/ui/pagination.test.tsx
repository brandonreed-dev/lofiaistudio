import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Pagination, pageCountFor, pageSlice } from './pagination';

describe('pagination helpers', () => {
  it('counts pages without ever returning zero', () => {
    expect(pageCountFor(0, 10)).toBe(1);
    expect(pageCountFor(1, 10)).toBe(1);
    expect(pageCountFor(10, 10)).toBe(1);
    expect(pageCountFor(11, 10)).toBe(2);
    expect(pageCountFor(25, 10)).toBe(3);
  });

  it('clamps a stale page to the last page rather than rendering nothing', () => {
    const items = Array.from({ length: 25 }, (_, index) => index);

    expect(pageSlice(items, 1, 10)).toEqual({ rows: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], page: 1 });
    expect(pageSlice(items, 3, 10)).toEqual({ rows: [20, 21, 22, 23, 24], page: 3 });
    expect(pageSlice(items, 99, 10)).toEqual({ rows: [20, 21, 22, 23, 24], page: 3 });
    expect(pageSlice(items, 0, 10).page).toBe(1);
  });
});

describe('Pagination', () => {
  it('renders nothing for a single page', () => {
    const { container } = render(<Pagination page={1} pageCount={1} onPage={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('moves to the previous and next page and disables the ends', () => {
    const onPage = vi.fn();
    render(<Pagination page={2} pageCount={3} onPage={onPage} label="Test pages" />);

    fireEvent.click(screen.getByRole('button', { name: /Previous/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));

    expect(onPage.mock.calls).toEqual([[1], [3]]);
    expect(screen.getByText('Page 2 of 3')).toBeTruthy();
  });
});
