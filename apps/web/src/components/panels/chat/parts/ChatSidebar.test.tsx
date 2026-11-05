import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ChatMessage, ChatSession } from '@lofiaistudio/shared';
import { ChatSidebar } from './ChatSidebar';

const { chat } = vi.hoisted(() => ({
  chat: {
    sessionMeta: {} as Record<string, ChatSession>,
    sessions: {} as Record<string, ChatMessage[]>,
    currentSessionId: null as string | null,
    pinnedSessionIds: [] as string[],
    setCurrentSession: vi.fn(),
    togglePinnedSession: vi.fn(),
    createSession: vi.fn(),
  },
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof chat) => unknown) => selector(chat),
}));

function session(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 's1',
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

describe('ChatSidebar', () => {
  beforeEach(() => {
    chat.sessionMeta = {};
    chat.sessions = {};
    chat.currentSessionId = null;
    chat.pinnedSessionIds = [];
    chat.setCurrentSession.mockReset();
    chat.togglePinnedSession.mockReset();
    chat.createSession.mockReset();
  });

  it('starts a new chat', () => {
    render(<ChatSidebar onViewAll={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /New chat/ }));

    expect(chat.createSession).toHaveBeenCalledTimes(1);
  });

  it('groups sessions into Pinned, Today and Earlier', () => {
    chat.sessionMeta = {
      pinned: session({ id: 'pinned', name: 'Qwythos tests', updatedAt: '2020-01-01T00:00:00.000Z' }),
      today: session({ id: 'today' }),
      old: session({ id: 'old', updatedAt: '2020-01-01T00:00:00.000Z' }),
    };
    chat.sessions = { today: [message('Hello World')] };
    chat.pinnedSessionIds = ['pinned'];

    render(<ChatSidebar onViewAll={vi.fn()} />);

    expect(screen.getByText('Pinned')).toBeTruthy();
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('Earlier')).toBeTruthy();
    expect(screen.getByText('Qwythos tests')).toBeTruthy();
    expect(screen.getByText('Hello World')).toBeTruthy();
  });

  it('selects a session when its row is clicked', () => {
    chat.sessionMeta = { s1: session({ id: 's1' }) };
    render(<ChatSidebar onViewAll={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /s1/ }));

    expect(chat.setCurrentSession).toHaveBeenCalledWith('s1');
  });

  it('pins and unpins a session', () => {
    chat.sessionMeta = { s1: session({ id: 's1' }) };
    const { rerender } = render(<ChatSidebar onViewAll={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Pin session' }));
    expect(chat.togglePinnedSession).toHaveBeenCalledWith('s1');

    chat.pinnedSessionIds = ['s1'];
    rerender(<ChatSidebar onViewAll={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Unpin session' })).toBeTruthy();
  });

  it('jumps to the full history through the view-all row', () => {
    chat.sessionMeta = { s1: session({ id: 's1' }), s2: session({ id: 's2' }) };
    const onViewAll = vi.fn();
    render(<ChatSidebar onViewAll={onViewAll} />);

    fireEvent.click(screen.getByRole('button', { name: /View all 2/ }));

    expect(onViewAll).toHaveBeenCalledTimes(1);
  });

  it('shows an empty hint with no sessions', () => {
    render(<ChatSidebar onViewAll={vi.fn()} />);

    expect(screen.getByText('No conversations yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /View all/ })).toBeNull();
  });

  it('marks the open session as current', () => {
    chat.sessionMeta = { s1: session({ id: 's1' }) };
    chat.currentSessionId = 's1';
    render(<ChatSidebar onViewAll={vi.fn()} />);

    expect(screen.getByRole('button', { name: /s1/ }).getAttribute('aria-current')).toBe('true');
  });

  describe('project scope', () => {
    beforeEach(() => {
      // Scoped to one project: the fake resolver admits the sessions that belong to it.
      h.scope.scopeId = 'project-lofiaistudio';
      h.scope.label = 'LoFi AI Studio';
      h.scope.visible = (record) => (record as { projectId?: string } | null)?.projectId === 'project-lofiaistudio';
    });

    afterEach(() => {
      h.scope.scopeId = '';
      h.scope.label = 'All projects';
      h.scope.visible = () => true;
    });

    it('lists only the sessions the scope allows, and counts only those', () => {
      chat.sessionMeta = {
        mine: session({ id: 'mine', projectId: 'project-lofiaistudio' }),
        other: session({ id: 'other', projectId: 'project-aiclip' }),
      };
      render(<ChatSidebar onViewAll={vi.fn()} />);

      expect(screen.getByRole('button', { name: /mine/ })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /other/ })).toBeNull();
      // The count follows the rows: "View all 2" over one listed session would be a lie.
      expect(screen.getByRole('button', { name: /View all 1/ })).toBeTruthy();
    });

    it('says the scope hid everything rather than that nothing exists', () => {
      chat.sessionMeta = { other: session({ id: 'other', projectId: 'project-aiclip' }) };
      render(<ChatSidebar onViewAll={vi.fn()} />);

      // "No conversations yet." would read as an empty install, and that is the wrong conclusion.
      expect(screen.queryByText('No conversations yet.')).toBeNull();
      expect(screen.getByText(/No conversations in LoFi AI Studio/)).toBeTruthy();
    });
  });
});
