import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ChatMessage, ChatSession } from '@lofiaistudio/shared';
import { createChatSessionRecord } from '@/lib/services/chatService';
import { TextHistoryTab } from './TextHistoryTab';

const { chat } = vi.hoisted(() => ({
  chat: {
    sessions: {} as Record<string, ChatMessage[]>,
    sessionMeta: {} as Record<string, ChatSession>,
    currentSessionId: null as string | null,
    setCurrentSession: vi.fn(),
    hydrateFromServer: vi.fn(async () => {}),
    renameSession: vi.fn(async () => {}),
    deleteSession: vi.fn(async () => {}),
    branchSession: vi.fn(async () => 'branch-1'),
  },
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof chat) => unknown) => selector(chat),
}));

const pushToast = vi.fn();
vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector: (state: unknown) => unknown) => selector({ pushToast }),
}));

vi.mock('../ChatFolderManager', () => ({ ChatFolderManager: () => <div>FOLDERS</div> }));
vi.mock('@/lib/services/chatService', () => ({ createChatSessionRecord: vi.fn(async () => {}) }));

function session(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 'abcdef12',
    name: 'New Chat',
    modelId: '',
    pinnedMessageIds: [],
    tags: [],
    messageCount: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function message(content: string): ChatMessage {
  return { id: 'm1', role: 'user', content, timestamp: new Date() };
}

/**
 * The Studio-wide scope, stubbed rather than fetched.
 *
 * These are presentation tests: they render one part with a hand-built store, so the ambient scope is
 * supplied here instead of behind a QueryClientProvider. `h.scope` is mutable, which is how the
 * scoping tests flip the scope without re-mounting.
 */
const h = vi.hoisted(() => ({
  scope: { scopeId: '', label: 'All projects', visible: (_record: unknown) => true },
}));

vi.mock('../../shared/useProjectScope', () => ({
  useProjectScope: () => ({
    projects: [],
    scopeId: h.scope.scopeId,
    effectiveScopeId: h.scope.scopeId,
    project: undefined,
    label: h.scope.label,
    setScopeId: () => {},
    isVisible: h.scope.visible,
    createProjectId: 'project-internal',
  }),
}));

describe('TextHistoryTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.sessions = { abcdef12: [message('Hello World')] };
    chat.sessionMeta = { abcdef12: session() };
    chat.currentSessionId = null;
    URL.createObjectURL = vi.fn(() => 'blob:mock') as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
  });

  it('lists sessions with their title and preview', () => {
    render(<TextHistoryTab onOpenChat={vi.fn()} />);

    expect(screen.getByText('Hello World')).toBeTruthy();
    expect(screen.getByText(/1 session/)).toBeTruthy();
  });

  it('filters by the search box', () => {
    chat.sessions = {
      abcdef12: [message('Hello World')],
      ffffff99: [message('Unrelated topic')],
    };
    chat.sessionMeta = {
      abcdef12: session({ id: 'abcdef12' }),
      ffffff99: session({ id: 'ffffff99' }),
    };
    render(<TextHistoryTab onOpenChat={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Search history'), { target: { value: 'unrelated' } });

    expect(screen.getByText('Unrelated topic')).toBeTruthy();
    expect(screen.queryByText('Hello World')).toBeNull();
  });

  it('resumes a session and returns to chat', () => {
    const onOpenChat = vi.fn();
    render(<TextHistoryTab onOpenChat={onOpenChat} />);

    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));

    expect(chat.setCurrentSession).toHaveBeenCalledWith('abcdef12');
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('renames a session', async () => {
    render(<TextHistoryTab onOpenChat={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    const input = screen.getByLabelText('Session name');
    fireEvent.change(input, { target: { value: 'Qwythos tests' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(chat.renameSession).toHaveBeenCalledWith('abcdef12', 'Qwythos tests'));
  });

  it('branches a session', async () => {
    const onOpenChat = vi.fn();
    render(<TextHistoryTab onOpenChat={onOpenChat} />);

    fireEvent.click(screen.getByRole('button', { name: 'Branch' }));

    await waitFor(() => expect(chat.branchSession).toHaveBeenCalledWith('abcdef12'));
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('deletes a session', async () => {
    render(<TextHistoryTab onOpenChat={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(chat.deleteSession).toHaveBeenCalledWith('abcdef12'));
    expect(pushToast).toHaveBeenCalledWith('Session deleted');
  });

  it('exports the sessions as JSON', () => {
    render(<TextHistoryTab onOpenChat={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }));

    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('toggles the folder manager', () => {
    render(<TextHistoryTab onOpenChat={vi.fn()} />);

    expect(screen.queryByText('FOLDERS')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Folders' }));

    expect(screen.getByText('FOLDERS')).toBeTruthy();
  });

  it('shows the empty state with no sessions', () => {
    chat.sessions = {};
    chat.sessionMeta = {};
    render(<TextHistoryTab onOpenChat={vi.fn()} />);

    expect(screen.getByText('No chat sessions yet. Start a new chat to begin.')).toBeTruthy();
  });

  it('shows "No matches" when the search filters everything out', () => {
    render(<TextHistoryTab onOpenChat={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Search history'), { target: { value: 'zzz' } });

    expect(screen.getByText('No matches.')).toBeTruthy();
  });

  describe('project scope', () => {
    beforeEach(() => {
      h.scope.scopeId = 'project-lofiaistudio';
      h.scope.label = 'LoFi AI Studio';
      h.scope.visible = (record) => (record as { projectId?: string } | null)?.projectId === 'project-lofiaistudio';
    });

    afterEach(() => {
      h.scope.scopeId = '';
      h.scope.label = 'All projects';
      h.scope.visible = () => true;
    });

    it('lists and counts only the sessions in scope', () => {
      chat.sessionMeta = {
        mine: session({ id: 'mine', name: 'Mine', projectId: 'project-lofiaistudio' }),
        other: session({ id: 'other', name: 'Other', projectId: 'project-aiclip' }),
      };
      render(<TextHistoryTab onOpenChat={vi.fn()} />);

      expect(screen.getByText(/1 session in LoFi AI Studio/)).toBeTruthy();
      expect(screen.getByText('Mine')).toBeTruthy();
      expect(screen.queryByText('Other')).toBeNull();
    });

    it('names the scope when it hides every session', () => {
      chat.sessionMeta = { other: session({ id: 'other', projectId: 'project-aiclip' }) };
      render(<TextHistoryTab onOpenChat={vi.fn()} />);

      // The install is not empty; the *scope* is. The caption says which, so nobody reads data loss.
      expect(screen.queryByText('No chat sessions yet. Start a new chat to begin.')).toBeNull();
      expect(screen.getByText(/No conversations in LoFi AI Studio/)).toBeTruthy();
    });
  });

  it('imports sessions from a JSON file', async () => {
    const { container } = render(<TextHistoryTab onOpenChat={vi.fn()} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([JSON.stringify({ sessions: [{ id: 'x1', name: 'Imported', modelId: '' }] })], 'conv.json');

    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(createChatSessionRecord).toHaveBeenCalledWith({ id: 'x1', name: 'Imported', modelId: '' }),
    );
    expect(chat.hydrateFromServer).toHaveBeenCalled();
  });

  it('rejects an invalid JSON import', async () => {
    const { container } = render(<TextHistoryTab onOpenChat={vi.fn()} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    fireEvent.change(input, { target: { files: [new File(['not json'], 'bad.json')] } });

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Invalid JSON file'));
    expect(createChatSessionRecord).not.toHaveBeenCalled();
  });

  it('cancels a rename with Escape', () => {
    render(<TextHistoryTab onOpenChat={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.keyDown(screen.getByLabelText('Session name'), { key: 'Escape' });

    expect(screen.queryByLabelText('Session name')).toBeNull();
    expect(chat.renameSession).not.toHaveBeenCalled();
  });

  it('closes the folder manager', () => {
    render(<TextHistoryTab onOpenChat={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Folders' }));

    fireEvent.click(screen.getByRole('button', { name: 'Hide folders' }));

    expect(screen.queryByText('FOLDERS')).toBeNull();
  });
});
