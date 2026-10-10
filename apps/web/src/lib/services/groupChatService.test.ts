import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  openGroupChatStream,
  type GroupChatStreamRequest,
  type GroupChatStreamCallbacks,
} from '@/lib/services/groupChatService';
import { installMemoryStorage } from '@/stores/shared/testStorage';

/**
 * Controllable WebSocket double — identical harness to chatService.test.ts.
 * Each test drives onopen/onmessage/onerror/onclose to simulate the server's
 * group orchestration events.
 */
const captured: MockWebSocket[] = [];

class MockWebSocket {
  readonly url: string;
  protocol = '';
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: (() => void) | null = null;
  send = vi.fn();
  close = vi.fn();
  constructor(url: string) {
    this.url = url;
    captured.push(this);
  }
}

function lastSocket(): MockWebSocket {
  return captured[captured.length - 1]!;
}

const baseRequest: GroupChatStreamRequest = {
  roomId: 'room-1',
  messages: [{ id: 'm1', role: 'user', content: 'hi', timestamp: new Date() }],
  agents: [
    {
      id: 'agent-1',
      name: 'Alpha',
      role: 'writer',
      model: 'llama3',
      avatar: 'A',
      colorA: '#111',
      colorB: '#222',
      skillIds: [],
      workflowIds: [],
      capabilities: {
        skillRead: false,
        skillCreate: false,
        skillUpdate: false,
        skillDelete: false,
        projectRead: false,
        projectWrite: false,
      },
    },
  ],
  agentOrder: ['agent-1'],
  rounds: 2,
  systemPrompt: '',
};

function callbacks(overrides: Partial<GroupChatStreamCallbacks> = {}): GroupChatStreamCallbacks {
  return {
    onTurnStarted: vi.fn(),
    onTurnCompleted: vi.fn(),
    onToken: vi.fn(),
    onFinished: vi.fn(),
    onError: vi.fn(),
    ...overrides,
  };
}

