import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ChatMessage } from '@lofiaistudio/shared';
import { TextHistoryTab } from './TextHistoryTab';
import * as chatService from '@/lib/services/chatService';
import { axeViolations, describeViolations } from '@/test/axe';

const stores = vi.hoisted(() => ({
  sessions: {} as Record<string, ChatMessage[]>,
  currentSessionId: null as string | null,
  setCurrentSession: vi.fn(),
  hydrateFromServer: vi.fn(),
  pushToast: vi.fn(),
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof stores) => unknown) => selector(stores),
}));
vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector: (state: typeof stores) => unknown) => selector(stores),
}));
vi.mock('@/lib/services/chatService', () => ({
  createChatSessionRecord: vi.fn(),
  renameChatSession: vi.fn(),
  saveChatMessage: vi.fn(),
}));
vi.mock('../ChatFolderManager', () => ({
  ChatFolderManager: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div>FOLDER_STUB</div> : null),
}));

const createChatSessionRecord = vi.mocked(chatService.createChatSessionRecord);
const renameChatSession = vi.mocked(chatService.renameChatSession);
const saveChatMessage = vi.mocked(chatService.saveChatMessage);

function message(content: string, timestamp = new Date('2026-01-01T00:00:00.000Z')): ChatMessage {
  return { id: 'm1', role: 'user', content, timestamp };
}

/** The clickable row for a session, found from its truncated id. */
/**
 * The row's primary action — the button that opens the session. Rows also hold
 * Rename/Branch/Resume buttons, so the open control is a nested button rather
 * than the row container itself.
 */
function openButtonFor(sessionId: string): HTMLElement {
  const label = screen.getByText(sessionId.slice(0, 8));
  const button = label.closest('button');
  if (!button) throw new Error(`No open button found for session "${sessionId}"`);
  return button;
}

/**
 * The row while its inline rename editor is open. The session name is replaced
 * by the input, so the row has to be found from the textbox instead.
 */
function editingRow(): HTMLElement {
  const row = screen.getByRole('textbox').parentElement?.parentElement?.parentElement;
  if (!row) throw new Error('No editing row found');
  return row;
}

