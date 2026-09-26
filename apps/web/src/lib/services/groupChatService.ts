import type {
  GroupChatMessage,
  GroupChatServerRequest,
  GroupJudgeDecisionInfo,
} from '@lofiaistudio/shared';
import { getAuthToken } from '@/lib/authToken';

/**
 * Network layer for multi-agent group chat. `GroupChatPanel` calls
 * `openGroupChatStream` instead of talking to `WebSocket` directly (keeps the
 * panel I/O-free and the transport unit-testable).
 */

/** Payload sent to the `/ws` `group_chat` channel. */
export type GroupChatStreamRequest = GroupChatServerRequest['payload'];

/** `group_turn` event: one agent starting or finishing a turn. */
export interface GroupTurnInfo {
  roomId: string;
  agentId: string;
  agentName: string;
  round: number;
  totalRounds: number;
  turnIndex: number;
  totalAgents: number;
  status: 'started' | 'completed';
  /** Which half of a Judge & Jury room the speaker belongs to. */
  phase?: 'judge' | 'jury';
  /** Id of the placeholder message for this turn (tokens attach to it). */
  messageId: string;
  /** Final turn content — only present on `completed`. */
  content?: string;
}

/** `group_token` event: one streamed token for a turn's message. */
export interface GroupTokenInfo {
  roomId: string;
  agentId: string;
  messageId: string;
  token: string;
}

/** Callbacks delivered as the group orchestration progresses. */
export interface GroupChatStreamCallbacks {
  onTurnStarted: (turn: GroupTurnInfo) => void;
  onTurnCompleted: (turn: GroupTurnInfo) => void;
  onToken: (tokenInfo: GroupTokenInfo) => void;
  /** Judge & Jury only: the Judge picked the next speaker (or stopped). */
  onJudgeDecision?: (decision: GroupJudgeDecisionInfo) => void;
  onFinished: (finalMessages: GroupChatMessage[]) => void;
  onError: (message: string) => void;
  /** Always invoked once the socket closes (after finish/error or drop). */
  onClose?: () => void;
}

/**
 * Opens a WebSocket group-chat session to `/ws` and dispatches orchestration
 * events. Returns a `dispose` function the caller should invoke on unmount.
 */
export function openGroupChatStream(
  request: GroupChatStreamRequest,
  callbacks: GroupChatStreamCallbacks
): () => void {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  // Auth-enabled servers close tokenless /ws connections (same as chat).
  const token = getAuthToken();
  const query = token ? `?token=${encodeURIComponent(token)}` : '';
  const ws = new WebSocket(`${protocol}://${window.location.host}/ws${query}`);
  let settled = false;

  ws.onopen = () => {
    ws.send(JSON.stringify({ type: 'group_chat', payload: request }));
  };

  ws.onmessage = (event) => {
    const data: {
      type?: string;
      payload?: Record<string, unknown>;
      error?: unknown;
      finalMessages?: unknown;
    } = JSON.parse(event.data);

    if (data.type === 'group_turn' && data.payload) {
      const turn = data.payload as unknown as GroupTurnInfo;
      if (turn.status === 'completed') {
        callbacks.onTurnCompleted(turn);
      } else {
        callbacks.onTurnStarted(turn);
      }
      return;
    }

    if (data.type === 'group_token' && data.payload) {
      callbacks.onToken(data.payload as unknown as GroupTokenInfo);
      return;
    }

    if (data.type === 'group_judge_decision' && data.payload) {
      callbacks.onJudgeDecision?.(data.payload as unknown as GroupJudgeDecisionInfo);
      return;
    }

    if (data.type === 'group_finished') {
      settled = true;
      callbacks.onFinished((data.payload?.finalMessages ?? []) as GroupChatMessage[]);
      ws.close();
      return;
    }

    if (data.type === 'error') {
      settled = true;
      callbacks.onError(String(data.error ?? 'Group chat request failed'));
      ws.close();
    }
  };

  ws.onerror = () => {
    if (settled) return;
    settled = true;
    callbacks.onError('Unable to connect to the group chat runtime.');
  };

  ws.onclose = () => {
    callbacks.onClose?.();
  };

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    try {
      ws.close();
    } catch {
      // Socket already closed.
    }
  };
}
