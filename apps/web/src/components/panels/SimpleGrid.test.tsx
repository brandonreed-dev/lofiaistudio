import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SimpleGrid } from './SimpleGrid';

/** The placeholder grid behind the unbuilt panels: one card per item, keyed by id. */
describe('SimpleGrid', () => {
  it('renders a card per item with its title, body, meta and icon', () => {
    render(
      <SimpleGrid
        items={[
          {
            id: 'a',
            title: 'Reports',
            body: 'Weekly summaries',
            meta: 'Coming soon',
            icon: <svg data-testid="icon-a" />,
          },
          { id: 'b', title: 'Posts', body: 'Drafted content', meta: 'Planned', icon: <svg data-testid="icon-b" /> },
        ]}
      />,
    );

    expect(screen.getByText('Reports')).toBeTruthy();
    expect(screen.getByText('Weekly summaries')).toBeTruthy();
    expect(screen.getByText('Coming soon')).toBeTruthy();
    expect(screen.getByText('Posts')).toBeTruthy();
    expect(screen.getByTestId('icon-a')).toBeTruthy();
    expect(screen.getByTestId('icon-b')).toBeTruthy();
  });

  it('renders an empty grid for no items', () => {
    const { container } = render(<SimpleGrid items={[]} />);

    expect(container.firstElementChild?.children).toHaveLength(0);
  });
});
