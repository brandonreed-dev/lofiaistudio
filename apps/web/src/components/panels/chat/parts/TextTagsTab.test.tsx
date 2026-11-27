import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ChatMessage, ChatSession } from '@lofiaistudio/shared';
import { TextTagsTab } from './TextTagsTab';

const { chat } = vi.hoisted(() => ({
  chat: {
    sessions: {} as Record<string, ChatMessage[]>,
    sessionMeta: {} as Record<string, ChatSession>,
    setCurrentSession: vi.fn(),
    removeTag: vi.fn(),
  },
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof chat) => unknown) => selector(chat),
}));

vi.mock('../../shared/useProjectScope', () => ({
  useProjectScope: () => ({ isVisible: () => true }),
}));

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'm1',
    role: 'assistant',
    content: 'Deploy notes',
    timestamp: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function session(id: string, name: string): ChatSession {
  return { id, name, modelId: 'm', createdAt: '', updatedAt: '', messageCount: 0 } as ChatSession;
}

describe('TextTagsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.sessions = {};
    chat.sessionMeta = {};
  });

  it('shows an empty state when no message has a tag', () => {
    chat.sessions = { s1: [message()] };
    chat.sessionMeta = { s1: session('s1', 'Release') };
    render(<TextTagsTab onOpenChat={() => {}} />);

    expect(screen.getByText('No tagged messages')).toBeTruthy();
  });

  it('lists tags, filters by tag, and opens the conversation', () => {
    const onOpenChat = vi.fn();
    chat.sessions = {
      s1: [message({ tags: ['focus'] })],
      s2: [message({ id: 'm2', content: 'Buy milk', tags: ['home'] })],
    };
    chat.sessionMeta = { s1: session('s1', 'Release'), s2: session('s2', 'Personal') };
    render(<TextTagsTab onOpenChat={onOpenChat} />);

    expect(screen.getByRole('button', { name: '#focus 1' })).toBeTruthy();
    expect(screen.getByText('Deploy notes')).toBeTruthy();
    expect(screen.getByText('Buy milk')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '#home 1' }));
    expect(screen.queryByText('Deploy notes')).toBeNull();
    expect(screen.getByText('Buy milk')).toBeTruthy();

    fireEvent.click(screen.getByText('Buy milk'));
    expect(chat.setCurrentSession).toHaveBeenCalledWith('s2');
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('searches message text and removes a tag', () => {
    chat.sessions = { s1: [message({ tags: ['focus', 'work'] })] };
    chat.sessionMeta = { s1: session('s1', 'Release') };
    render(<TextTagsTab onOpenChat={() => {}} />);

    fireEvent.change(screen.getByLabelText('Search tagged messages'), { target: { value: 'deploy' } });
    expect(screen.getAllByText('Deploy notes')).toHaveLength(2);

    fireEvent.click(screen.getAllByRole('button', { name: 'Remove tag focus' })[0]);
    expect(chat.removeTag).toHaveBeenCalledWith('s1', 'm1', 'focus');
  });
});