describe('openGroupChatStream', () => {
  beforeEach(() => {
    captured.length = 0;
    installMemoryStorage();
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens a websocket to /ws (with auth token when present) and sends the group_chat payload', () => {
    window.localStorage.setItem('localai-auth-token', 'tok-7');
    try {
      const cbs = callbacks();
      openGroupChatStream(baseRequest, cbs);
      const socket = lastSocket();
      expect(socket.url).toBe('ws://localhost:3000/ws?token=tok-7');

      socket.onopen!();
      expect(socket.send).toHaveBeenCalledTimes(1);
      expect(socket.send).toHaveBeenCalledWith(JSON.stringify({ type: 'group_chat', payload: baseRequest }));
      expect(cbs.onError).not.toHaveBeenCalled();
    } finally {
      window.localStorage.removeItem('localai-auth-token');
    }
  });

  it('routes group_turn events by status (started vs completed)', () => {
    const cbs = callbacks();
    openGroupChatStream(baseRequest, cbs);
    const socket = lastSocket();

    const base = {
      roomId: 'room-1',
      agentId: 'agent-1',
      agentName: 'Alpha',
      round: 1,
      totalRounds: 2,
      turnIndex: 0,
      totalAgents: 1,
      messageId: 'msg-9',
    };
    socket.onmessage!({ data: JSON.stringify({ type: 'group_turn', payload: { ...base, status: 'started' } }) });
    socket.onmessage!({
      data: JSON.stringify({ type: 'group_turn', payload: { ...base, status: 'completed', content: 'final text' } }),
    });

    expect(cbs.onTurnStarted).toHaveBeenCalledTimes(1);
    expect(cbs.onTurnStarted).toHaveBeenCalledWith(expect.objectContaining({ status: 'started', messageId: 'msg-9' }));
    expect(cbs.onTurnCompleted).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'completed', content: 'final text' }),
    );
  });

  it('routes group_token events and group_finished with final messages', () => {
    const cbs = callbacks();
    openGroupChatStream(baseRequest, cbs);
    const socket = lastSocket();

    socket.onmessage!({
      data: JSON.stringify({
        type: 'group_token',
        payload: { roomId: 'room-1', agentId: 'agent-1', messageId: 'msg-9', token: 'he' },
      }),
    });
    socket.onmessage!({
      data: JSON.stringify({
        type: 'group_finished',
        payload: {
          roomId: 'room-1',
          finalMessages: [{ id: 'msg-9', role: 'assistant', content: 'hey', timestamp: new Date().toISOString() }],
        },
      }),
    });

    expect(cbs.onToken).toHaveBeenCalledWith(expect.objectContaining({ messageId: 'msg-9', token: 'he' }));
    expect(cbs.onFinished).toHaveBeenCalledTimes(1);
    expect(cbs.onFinished).toHaveBeenCalledWith([expect.objectContaining({ id: 'msg-9' })]);
    expect(socket.close).toHaveBeenCalled();
    expect(cbs.onError).not.toHaveBeenCalled();
  });

  it('reports errors and closes the socket', () => {
    const onClose = vi.fn();
    const cbs = callbacks({ onClose });
    openGroupChatStream(baseRequest, cbs);
    const socket = lastSocket();

    socket.onmessage!({ data: JSON.stringify({ type: 'error', error: 'Ollama adapter not connected' }) });

    expect(cbs.onError).toHaveBeenCalledWith('Ollama adapter not connected');
    expect(cbs.onFinished).not.toHaveBeenCalled();
    expect(socket.close).toHaveBeenCalled();

    socket.onclose!();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('reports a transport-level connection error once', () => {
    const cbs = callbacks();
    openGroupChatStream(baseRequest, cbs);
    const socket = lastSocket();

    socket.onerror!(new Event('error'));
    socket.onerror!(new Event('error'));

    expect(cbs.onError).toHaveBeenCalledTimes(1);
    expect(cbs.onError).toHaveBeenCalledWith('Unable to connect to the group chat runtime.');
  });

  it('dispose closes the socket and is idempotent', () => {
    const dispose = openGroupChatStream(baseRequest, callbacks());
    const socket = lastSocket();

    dispose();
    dispose();
    expect(socket.close).toHaveBeenCalledTimes(1);
  });

  it('forwards judge-jury payload fields untouched', () => {
    const cbs = callbacks();
    const request: GroupChatStreamRequest = {
      ...baseRequest,
      mode: 'judge-jury',
      judgeAgentId: 'judge-1',
      juryAgentIds: ['agent-1'],
      agentOrder: ['agent-1'],
      maxRounds: 4,
      maxTurns: 9,
    };

    openGroupChatStream(request, cbs);
    const socket = lastSocket();
    socket.onopen!();

    expect(socket.send).toHaveBeenCalledWith(JSON.stringify({ type: 'group_chat', payload: request }));
  });

  it('preserves the turn phase on group_turn events', () => {
    const cbs = callbacks();
    openGroupChatStream(baseRequest, cbs);
    const socket = lastSocket();

    socket.onmessage!({
      data: JSON.stringify({
        type: 'group_turn',
        payload: {
          roomId: 'room-1',
          agentId: 'judge-1',
          agentName: 'Nova',
          round: 1,
          totalRounds: 3,
          turnIndex: 0,
          totalAgents: 1,
          status: 'started',
          messageId: 'msg-j',
          phase: 'judge',
        },
      }),
    });

    expect(cbs.onTurnStarted).toHaveBeenCalledWith(expect.objectContaining({ phase: 'judge', agentId: 'judge-1' }));
  });

  it('routes group_judge_decision to onJudgeDecision without creating a turn', () => {
    const onJudgeDecision = vi.fn();
    const cbs = callbacks({ onJudgeDecision });
    openGroupChatStream(baseRequest, cbs);
    const socket = lastSocket();

    socket.onmessage!({
      data: JSON.stringify({
        type: 'group_judge_decision',
        payload: {
          roomId: 'room-1',
          round: 2,
          turnIndex: 3,
          action: 'speak',
          decidedAgentId: 'agent-1',
          decidedAgentName: 'Alpha',
          reason: 'needs copy',
        },
      }),
    });

    expect(onJudgeDecision).toHaveBeenCalledTimes(1);
    expect(onJudgeDecision).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'speak', decidedAgentId: 'agent-1', reason: 'needs copy' }),
    );
    expect(cbs.onTurnStarted).not.toHaveBeenCalled();
    expect(cbs.onToken).not.toHaveBeenCalled();
  });

  it('ignores group_judge_decision when no handler is registered', () => {
    const cbs = callbacks();
    openGroupChatStream(baseRequest, cbs);
    const socket = lastSocket();

    expect(() =>
      socket.onmessage!({
        data: JSON.stringify({
          type: 'group_judge_decision',
          payload: {
            roomId: 'room-1',
            round: 1,
            turnIndex: 0,
            action: 'stop',
            decidedAgentId: null,
            decidedAgentName: null,
            reason: 'done',
          },
        }),
      }),
    ).not.toThrow();
    expect(cbs.onError).not.toHaveBeenCalled();
  });
});
