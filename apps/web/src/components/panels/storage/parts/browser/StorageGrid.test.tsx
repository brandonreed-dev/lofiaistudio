import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { StorageFileInfo } from '@lofiaistudio/shared';
import { StorageGrid } from './StorageGrid';
import type { StorageEntryHandlers } from '../../types';

/**
 * The storage grid.
 *
 * A card's name is the button that opens it, so the caption's checkbox and the menu stay siblings of
 * one control rather than nesting. The thumbnail is the honest one: it uses the server's `mediaUrl`
 * when there is one, falls back to the type icon when there is not, and drops back to the icon when an
 * image fails to load — never a broken frame, and never an `<img>` pointed at a URL the server did not
 * offer.
 */
function file(overrides: Partial<StorageFileInfo> = {}): StorageFileInfo {
  return {
    name: 'cat.png',
    path: '/data/cat.png',
    relativePath: 'cat.png',
    size: 2048,
    modifiedAt: '2026-10-15T09:00:00.000Z',
    type: 'file',
    extension: '.png',
    mimeCategory: 'image',
    ...overrides,
  };
}

function handlers(overrides: Partial<StorageEntryHandlers> = {}): StorageEntryHandlers {
  return {
    onToggleCheck: vi.fn(),
    onPrimary: vi.fn(),
    onDownload: vi.fn(),
    onCopyPath: vi.fn(),
    onHandoff: vi.fn(),
    onDelete: vi.fn(),
    isChecked: () => false,
    isSelected: () => false,
    vectorState: () => undefined,
    ...overrides,
  };
}

function setup(files: StorageFileInfo[], state: Partial<StorageEntryHandlers> = {}) {
  const h = handlers(state);
  const view = render(<StorageGrid files={files} handlers={h} />);
  return { ...h, ...view };
}

describe('StorageGrid', () => {
  it('shows the server-provided thumbnail for a file that has one', () => {
    setup([file({ mediaUrl: '/api/files/src/cat.png' })]);

    const image = screen.getByAltText('cat.png') as HTMLImageElement;
    expect(image.getAttribute('src')).toBe('/api/files/src/cat.png');
  });

  it('falls back to the type icon when the server offers no URL', () => {
    const { container } = setup([file({ mediaUrl: undefined })]);

    expect(screen.queryByAltText('cat.png')).toBeNull();
    expect(container.querySelector('svg')).toBeTruthy();
  });

  it('drops a broken thumbnail back to the icon instead of showing a broken frame', () => {
    setup([file({ mediaUrl: '/api/files/src/gone.png' })]);

    fireEvent.error(screen.getByAltText('cat.png'));

    expect(screen.queryByAltText('cat.png')).toBeNull();
  });

  it('draws a folder as a folder, never as an image', () => {
    setup([file({ name: 'renders', path: '/data/renders', type: 'directory', extension: '', mimeCategory: 'other' })]);

    expect(screen.queryByAltText('renders')).toBeNull();
    expect(screen.getAllByText('DIR').length).toBeGreaterThan(0);
  });

  it('opens the entry from the thumbnail tile', () => {
    const { container, onPrimary } = setup([file({ mediaUrl: '/api/files/src/cat.png' })]);

    fireEvent.click(container.querySelector('img')!.closest('button')!);

    expect(onPrimary).toHaveBeenCalledWith(file({ mediaUrl: '/api/files/src/cat.png' }));
  });

  it('opens the entry from its name button', () => {
    const { onPrimary } = setup([file()]);

    fireEvent.click(screen.getByText('cat.png'));

    expect(onPrimary).toHaveBeenCalledWith(file());
  });

  it('ticks the bulk checkbox from the handler, not from its own state', () => {
    const { onToggleCheck } = setup([file()], { isChecked: () => true });

    const checkbox = screen.getByLabelText('Select cat.png') as HTMLInputElement;
    expect(checkbox.checked).toBe(true);

    fireEvent.click(checkbox);
    expect(onToggleCheck).toHaveBeenCalledWith(file());
  });

  it('marks the entry the detail rail is showing', () => {
    const plain = setup([file()]);
    const plainCard = plain.container.firstElementChild!.firstElementChild!;
    expect(plainCard.className).not.toContain('border-[var(--accent)]');
    plain.unmount();

    const selected = setup([file()], { isSelected: () => true });
    expect(selected.container.firstElementChild!.firstElementChild!.className).toContain('border-[var(--accent)]');
  });

  it('labels a file with its extension and size, and says when it is indexed', () => {
    setup([file()], { vectorState: () => ({ stale: true, collectionIds: ['c1', 'c2'] }) });

    expect(screen.getByText('PNG · 2 KB')).toBeTruthy();
    // The badge explains itself in its title — the amber state is "indexed, but the file moved on".
    expect(screen.getByTitle(/Indexed in 2 collection\(s\), but the file has changed since/)).toBeTruthy();
  });

  it('shows no index badge for a file that is not indexed', () => {
    setup([file()]);

    expect(screen.queryByTitle(/Indexed in/)).toBeNull();
  });
});