describe('TextHistoryTab', () => {
  let createObjectURL: ReturnType<typeof vi.fn>;
  let uuidCounter: number;

  beforeEach(() => {
    stores.sessions = {};
    stores.currentSessionId = null;
    stores.setCurrentSession.mockReset();
    stores.hydrateFromServer.mockReset();
    stores.pushToast.mockReset();

    createChatSessionRecord.mockReset();
    createChatSessionRecord.mockResolvedValue(undefined);
    renameChatSession.mockReset();
    renameChatSession.mockResolvedValue(undefined);
    saveChatMessage.mockReset();
    saveChatMessage.mockResolvedValue(undefined);

    uuidCounter = 0;
    vi.stubGlobal('crypto', { randomUUID: () => `uuid-${++uuidCounter}` });
    createObjectURL = vi.fn(() => 'blob:mock');
    URL.createObjectURL = createObjectURL as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the header and counts the sessions', () => {
    stores.sessions = { sessionA: [message('hi')] };
    const { unmount } = render(<TextHistoryTab onOpenChat={() => {}} />);
    expect(screen.getByText('Chat History')).toBeTruthy();
    expect(screen.getByText('1 session')).toBeTruthy();
    unmount();

    stores.sessions = { sessionA: [message('hi')], sessionB: [] };
    render(<TextHistoryTab onOpenChat={() => {}} />);
    expect(screen.getByText('2 sessions')).toBeTruthy();
  });

  it('shows the empty state when there is nothing to list', () => {
    render(<TextHistoryTab onOpenChat={() => {}} />);

    expect(screen.getByText('No chat sessions yet. Start a new chat to begin.')).toBeTruthy();
  });

  it('summarises each session with a preview and message count', () => {
    stores.sessions = { sessionAlpha: [message('first question'), message('second question')] };
    render(<TextHistoryTab onOpenChat={() => {}} />);

    expect(screen.getByText('sessionA')).toBeTruthy();
    expect(screen.getByText(/2 messages/)).toBeTruthy();
    expect(screen.getByText(/first question/)).toBeTruthy();
  });

  it('truncates a long preview and marks an empty session', () => {
    stores.sessions = {
      sessionAlpha: [message('x'.repeat(100))],
      sessionBravo: [],
    };
    render(<TextHistoryTab onOpenChat={() => {}} />);

    expect(screen.getByText(/x{80}\.\.\./)).toBeTruthy();
    expect(screen.getByText(/Empty session/)).toBeTruthy();
    expect(screen.getByText(/0 messages/)).toBeTruthy();
  });

  it('flags the current session', () => {
    stores.sessions = { sessionAlpha: [message('hi')] };
    stores.currentSessionId = 'sessionAlpha';
    render(<TextHistoryTab onOpenChat={() => {}} />);

    expect(screen.getByText('current')).toBeTruthy();
  });

  it('resumes a session and returns to chat', () => {
    const onOpenChat = vi.fn();
    stores.sessions = { sessionAlpha: [message('hi')] };
    render(<TextHistoryTab onOpenChat={onOpenChat} />);

    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));

    expect(stores.setCurrentSession).toHaveBeenCalledWith('sessionAlpha');
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('opens a session when its row is clicked', () => {
    const onOpenChat = vi.fn();
    stores.sessions = { sessionAlpha: [message('hi')] };
    render(<TextHistoryTab onOpenChat={onOpenChat} />);

    fireEvent.click(openButtonFor('sessionAlpha'));

    expect(stores.setCurrentSession).toHaveBeenCalledWith('sessionAlpha');
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('seeds the rename field with the truncated id and saves on Enter', async () => {
    stores.sessions = { sessionAlpha: [message('hi')] };
    render(<TextHistoryTab onOpenChat={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    const input = screen.getByRole('textbox') as HTMLInputElement;
    expect(input.value).toBe('sessionA');

    fireEvent.change(input, { target: { value: '  My Chat  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(renameChatSession).toHaveBeenCalledWith('sessionAlpha', 'My Chat'));
    await waitFor(() => expect(stores.setCurrentSession).toHaveBeenCalledWith('sessionAlpha'));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  });

  it('saves a rename on blur', async () => {
    stores.sessions = { sessionAlpha: [message('hi')] };
    render(<TextHistoryTab onOpenChat={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Blurred' } });
    fireEvent.blur(screen.getByRole('textbox'));

    await waitFor(() => expect(renameChatSession).toHaveBeenCalledWith('sessionAlpha', 'Blurred'));
  });

  it('keeps the editor open for a blank rename', () => {
    stores.sessions = { sessionAlpha: [message('hi')] };
    render(<TextHistoryTab onOpenChat={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });

    expect(renameChatSession).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox')).toBeTruthy();
  });

  it('abandons a rename on Escape', () => {
    stores.sessions = { sessionAlpha: [message('hi')] };
    render(<TextHistoryTab onOpenChat={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Discarded' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });

    expect(renameChatSession).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('closes the editor even when the rename fails', async () => {
    renameChatSession.mockRejectedValue(new Error('offline'));
    stores.sessions = { sessionAlpha: [message('hi')] };
    render(<TextHistoryTab onOpenChat={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Nope' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });

    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(stores.setCurrentSession).not.toHaveBeenCalled();
  });

  it('does not switch sessions while renaming', () => {
    stores.sessions = { sessionAlpha: [message('hi')] };
    render(<TextHistoryTab onOpenChat={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.click(editingRow());

    expect(stores.setCurrentSession).not.toHaveBeenCalled();
  });

  it('hides Branch for a session with no messages', () => {
    stores.sessions = { sessionBravo: [] };
    render(<TextHistoryTab onOpenChat={() => {}} />);

    expect(screen.queryByRole('button', { name: 'Branch' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
  });

  it('branches a session, copying its messages', async () => {
    const onOpenChat = vi.fn();
    stores.sessions = { sessionAlpha: [message('one'), message('two')] };
    render(<TextHistoryTab onOpenChat={onOpenChat} />);

    fireEvent.click(screen.getByRole('button', { name: 'Branch' }));

    await waitFor(() => expect(createChatSessionRecord).toHaveBeenCalledTimes(1));
    expect(createChatSessionRecord).toHaveBeenCalledWith({
      id: 'uuid-1',
      name: 'Branch of sessionA',
      modelId: '',
      branchParentId: 'sessionAlpha',
      branchRootId: 'sessionAlpha',
    });

    await waitFor(() => expect(saveChatMessage).toHaveBeenCalledTimes(2));
    expect(saveChatMessage).toHaveBeenCalledWith('uuid-1', expect.objectContaining({ id: 'uuid-2', content: 'one' }));
    expect(saveChatMessage).toHaveBeenCalledWith('uuid-1', expect.objectContaining({ id: 'uuid-3', content: 'two' }));

    await waitFor(() => expect(stores.setCurrentSession).toHaveBeenCalledWith('uuid-1'));
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('still opens the branch when copying fails', async () => {
    createChatSessionRecord.mockRejectedValue(new Error('offline'));
    const onOpenChat = vi.fn();
    stores.sessions = { sessionAlpha: [message('one')] };
    render(<TextHistoryTab onOpenChat={onOpenChat} />);

    fireEvent.click(screen.getByRole('button', { name: 'Branch' }));

    await waitFor(() => expect(stores.setCurrentSession).toHaveBeenCalledWith('uuid-1'));
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('toggles the folder manager', () => {
    render(<TextHistoryTab onOpenChat={() => {}} />);

    expect(screen.queryByText('FOLDER_STUB')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Folders' }));
    expect(screen.getByText('FOLDER_STUB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Hide Folders' }));
    expect(screen.queryByText('FOLDER_STUB')).toBeNull();
  });

  it('exports the sessions as JSON', async () => {
    stores.sessions = { sessionAlpha: [message('hi')] };
    render(<TextHistoryTab onOpenChat={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0]![0] as Blob;
    const parsed = JSON.parse(await blob.text()) as { sessions: Record<string, unknown[]> };
    expect(parsed.sessions.sessionAlpha).toHaveLength(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock');
  });

  it('imports sessions from a JSON file', async () => {
    const file = new File(
      [
        JSON.stringify({
          sessions: [{ id: 'imported', name: 'Imported', modelId: 'gemma3', createdAt: 'a', updatedAt: 'b' }],
        }),
      ],
      'conversations.json',
      { type: 'application/json' },
    );
    render(<TextHistoryTab onOpenChat={() => {}} />);

    fireEvent.change(screen.getByLabelText('Import JSON'), { target: { files: [file] } });

    await waitFor(() =>
      expect(createChatSessionRecord).toHaveBeenCalledWith({
        id: 'imported',
        name: 'Imported',
        modelId: 'gemma3',
        createdAt: 'a',
        updatedAt: 'b',
      }),
    );
    await waitFor(() => expect(stores.hydrateFromServer).toHaveBeenCalledTimes(1));
  });

  it('toasts when the imported file is not valid JSON', async () => {
    const file = new File(['definitely not json'], 'broken.json', { type: 'application/json' });
    render(<TextHistoryTab onOpenChat={() => {}} />);

    fireEvent.change(screen.getByLabelText('Import JSON'), { target: { files: [file] } });

    await waitFor(() => expect(stores.pushToast).toHaveBeenCalledWith('Invalid JSON file'));
    expect(createChatSessionRecord).not.toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    render(<TextHistoryTab onOpenChat={() => {}} />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
