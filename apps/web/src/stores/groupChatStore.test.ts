import { beforeEach, describe, expect, it } from 'vitest';
import { useGroupChatStore } from './groupChatStore';
import { installMemoryStorage } from './shared/testStorage';
import { STORAGE_KEYS } from './shared/storageKeys';
import type { GroupChatMessage } from '@lofiaistudio/shared';

installMemoryStorage();

function message(overrides: Partial<GroupChatMessage> = {}): GroupChatMessage {
  return {
    id: 'msg-1',
    role: 'user',
    content: 'Hello room',
    timestamp: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('groupChatStore', () => {
  beforeEach(() => {
    useGroupChatStore.setState({
      rooms: {},
      currentRoomId: null,
      isGenerating: false,
      streamingContents: {},
      currentSpeakingAgentId: null,
      currentRound: 0,
      totalRounds: 0,
      turnProgress: '',
    });
    localStorage.removeItem(STORAGE_KEYS.groupChat.rooms);
  });

  it('createRoom registers and selects the room', () => {
    const roomId = useGroupChatStore.getState().createRoom('War Room', 'desc', ['a1']);

    const state = useGroupChatStore.getState();
    expect(state.rooms[roomId]).toMatchObject({ name: 'War Room', agentIds: ['a1'] });
    expect(state.currentRoomId).toBe(roomId);
  });

  it('deleteRoom removes the room and clears a matching selection', () => {
    const id = useGroupChatStore.getState().createRoom('A', '', ['a1']);
    useGroupChatStore.getState().deleteRoom(id);

    expect(useGroupChatStore.getState().rooms[id]).toBeUndefined();
    expect(useGroupChatStore.getState().currentRoomId).toBeNull();
  });

  it('addAgentToRoom / removeAgentFromRoom keep the roster tidy', () => {
    const id = useGroupChatStore.getState().createRoom('A', '', ['a1']);

    useGroupChatStore.getState().addAgentToRoom(id, 'a1');
    expect(useGroupChatStore.getState().rooms[id].agentIds).toEqual(['a1']);

    useGroupChatStore.getState().addAgentToRoom(id, 'a2');
    expect(useGroupChatStore.getState().rooms[id].agentIds).toEqual(['a1', 'a2']);

    useGroupChatStore.getState().removeAgentFromRoom(id, 'a1');
    expect(useGroupChatStore.getState().rooms[id].agentIds).toEqual(['a2']);
  });

  it('setMessageContent updates exactly the targeted message', () => {
    const id = useGroupChatStore.getState().createRoom('A', '', ['a1']);
    const store = useGroupChatStore.getState();
    store.addMessage(id, message());
    store.addMessage(id, message({ id: 'msg-2', role: 'assistant', content: '' }));

    useGroupChatStore.getState().setMessageContent(id, 'msg-2', 'streamed reply');

    const messages = useGroupChatStore.getState().rooms[id].messages;
    expect(messages[0].content).toBe('Hello room');
    expect(messages[1]).toMatchObject({ id: 'msg-2', content: 'streamed reply' });
  });

  it('removeEmptyAssistantMessages drops only empty assistant placeholders', () => {
    const id = useGroupChatStore.getState().createRoom('A', '', ['a1']);
    const store = useGroupChatStore.getState();
    store.addMessage(id, message());
    store.addMessage(id, message({ id: 'ghost', role: 'assistant', content: '' }));
    store.addMessage(id, message({ id: 'real', role: 'assistant', content: 'final' }));

    useGroupChatStore.getState().removeEmptyAssistantMessages(id);

    expect(useGroupChatStore.getState().rooms[id].messages.map((m) => m.id)).toEqual(['msg-1', 'real']);
  });

  it('removeMessage drops the targeted message only', () => {
    const id = useGroupChatStore.getState().createRoom('A', '', ['a1']);
    useGroupChatStore.getState().addMessage(id, message());
    useGroupChatStore.getState().addMessage(id, message({ id: 'msg-2' }));

    useGroupChatStore.getState().removeMessage(id, 'msg-1');

    expect(useGroupChatStore.getState().rooms[id].messages.map((m) => m.id)).toEqual(['msg-2']);
  });

  it('updateRoomFromServer replaces the message list with server truth', () => {
    const id = useGroupChatStore.getState().createRoom('A', '', ['a1']);
    useGroupChatStore.getState().addMessage(id, message());

    useGroupChatStore.getState().updateRoomFromServer(id, [message({ id: 'srv-1' })]);

    expect(useGroupChatStore.getState().rooms[id].messages.map((m) => m.id)).toEqual(['srv-1']);
  });

  it('persists rooms to localStorage and hydrates them back with revived dates', () => {
    const id = useGroupChatStore.getState().createRoom('Persisted', '', ['a1']);
    useGroupChatStore.getState().addMessage(id, message());

    const raw = localStorage.getItem(STORAGE_KEYS.groupChat.rooms);
    expect(raw).toBeTruthy();

    // Simulate a fresh app boot: reset in-memory state, rehydrate.
    useGroupChatStore.setState({ rooms: {}, currentRoomId: null });
    useGroupChatStore.getState().hydrateRooms();

    const state = useGroupChatStore.getState();
    expect(state.rooms[id]).toBeDefined();
    expect(state.rooms[id].name).toBe('Persisted');
    expect(state.rooms[id].createdAt).toBeInstanceOf(Date);
    expect(state.rooms[id].messages[0].timestamp).toBeInstanceOf(Date);
    expect(state.rooms[id].messages[0].content).toBe('Hello room');
    // Selection falls back to the first hydrated room.
    expect(state.currentRoomId).toBe(id);
  });

  it('updateRoomFromServer persists the final messages too', () => {
    const id = useGroupChatStore.getState().createRoom('A', '', ['a1']);

    useGroupChatStore.getState().updateRoomFromServer(id, [message({ id: 'srv-1' })]);

    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.groupChat.rooms)!);
    expect(raw[id].messages.map((m: GroupChatMessage) => m.id)).toEqual(['srv-1']);
  });

  it('multi-streaming slice keys by message id', () => {
    const store = useGroupChatStore.getState();
    store.appendStreamingContentFor('msg-9', 'He');
    store.appendStreamingContentFor('msg-9', 'llo');
    expect(useGroupChatStore.getState().streamingContents['msg-9']).toBe('Hello');

    useGroupChatStore.getState().setStreamingContentFor('msg-9', '');
    expect(useGroupChatStore.getState().streamingContents['msg-9']).toBe('');

    useGroupChatStore.getState().clearStreamingContents();
    expect(useGroupChatStore.getState().streamingContents).toEqual({});
  });
});
