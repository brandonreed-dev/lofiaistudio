import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { openChatStream, type ChatStreamRequest, type ChatStreamCallbacks } from '@/lib/services/chatService';
import { installMemoryStorage } from '@/stores/shared/testStorage';

/**
 * A controllable WebSocket double. `openChatStream` assigns `onopen/onmessage/
 * onerror/onclose` on the instance, so each test drives those handlers to
 * simulate the server streaming back tokens and eventually completing.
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
  CONNECTING = 0;
  OPEN = 1;
  CLOSED = 3;
  constructor(url: string) {
    this.url = url;
    captured.push(this);
  }
}

function lastSocket(): MockWebSocket {
  return captured[captured.length - 1]!;
}

const baseRequest: ChatStreamRequest = {
  modelId: 'gemma3',
  agentId: 'agent-1',
  messages: [{ role: 'user', content: 'hi' }],
  params: { temperature: 0.7 },
  systemPrompt: 'you are helpful',
  requestId: 'req-1',
};

describe('openChatStream', () => {
  beforeEach(() => {
    captured.length = 0;
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('appends the auth session token to the /ws url when one is stored', () => {
    installMemoryStorage();
    window.localStorage.setItem('localai-auth-token', 'secret-token');
    try {
      openChatStream(baseRequest, { onToken: vi.fn(), onComplete: vi.fn(), onError: vi.fn() });
      // Auth-enabled servers close tokenless /ws connections, so the token
      // must ride along with the upgrade request.
      expect(lastSocket().url).toBe('ws://localhost:3000/ws?token=secret-token');
    } finally {
      window.localStorage.removeItem('localai-auth-token');
    }
  });

  it('opens a websocket to /ws and sends the chat payload on open', () => {
    const callbacks: ChatStreamCallbacks = {
      onToken: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
    };

    openChatStream(baseRequest, callbacks);

    const socket = lastSocket();
    expect(socket.url).toBe('ws://localhost:3000/ws');

    socket.onopen!();
    expect(socket.send).toHaveBeenCalledTimes(1);
    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({ type: 'chat', payload: baseRequest })
    );
  });

  it('forwards the selected provider so the server can disambiguate the model', () => {
    const callbacks: ChatStreamCallbacks = {
      onToken: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
    };
    const request: ChatStreamRequest = { ...baseRequest, provider: 'ollama' };

    openChatStream(request, callbacks);

    const socket = lastSocket();
    socket.onopen!();
    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({ type: 'chat', payload: { ...baseRequest, provider: 'ollama' } })
    );
  });

  it('forwards each token message to onToken', () => {
    const callbacks: ChatStreamCallbacks = {
      onToken: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
    };
    openChatStream(baseRequest, callbacks);
    const socket = lastSocket();

    socket.onmessage!({ data: JSON.stringify({ type: 'token', token: 'Hel' }) });
    socket.onmessage!({ data: JSON.stringify({ type: 'token', token: 'lo ' }) });

    expect(callbacks.onToken).toHaveBeenCalledTimes(2);
    expect(callbacks.onToken).toHaveBeenNthCalledWith(1, 'Hel');
    expect(callbacks.onToken).toHaveBeenNthCalledWith(2, 'lo ');
  });

  it('completes the stream with the assembled content and closes the socket', () => {
    const callbacks: ChatStreamCallbacks = {
      onToken: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
    };
    openChatStream(baseRequest, callbacks);
    const socket = lastSocket();

    socket.onmessage!({ data: JSON.stringify({ type: 'complete', content: 'Hello' }) });

    expect(callbacks.onComplete).toHaveBeenCalledWith('Hello');
    expect(callbacks.onError).not.toHaveBeenCalled();
    expect(socket.close).toHaveBeenCalled();
  });

  it('ignores token/complete events belonging to a different requestId', () => {
    const callbacks: ChatStreamCallbacks = {
      onToken: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
    };
    openChatStream(baseRequest, callbacks);
    const socket = lastSocket();

    // The server tags every event with the requestId it belongs to; events
    // for other in-flight requests must not touch this stream's callbacks.
    socket.onmessage!({ data: JSON.stringify({ type: 'token', requestId: 'other-req', token: 'nope' }) });
    socket.onmessage!({ data: JSON.stringify({ type: 'complete', requestId: 'other-req', content: 'nope' }) });
    socket.onmessage!({ data: JSON.stringify({ type: 'error', requestId: 'other-req', error: 'nope' }) });
    // Matching events still go through.
    socket.onmessage!({ data: JSON.stringify({ type: 'token', requestId: 'req-1', token: 'yes' }) });

    expect(callbacks.onToken).toHaveBeenCalledTimes(1);
    expect(callbacks.onToken).toHaveBeenCalledWith('yes');
    expect(callbacks.onComplete).not.toHaveBeenCalled();
    expect(callbacks.onError).not.toHaveBeenCalled();
  });

  it('coerces missing token/content to empty strings rather than crashing', () => {
    const callbacks: ChatStreamCallbacks = {
      onToken: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
    };
    openChatStream(baseRequest, callbacks);
    const socket = lastSocket();

    socket.onmessage!({ data: JSON.stringify({ type: 'token' }) });
    socket.onmessage!({ data: JSON.stringify({ type: 'complete' }) });

    expect(callbacks.onToken).toHaveBeenCalledWith('');
    expect(callbacks.onComplete).toHaveBeenCalledWith('');
  });

  it('reports an error message and closes on an `error` message type', () => {
    const callbacks: ChatStreamCallbacks = {
      onToken: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
    };
    openChatStream(baseRequest, callbacks);
    const socket = lastSocket();

    socket.onmessage!({ data: JSON.stringify({ type: 'error', error: 'model exploded' }) });

    expect(callbacks.onError).toHaveBeenCalledWith('model exploded');
    expect(callbacks.onComplete).not.toHaveBeenCalled();
    expect(socket.close).toHaveBeenCalled();
  });

  it('reports a connection error on a transport-level websocket error', () => {
    const callbacks: ChatStreamCallbacks = {
      onToken: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
      onClose: vi.fn(),
    };
    openChatStream(baseRequest, callbacks);
    const socket = lastSocket();

    socket.onerror!(new Event('error'));

    expect(callbacks.onError).toHaveBeenCalledWith('Unable to connect to the local chat runtime.');
    // Transport errors don't close the socket themselves; onClose fires later.
    socket.onclose!();
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
  });

  it('invokes the onClose callback when the socket closes', () => {
    const onClose = vi.fn();
    openChatStream(baseRequest, { onToken: vi.fn(), onComplete: vi.fn(), onError: vi.fn(), onClose });
    const socket = lastSocket();

    socket.onclose!();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('dispose closes the socket and is idempotent', () => {
    const dispose = openChatStream(baseRequest, {
      onToken: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
    });
    const socket = lastSocket();

    expect(socket.close).not.toHaveBeenCalled();
    dispose();
    expect(socket.close).toHaveBeenCalledTimes(1);
    dispose();
    expect(socket.close).toHaveBeenCalledTimes(1);
  });
});
