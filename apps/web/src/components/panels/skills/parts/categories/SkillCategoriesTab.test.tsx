import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SkillCategoriesTab } from './SkillCategoriesTab';
import type { SkillEntry } from '../../types';

/**
 * The categories tab.
 *
 * A category is not a stored row — it exists because a skill uses it — so the tab is a grouping over
 * the real skills, ordered by how many belong to it. The mock's "New category" button is deliberately
 * absent: a category with no skills would be a setting with no effect.
 */
function entry(name: string, category: string, runs: number): SkillEntry {
  return {
    skill: { id: name.toLowerCase(), name, category, description: '', cost: 'Free', enabled: true } as never,
    stats: { runs } as never,
    associations: {} as never,
    availability: {} as never,
    editedSinceVersion: false,
    isStarred: false,
  };
}

describe('SkillCategoriesTab', () => {
  it('says nothing is installed rather than showing an empty grid', () => {
    render(<SkillCategoriesTab entries={[]} onSelectCategory={vi.fn()} />);

    expect(screen.getByText('No skills installed yet.')).toBeTruthy();
  });

  it('counts each category\u2019s skills and runs, biggest first', () => {
    render(
      <SkillCategoriesTab
        entries={[entry('Summarise', 'Text', 2), entry('Extract', 'Text', 3), entry('Resize', 'Media', 1)]}
        onSelectCategory={vi.fn()}
      />,
    );

    const counts = screen.getAllByText(/^[0-9]+$/).map((node) => node.textContent);
    expect(counts).toEqual(['2', '1']);
    expect(screen.getByText('Summarise, Extract')).toBeTruthy();
    expect(screen.getByText('Resize')).toBeTruthy();
  });

  it('says how many skills it did not name', () => {
    render(
      <SkillCategoriesTab
        entries={[entry('A', 'Text', 0), entry('B', 'Text', 0), entry('C', 'Text', 0), entry('D', 'Text', 0)]}
        onSelectCategory={vi.fn()}
      />,
    );

    expect(screen.getByText('A, B, C +1 more')).toBeTruthy();
  });

  it('groups a skill with no category under Uncategorised', () => {
    render(<SkillCategoriesTab entries={[entry('Loose', '', 1)]} onSelectCategory={vi.fn()} />);

    expect(screen.getByText('Uncategorised')).toBeTruthy();
  });

  it('spells a single run correctly and pluralises the rest', () => {
    const { unmount } = render(
      <SkillCategoriesTab entries={[entry('A', 'One', 1), entry('B', 'Many', 5)]} onSelectCategory={vi.fn()} />,
    );

    expect(screen.getByText('1 run this week')).toBeTruthy();
    expect(screen.getByText('5 runs this week')).toBeTruthy();
    unmount();
  });

  it('hands the chosen category to the panel', () => {
    const onSelectCategory = vi.fn();
    render(<SkillCategoriesTab entries={[entry('Summarise', 'Text', 2)]} onSelectCategory={onSelectCategory} />);

    fireEvent.click(screen.getByText('View skills →'));

    expect(onSelectCategory).toHaveBeenCalledWith('Text');
  });
});
