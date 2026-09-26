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
      lastJudgeDecision: null,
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

describe('groupChatStore judge & jury', () => {
  beforeEach(() => {
    useGroupChatStore.setState({ rooms: {}, currentRoomId: null, lastJudgeDecision: null });
    localStorage.removeItem(STORAGE_KEYS.groupChat.rooms);
  });

  it('keeps the legacy 3-argument createRoom working as round-robin', () => {
    const id = useGroupChatStore.getState().createRoom('Legacy', '', ['a1', 'a2']);
    const room = useGroupChatStore.getState().rooms[id];

    expect(room.mode).toBe('round-robin');
    expect(room.judgeAgentId).toBeUndefined();
    expect(room.juryAgentIds).toBeUndefined();
    expect(room.maxRounds).toBeUndefined();
  });

  it('creates a judge-jury room with its judge, jury and clamped budgets', () => {
    const id = useGroupChatStore.getState().createRoom('Court', 'desc', ['judge-1', 'design-1'], {
      mode: 'judge-jury',
      judgeAgentId: 'judge-1',
      juryAgentIds: ['judge-1', 'design-1'],
      maxRounds: 99,
      maxTurns: 0,
    });
    const room = useGroupChatStore.getState().rooms[id];

    expect(room.mode).toBe('judge-jury');
    expect(room.judgeAgentId).toBe('judge-1');
    // The judge is never part of its own jury; budgets are clamped.
    expect(room.juryAgentIds).toEqual(['design-1']);
    expect(room.maxRounds).toBe(10);
    expect(room.maxTurns).toBe(1);
  });

  it('reads pre-existing rooms back as round-robin and round-trips judge-jury rooms', () => {
    const legacy = {
      'legacy-1': {
        id: 'legacy-1',
        name: 'Old room',
        description: '',
        agentIds: ['a1', 'a2'],
        messages: [],
        createdAt: new Date('2026-01-01T00:00:00.000Z').toISOString(),
        updatedAt: new Date('2026-01-01T00:00:00.000Z').toISOString(),
        systemPrompt: '',
      },
    };
    localStorage.setItem(STORAGE_KEYS.groupChat.rooms, JSON.stringify(legacy));

    useGroupChatStore.getState().hydrateRooms();
    const restoredLegacy = useGroupChatStore.getState().rooms['legacy-1'];
    expect(restoredLegacy.mode).toBe('round-robin');
    expect(restoredLegacy.judgeAgentId).toBeUndefined();
    expect(restoredLegacy.createdAt).toBeInstanceOf(Date);

    // A judge-jury room survives a fresh boot with its config intact.
    const id = useGroupChatStore.getState().createRoom('Court', '', ['judge-1', 'design-1'], {
      mode: 'judge-jury',
      judgeAgentId: 'judge-1',
      juryAgentIds: ['design-1'],
      maxRounds: 4,
      maxTurns: 8,
    });
    useGroupChatStore.setState({ rooms: {}, currentRoomId: null });
    useGroupChatStore.getState().hydrateRooms();

    const restored = useGroupChatStore.getState().rooms[id];
    expect(restored).toMatchObject({
      mode: 'judge-jury',
      judgeAgentId: 'judge-1',
      juryAgentIds: ['design-1'],
      maxRounds: 4,
      maxTurns: 8,
    });
  });

  it('switches modes and edits the judge, jury and budgets through the setters', () => {
    const id = useGroupChatStore.getState().createRoom('Room', '', ['a1', 'a2', 'a3']);
    const store = () => useGroupChatStore.getState();

    // Switching to judge-jury seeds the jury from the roster.
    store().setRoomMode(id, 'judge-jury');
    expect(store().rooms[id]).toMatchObject({
      mode: 'judge-jury',
      juryAgentIds: ['a1', 'a2', 'a3'],
      maxRounds: 3,
      maxTurns: 12,
    });

    // Choosing a judge adds it to the roster and removes it from the jury.
    store().setRoomJudge(id, 'a2');
    expect(store().rooms[id]).toMatchObject({
      judgeAgentId: 'a2',
      juryAgentIds: ['a1', 'a3'],
    });

    // A judge outside the roster is added so it can be resolved server-side.
    store().setRoomJudge(id, 'outsider');
    expect(store().rooms[id].agentIds).toContain('outsider');
    expect(store().rooms[id].juryAgentIds).toEqual(['a1', 'a3']);

    // Jury edits keep members on the roster and never include the judge.
    store().setRoomJury(id, ['a1', 'outsider', 'a3']);
    expect(store().rooms[id].agentIds).toContain('outsider');
    expect(store().rooms[id].juryAgentIds).toEqual(['a1', 'a3']);

    // Budgets are clamped to the shared limits.
    store().setRoomLimits(id, { maxRounds: 0, maxTurns: 100 });
    expect(store().rooms[id]).toMatchObject({ maxRounds: 1, maxTurns: 50 });

    // Switching back to round-robin keeps the roster but drops judge-jury fields.
    store().setRoomMode(id, 'round-robin');
    expect(store().rooms[id]).toMatchObject({ mode: 'round-robin', agentIds: ['a1', 'a2', 'a3', 'outsider'] });
  });

  it('tracks and clears the last judge decision', () => {
    expect(useGroupChatStore.getState().lastJudgeDecision).toBeNull();

    useGroupChatStore.getState().setJudgeDecision({
      agentId: 'design-1',
      agentName: 'Pixel',
      reason: 'needs wireframes',
    });
    expect(useGroupChatStore.getState().lastJudgeDecision).toEqual({
      agentId: 'design-1',
      agentName: 'Pixel',
      reason: 'needs wireframes',
    });

    useGroupChatStore.getState().setJudgeDecision(null);
    expect(useGroupChatStore.getState().lastJudgeDecision).toBeNull();
  });
});
