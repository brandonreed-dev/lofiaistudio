import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ChatFolderManager } from './ChatFolderManager';
import * as chatService from '@/lib/services/chatService';
import { axeViolations, describeViolations } from '@/test/axe';

vi.mock('@/lib/services/chatService', () => ({
  fetchChatFolders: vi.fn(async () => []),
  createChatFolder: vi.fn(async () => {}),
  deleteChatFolder: vi.fn(async () => {}),
}));

const fetchChatFolders = vi.mocked(chatService.fetchChatFolders);
const createChatFolder = vi.mocked(chatService.createChatFolder);
const deleteChatFolder = vi.mocked(chatService.deleteChatFolder);

function nameInput(): HTMLInputElement {
  return screen.getByPlaceholderText('Folder name') as HTMLInputElement;
}

function addButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement;
}

/** Types a folder name and clicks Add. */
function addFolder(name: string) {
  fireEvent.change(nameInput(), { target: { value: name } });
  fireEvent.click(addButton());
}

describe('ChatFolderManager', () => {
  beforeEach(() => {
    fetchChatFolders.mockReset();
    fetchChatFolders.mockResolvedValue([]);
    createChatFolder.mockReset();
    createChatFolder.mockResolvedValue(undefined);
    deleteChatFolder.mockReset();
    deleteChatFolder.mockResolvedValue(undefined);
    vi.stubGlobal('crypto', { randomUUID: () => 'generated-id' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders nothing when closed', () => {
    const { container } = render(<ChatFolderManager isOpen={false} onClose={() => {}} onRefresh={() => {}} />);

    expect(container.innerHTML).toBe('');
  });

  it('shows the empty state when there are no folders', () => {
    render(<ChatFolderManager isOpen onClose={() => {}} onRefresh={() => {}} />);

    expect(screen.getByText('Folders')).toBeTruthy();
    expect(screen.getByText('Create folders and organize your chat sessions.')).toBeTruthy();
    expect(screen.getByText('No folders yet.')).toBeTruthy();
  });

  it('closes when the dismiss control is pressed', () => {
    const onClose = vi.fn();
    render(<ChatFolderManager isOpen onClose={onClose} onRefresh={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: '✕' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores Add when the name is blank', () => {
    render(<ChatFolderManager isOpen onClose={() => {}} onRefresh={() => {}} />);

    addFolder('   ');

    expect(createChatFolder).not.toHaveBeenCalled();
  });

  it('creates a folder with a trimmed name and a generated id', async () => {
    render(<ChatFolderManager isOpen onClose={() => {}} onRefresh={() => {}} />);

    addFolder('  Work  ');

    await waitFor(() => expect(createChatFolder).toHaveBeenCalledTimes(1));
    expect(createChatFolder).toHaveBeenCalledWith({ id: 'generated-id', name: 'Work', sessionIds: [] });
  });

  it('clears the input and refreshes after adding', async () => {
    const onRefresh = vi.fn();
    render(<ChatFolderManager isOpen onClose={() => {}} onRefresh={onRefresh} />);

    addFolder('Work');

    await waitFor(() => expect(nameInput().value).toBe(''));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
  });

  it('renders the folders the server returns, with their session counts', async () => {
    fetchChatFolders.mockResolvedValue([
      { id: 'f1', name: 'Work', sessionIds: ['s1', 's2'] },
      { id: 'f2', name: 'Personal', sessionIds: [] },
    ]);
    render(<ChatFolderManager isOpen onClose={() => {}} onRefresh={() => {}} />);

    addFolder('trigger-reload');

    await waitFor(() => expect(screen.getByText('Work')).toBeTruthy());
    expect(screen.getByText('Personal')).toBeTruthy();
    expect(screen.getByText('2 sessions')).toBeTruthy();
    expect(screen.getByText('0 sessions')).toBeTruthy();
  });

  it('deletes a folder and refreshes', async () => {
    fetchChatFolders.mockResolvedValue([{ id: 'f1', name: 'Work', sessionIds: [] }]);
    const onRefresh = vi.fn();
    render(<ChatFolderManager isOpen onClose={() => {}} onRefresh={onRefresh} />);

    addFolder('trigger-reload');
    await waitFor(() => expect(screen.getByText('Work')).toBeTruthy());
    onRefresh.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Delete folder' }));

    await waitFor(() => expect(deleteChatFolder).toHaveBeenCalledWith('f1'));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
  });

  it('keeps the previous list when loading fails', async () => {
    fetchChatFolders.mockRejectedValue(new Error('offline'));
    const onRefresh = vi.fn();
    render(<ChatFolderManager isOpen onClose={() => {}} onRefresh={onRefresh} />);

    addFolder('Work');

    // The create still succeeds and the panel still asks the parent to refresh;
    // only the list reload is swallowed.
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
    expect(screen.getByText('No folders yet.')).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    render(<ChatFolderManager isOpen onClose={() => {}} onRefresh={() => {}} />);

    // `document.body`: the manager portals its dialog (see `test/axe.ts`).
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
