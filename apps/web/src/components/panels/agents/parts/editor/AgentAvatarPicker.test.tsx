import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AgentAvatarPicker } from './AgentAvatarPicker';

vi.mock('@/lib/queries/storage', () => ({
  useStorageSources: () => ({
    data: [{ id: 'lofiaistudio', label: 'LoFi AI Studio Outputs', path: '/out', exists: true, projectId: 'p' }],
  }),
  useStorageDirectory: () => ({
    data: {
      source: 'lofiaistudio',
      path: '',
      files: [
        { name: 'avatars', relativePath: 'avatars', type: 'directory', mimeCategory: 'other' },
        {
          name: 'cat.png',
          relativePath: 'cat.png',
          type: 'file',
          mimeCategory: 'image',
          mediaUrl: '/api/files/lofiaistudio/cat.png',
        },
      ],
    },
  }),
}));
vi.mock('@/lib/services/storageUpload', () => ({ uploadToStorage: vi.fn() }));

describe('AgentAvatarPicker', () => {
  it('picks an image from Storage', () => {
    const onChange = vi.fn();
    const onClose = vi.fn();
    render(<AgentAvatarPicker value={undefined} onChange={onChange} onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Use cat.png' }));

    expect(onChange).toHaveBeenCalledWith('/api/files/lofiaistudio/cat.png');
    expect(onClose).toHaveBeenCalled();
  });

  it('accepts a pasted URL and can clear the avatar', () => {
    const onChange = vi.fn();
    const onClose = vi.fn();
    render(<AgentAvatarPicker value="https://example.com/old.png" onChange={onChange} onClose={onClose} />);

    fireEvent.change(screen.getByPlaceholderText('https://…'), { target: { value: 'https://example.com/new.png' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use URL' }));
    expect(onChange).toHaveBeenCalledWith('https://example.com/new.png');

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenCalledWith(undefined);
  });

  it('lists folders so the user can browse deeper', () => {
    render(<AgentAvatarPicker value={undefined} onChange={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'avatars' })).toBeTruthy();
  });
});
