import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import type { AgentApprovalRequest } from '../agentTools/runner.js';
import { TOOL_APPROVAL_TIMEOUT_MS, createApprovalBroker } from './toolApprovals.js';

/**
 * Tests for the broker — the only thing in the build that can answer "yes" to a held tool call.
 *
 * Every case here is a way an answer can fail to arrive, and each one must end in `false`. A broker that
 * resolved `true` on a timeout, a closed tab or a duplicate click would be worse than no gate at all:
 * it would let a write run while the UI showed a button nobody pressed.
 */
function fakeSocket() {
  const listeners = new Map<string, Set<(data: unknown) => void>>();
  const sent: Array<Record<string, unknown>> = [];
  const ws = {
    send: (raw: string) => sent.push(JSON.parse(raw) as Record<string, unknown>),
    on: (event: string, listener: (data: unknown) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(listener);
    },
    off: (event: string, listener: (data: unknown) => void) => {
      listeners.get(event)?.delete(listener);
    },
  };
  return {
    ws: ws as unknown as WebSocket,
    sent,
    /** Deliver a frame the way the socket would. */
    emit: (event: string, data: unknown) => {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(data);
    },
    listenerCount: (event: string) => listeners.get(event)?.size ?? 0,
  };
}

const request: AgentApprovalRequest = {
  callId: 'call-1',
  name: 's_board',
  kind: 'studio',
  reason: '“Board task” — Add a card to the task board.',
};

/** A decision frame, the way the web sends it. */
function decision(approved: unknown, overrides: Record<string, unknown> = {}) {
  return JSON.stringify({ type: 'tool_approval', requestId: 'req-1', callId: 'call-1', approved, ...overrides });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createApprovalBroker', () => {
  it('sends the request, then resolves on the matching answer', async () => {
    const socket = fakeSocket();
    const broker = createApprovalBroker(socket.ws, { requestId: 'req-1' });

    const answer = broker.approve(request);

    expect(socket.sent[0]).toEqual({
      type: 'approval_request',
      requestId: 'req-1',
      callId: 'call-1',
      name: 's_board',
      kind: 'studio',
      reason: request.reason,
    });

    socket.emit('message', Buffer.from(decision(true)));

    await expect(answer).resolves.toBe(true);
  });

  it('reads an explicit no as no, and anything that is not `true` as no', async () => {
    const socket = fakeSocket();
    const broker = createApprovalBroker(socket.ws, { requestId: 'req-1' });

    const skipped = broker.approve(request);
    socket.emit('message', decision(false));
    await expect(skipped).resolves.toBe(false);

    // A click is a boolean; a string is a bug, and a bug must not be an approval.
    const other = broker.approve({ ...request, callId: 'call-2' });
    socket.emit(
      'message',
      JSON.stringify({ type: 'tool_approval', requestId: 'req-1', callId: 'call-2', approved: 'yes' }),
    );
    await expect(other).resolves.toBe(false);
  });

  it('ignores a decision for another request or another call', async () => {
    const socket = fakeSocket();
    const broker = createApprovalBroker(socket.ws, { requestId: 'req-1', timeoutMs: 20 });

    const answer = broker.approve(request);
    socket.emit(
      'message',
      JSON.stringify({ type: 'tool_approval', requestId: 'other', callId: 'call-1', approved: true }),
    );
    socket.emit(
      'message',
      JSON.stringify({ type: 'tool_approval', requestId: 'req-1', callId: 'other', approved: true }),
    );

    // Neither matched, so the call is still waiting and the timeout decides it.
    await expect(answer).resolves.toBe(false);
  });

  it('times out into a no, and says so', async () => {
    vi.useFakeTimers();
    const socket = fakeSocket();
    const decisions: Array<[boolean, string]> = [];
    const broker = createApprovalBroker(socket.ws, {
      requestId: 'req-1',
      timeoutMs: 1_000,
      onDecision: (_request, approved, reason) => decisions.push([approved, reason]),
    });

    const answer = broker.approve(request);
    await vi.advanceTimersByTimeAsync(1_000);

    await expect(answer).resolves.toBe(false);
    expect(decisions[0]?.[0]).toBe(false);
    expect(decisions[0]?.[1]).toContain('No answer in time');
  });

  it('a closed socket answers every held call with a no rather than stranding it', async () => {
    const socket = fakeSocket();
    const broker = createApprovalBroker(socket.ws, { requestId: 'req-1' });

    const first = broker.approve(request);
    const second = broker.approve({ ...request, callId: 'call-2' });
    socket.emit('close', undefined);

    await expect(first).resolves.toBe(false);
    await expect(second).resolves.toBe(false);
  });

  it('an aborted run answers with a no', async () => {
    const socket = fakeSocket();
    const controller = new AbortController();
    const broker = createApprovalBroker(socket.ws, { requestId: 'req-1', signal: controller.signal });

    const answer = broker.approve(request);
    controller.abort();

    await expect(answer).resolves.toBe(false);
  });

  it('disposing releases held calls, stops listening, and answers later calls with no', async () => {
    const socket = fakeSocket();
    const broker = createApprovalBroker(socket.ws, { requestId: 'req-1' });

    const held = broker.approve(request);
    broker.dispose();

    await expect(held).resolves.toBe(false);
    await expect(broker.approve({ ...request, callId: 'call-2' })).resolves.toBe(false);
    // The listeners are gone, so a late click cannot reach a run that has ended.
    expect(socket.listenerCount('message')).toBe(0);
    expect(socket.listenerCount('close')).toBe(0);
  });

  it('answers with a no when the request cannot even be delivered', async () => {
    const send = vi.fn(() => {
      throw new Error('socket gone');
    });
    const ws = { send, on: vi.fn(), off: vi.fn() } as unknown as WebSocket;
    const broker = createApprovalBroker(ws, { requestId: 'req-1' });

    await expect(broker.approve(request)).resolves.toBe(false);
  });

  it('a throwing decision listener cannot change the decision', async () => {
    const socket = fakeSocket();
    const broker = createApprovalBroker(socket.ws, {
      requestId: 'req-1',
      onDecision: () => {
        throw new Error('log exploded');
      },
    });

    const answer = broker.approve(request);
    socket.emit('message', decision(true));

    await expect(answer).resolves.toBe(true);
  });

  it('waits five minutes by default, so a card left open does not end a run at once', () => {
    expect(TOOL_APPROVAL_TIMEOUT_MS).toBe(5 * 60_000);
  });
});
