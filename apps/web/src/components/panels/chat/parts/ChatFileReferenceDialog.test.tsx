import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { StorageFileInfo } from '@lofiaistudio/shared';
import { ChatFileReferenceDialog } from './ChatFileReferenceDialog';

const { storage } = vi.hoisted(() => ({
  storage: {
    sources: [{ id: 'lofiaistudio', label: 'LoFi AI Studio Outputs', path: '/out', exists: true }],
    files: [] as StorageFileInfo[],
  },
}));

vi.mock('@/lib/queries/storage', () => ({
  useStorageSources: () => ({ data: storage.sources }),
  useStorageDirectory: () => ({
    data: { source: 'lofiaistudio', path: '', files: storage.files },
    isLoading: false,
  }),
}));

function file(overrides: Partial<StorageFileInfo> = {}): StorageFileInfo {
  return {
    name: 'spec.md',
    path: '/out/spec.md',
    relativePath: 'spec.md',
    size: 1024,
    modifiedAt: '2026-01-01T00:00:00.000Z',
    type: 'file',
    extension: '.md',
    mimeCategory: 'text',
    ...overrides,
  };
}

describe('ChatFileReferenceDialog', () => {
  beforeEach(() => {
    storage.files = [];
  });

  it('selects a text file and adds it as a path reference', () => {
    const onAdd = vi.fn();
    const onClose = vi.fn();
    storage.files = [file()];
    render(<ChatFileReferenceDialog open onClose={onClose} onAdd={onAdd} />);

    fireEvent.click(screen.getByText('spec.md'));
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 reference' }));

    expect(onAdd).toHaveBeenCalledWith({
      sourceId: 'lofiaistudio',
      relativePath: 'spec.md',
      name: 'spec.md',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not offer a binary file', () => {
    storage.files = [file({ name: 'render.png', relativePath: 'render.png', mimeCategory: 'image' })];
    render(<ChatFileReferenceDialog open onClose={() => {}} onAdd={() => {}} />);

    expect(screen.getByText('not text')).toBeTruthy();
    expect((screen.getByText('render.png').closest('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('renders nothing while closed', () => {
    render(<ChatFileReferenceDialog open={false} onClose={() => {}} onAdd={() => {}} />);

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
