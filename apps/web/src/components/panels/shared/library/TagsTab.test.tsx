import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TagsTab } from './TagsTab';

const ENTRIES = [
  { id: 'a', label: 'Neon alley', tags: ['night', 'neon'], meta: 'sdxl' },
  { id: 'b', label: 'Soft portrait', tags: ['portrait'] },
  { id: 'c', label: 'Untagged', tags: [] },
];

function mount() {
  const onOpen = vi.fn();
  const onRemoveTag = vi.fn();
  render(
    <TagsTab
      entries={ENTRIES}
      description="Tagged items"
      emptyHint="Add a tag"
      onOpen={onOpen}
      onRemoveTag={onRemoveTag}
    />,
  );
  return { onOpen, onRemoveTag };
}

describe('TagsTab', () => {
  it('lists tags with counts and filters the entries', () => {
    mount();

    expect(screen.getByRole('button', { name: 'night (1)' })).toBeTruthy();
    expect(screen.queryByText('Untagged')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'neon (1)' }));

    expect(screen.getByText('Neon alley')).toBeTruthy();
    expect(screen.queryByText('Soft portrait')).toBeNull();
  });

  it('opens an entry and removes a tag', () => {
    const { onOpen, onRemoveTag } = mount();

    fireEvent.click(screen.getAllByRole('button', { name: 'Open' })[0]!);
    expect(onOpen).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove neon from Neon alley' }));
    expect(onRemoveTag).toHaveBeenCalledWith('a', 'neon');
  });

  it('searches labels and tags', () => {
    mount();
    fireEvent.change(screen.getByLabelText('Search tags'), { target: { value: 'portrait' } });

    expect(screen.getByText('Soft portrait')).toBeTruthy();
    expect(screen.queryByText('Neon alley')).toBeNull();
  });

  it('shows the empty state when nothing is tagged', () => {
    render(
      <TagsTab
        entries={ENTRIES.map((entry) => ({ ...entry, tags: [] }))}
        description="Tagged"
        emptyHint="Add a tag"
        onOpen={vi.fn()}
        onRemoveTag={vi.fn()}
      />,
    );
    expect(screen.getByText('No tags yet')).toBeTruthy();
  });
});
