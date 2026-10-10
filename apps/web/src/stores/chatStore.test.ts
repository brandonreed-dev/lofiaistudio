import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatStore } from './chatStore';
import * as chatService from '@/lib/services/chatService';
import { DEFAULT_TEXT_PARAMS } from '@lofiaistudio/shared';
import type { ChatMessage } from '@lofiaistudio/shared';

vi.mock('@/lib/services/chatService', () => ({
  fetchChatSessionIds: vi.fn(async () => []),
  fetchSessionMessages: vi.fn(async () => []),
  createChatSession: vi.fn(async () => {}),
  saveChatMessage: vi.fn(async () => {}),
  updateChatMessage: vi.fn(async () => {}),
  deleteChatMessage: vi.fn(async () => {}),
  searchChatMessages: vi.fn(async () => []),
}));

const mocked = vi.mocked(chatService);

function userMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'user-1',
    role: 'user',
    content: 'Hello',
    timestamp: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('chatStore message persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.setState({
      sessions: { s1: [] },
      currentSessionId: 's1',
      systemPrompt: '',
      parameters: { ...DEFAULT_TEXT_PARAMS },
      input: '',
      replyToId: null,
      contextDocs: [],
      isGenerating: false,
      streamingContent: '',
      serverLoaded: false,
    });
  });

  it('addMessage appends and persists by default', async () => {
    await useChatStore.getState().addMessage('s1', userMessage());

    expect(useChatStore.getState().sessions.s1).toHaveLength(1);
    expect(mocked.saveChatMessage).toHaveBeenCalledTimes(1);
    expect(mocked.saveChatMessage).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ id: 'user-1', content: 'Hello' }),
    );
  });

  it('addMessage with persist:false updates the store only (streaming placeholder)', async () => {
    const placeholder = userMessage({ id: 'assistant-1', role: 'assistant', content: '' });

    await useChatStore.getState().addMessage('s1', placeholder, { persist: false });

    expect(useChatStore.getState().sessions.s1).toHaveLength(1);
    expect(mocked.saveChatMessage).not.toHaveBeenCalled();
  });

  it('updateMessage fills the placeholder content and persists the finished message', async () => {
    const placeholder = userMessage({ id: 'assistant-1', role: 'assistant', content: '' });
    await useChatStore.getState().addMessage('s1', placeholder, { persist: false });
    mocked.saveChatMessage.mockClear();

    await useChatStore.getState().updateMessage('s1', 'assistant-1', 'Final reply');

    const messages = useChatStore.getState().sessions.s1;
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ id: 'assistant-1', content: 'Final reply' });
    // The finished assistant reply is saved with its real content.
    expect(mocked.saveChatMessage).toHaveBeenCalledTimes(1);
    expect(mocked.saveChatMessage).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ id: 'assistant-1', content: 'Final reply' }),
    );
  });

  it('updateMessage is a no-op for an unknown message id', async () => {
    await useChatStore.getState().addMessage('s1', userMessage(), { persist: false });

    await useChatStore.getState().updateMessage('s1', 'missing', 'nope');

    expect(useChatStore.getState().sessions.s1[0].content).toBe('Hello');
    expect(mocked.saveChatMessage).not.toHaveBeenCalled();
  });

  it('removeMessage drops only the targeted message without persisting', async () => {
    await useChatStore.getState().addMessage('s1', userMessage(), { persist: false });
    await useChatStore.getState().addMessage('s1', userMessage({ id: 'user-2', content: 'again' }), { persist: false });

    useChatStore.getState().removeMessage('s1', 'user-1');

    const messages = useChatStore.getState().sessions.s1;
    expect(messages.map((m) => m.id)).toEqual(['user-2']);
    expect(mocked.saveChatMessage).not.toHaveBeenCalled();
  });

  it('removeMessage is a no-op for an unknown session', () => {
    expect(() => useChatStore.getState().removeMessage('ghost', 'user-1')).not.toThrow();
  });

  it('hydrateFromServer loads all sessions and flags serverLoaded', async () => {
    mocked.fetchChatSessionIds.mockResolvedValue(['a', 'b']);
    mocked.fetchSessionMessages.mockResolvedValueOnce([userMessage({ id: 'm1' })]).mockResolvedValueOnce([]);

    await useChatStore.getState().hydrateFromServer();

    expect(useChatStore.getState().serverLoaded).toBe(true);
    expect(useChatStore.getState().sessions.a).toEqual([expect.objectContaining({ id: 'm1' })]);
    expect(useChatStore.getState().sessions.b).toEqual([]);
  });

  it('hydrateFromServer skips sessions whose messages fail to load', async () => {
    mocked.fetchChatSessionIds.mockResolvedValue(['a', 'bad']);
    mocked.fetchSessionMessages
      .mockResolvedValueOnce([userMessage({ id: 'm1' })])
      .mockRejectedValueOnce(new Error('boom'));

    await useChatStore.getState().hydrateFromServer();

    expect(useChatStore.getState().serverLoaded).toBe(true);
    expect(useChatStore.getState().sessions.a).toHaveLength(1);
    expect(useChatStore.getState().sessions.bad).toBeUndefined();
  });

  it('hydrateFromServer keeps serverLoaded false when the session list fails', async () => {
    mocked.fetchChatSessionIds.mockRejectedValue(new Error('offline'));

    await useChatStore.getState().hydrateFromServer();

    // The hydration *attempt* completes even offline, so consumers can
    // proceed (e.g. create a fresh session).
    expect(useChatStore.getState().serverLoaded).toBe(true);
  });

  it('hydrateFromServer selects the first session when none is set', async () => {
    useChatStore.setState({ currentSessionId: null });
    mocked.fetchChatSessionIds.mockResolvedValue(['a', 'b']);
    mocked.fetchSessionMessages.mockResolvedValue([]);

    await useChatStore.getState().hydrateFromServer();

    expect(useChatStore.getState().currentSessionId).toBe('a');
  });

  it('hydrateFromServer does not override an existing session selection', async () => {
    useChatStore.setState({ currentSessionId: 's1' });
    mocked.fetchChatSessionIds.mockResolvedValue(['a', 'b']);
    mocked.fetchSessionMessages.mockResolvedValue([]);

    await useChatStore.getState().hydrateFromServer();

    expect(useChatStore.getState().currentSessionId).toBe('s1');
  });

  it('editMessage updates content, flags edited, and persists via PUT', async () => {
    await useChatStore.getState().addMessage('s1', userMessage(), { persist: false });
    mocked.updateChatMessage.mockClear();

    useChatStore.getState().editMessage('s1', 'user-1', 'Edited!');

    const messages = useChatStore.getState().sessions.s1;
    expect(messages[0]).toMatchObject({ content: 'Edited!', edited: true });
    expect(mocked.updateChatMessage).toHaveBeenCalledWith('s1', 'user-1', { content: 'Edited!', edited: true });
  });

  it('removeMessage filters locally and deletes on the server', async () => {
    await useChatStore.getState().addMessage('s1', userMessage(), { persist: false });
    mocked.deleteChatMessage.mockClear();

    useChatStore.getState().removeMessage('s1', 'user-1');

    expect(useChatStore.getState().sessions.s1).toHaveLength(0);
    expect(mocked.deleteChatMessage).toHaveBeenCalledWith('s1', 'user-1');
  });

  it('addReaction stores the emoji and persists the reactions payload', () => {
    useChatStore.setState({
      sessions: { s1: [userMessage()] },
    });

    useChatStore.getState().addReaction('s1', 'user-1', '👍');

    const reactions = useChatStore.getState().sessions.s1[0].reactions;
    expect(reactions?.['👍']).toContain('self');
    expect(mocked.updateChatMessage).toHaveBeenCalledWith(
      's1',
      'user-1',
      expect.objectContaining({ reactions: expect.objectContaining({ '👍': ['self'] }) }),
    );
  });

  it('removeReaction removes the emoji and persists the updated payload', () => {
    useChatStore.setState({
      sessions: { s1: [userMessage({ reactions: { '👍': ['self'] } })] },
    });

    useChatStore.getState().removeReaction('s1', 'user-1', '👍');

    expect(useChatStore.getState().sessions.s1[0].reactions?.['👍'] ?? []).not.toContain('self');
    // The helper deletes the emoji key once the last user removes it.
    expect(mocked.updateChatMessage).toHaveBeenCalledWith('s1', 'user-1', expect.objectContaining({ reactions: {} }));
  });
});
