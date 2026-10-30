import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createChatFolder,
  createChatSession,
  createChatSessionRecord,
  deleteChatFolder,
  deleteChatMessage,
  deleteChatSession,
  fetchChatFolders,
  fetchChatSessionIds,
  fetchChatSessions,
  fetchSessionMessages,
  openChatStream,
  sendToolApproval,
  renameChatSession,
  saveChatMessage,
  searchChatMessages,
  summarizeChatSession,
  updateChatMessage,
  updateChatSession,
  type ChatStreamCallbacks,
  type ChatStreamRequest,
} from '@/lib/services/chatService';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { apiFail, apiOk, http, installMsw, server } from '@/test/msw';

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
  /** A real socket is OPEN (1) once `onopen` has fired; `sendToolApproval` checks it. */
  readyState = 1;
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
    expect(socket.send).toHaveBeenCalledWith(JSON.stringify({ type: 'chat', payload: baseRequest }));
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
      JSON.stringify({ type: 'chat', payload: { ...baseRequest, provider: 'ollama' } }),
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

  it('maps the two tool frames onto one event shape, and tags them with the request', () => {
    const onToolCall = vi.fn();
    const callbacks: ChatStreamCallbacks = { onToken: vi.fn(), onComplete: vi.fn(), onError: vi.fn(), onToolCall };
    openChatStream(baseRequest, callbacks);
    const socket = lastSocket();

    socket.onmessage!({
      data: JSON.stringify({ type: 'tool_call', requestId: 'req-1', callId: 'call-1', name: 's_text_summarise' }),
    });
    socket.onmessage!({
      data: JSON.stringify({
        type: 'tool_result',
        requestId: 'req-1',
        callId: 'call-1',
        name: 's_text_summarise',
        status: 'failed',
        durationMs: 12,
        error: 'mailbox refused',
      }),
    });
    // A frame for another request never reaches this stream's callbacks.
    socket.onmessage!({ data: JSON.stringify({ type: 'tool_call', requestId: 'other', callId: 'x', name: 'x' }) });

    expect(onToolCall).toHaveBeenCalledTimes(2);
    expect(onToolCall).toHaveBeenNthCalledWith(1, {
      callId: 'call-1',
      name: 's_text_summarise',
      status: 'started',
    });
    expect(onToolCall).toHaveBeenNthCalledWith(2, {
      callId: 'call-1',
      name: 's_text_summarise',
      status: 'failed',
      durationMs: 12,
      error: 'mailbox refused',
    });
  });

  it('defaults a malformed tool frame rather than emitting undefined fields', () => {
    // A frame is JSON from a socket: the shape is not guaranteed. The row still has to render.
    const onToolCall = vi.fn();
    openChatStream(baseRequest, { onToken: vi.fn(), onComplete: vi.fn(), onError: vi.fn(), onToolCall });
    const socket = lastSocket();

    socket.onmessage!({ data: JSON.stringify({ type: 'tool_result', requestId: 'req-1' }) });

    expect(onToolCall).toHaveBeenCalledWith({ callId: '', name: 'tool', status: 'completed' });
  });

  it('carries a held-call request to its callback, defaulting what it cannot read', () => {
    const onApprovalRequest = vi.fn();
    openChatStream(baseRequest, { onToken: vi.fn(), onComplete: vi.fn(), onError: vi.fn(), onApprovalRequest });
    const socket = lastSocket();

    socket.onmessage!({
      data: JSON.stringify({
        type: 'approval_request',
        requestId: 'req-1',
        callId: 'c1',
        name: 's_board',
        kind: 'workflow',
        reason: 'Runs a workflow.',
      }),
    });
    // A malformed frame still has to produce something a card can render.
    socket.onmessage!({ data: JSON.stringify({ type: 'approval_request', requestId: 'req-1' }) });

    expect(onApprovalRequest).toHaveBeenNthCalledWith(1, {
      requestId: 'req-1',
      callId: 'c1',
      name: 's_board',
      kind: 'workflow',
      reason: 'Runs a workflow.',
    });
    expect(onApprovalRequest).toHaveBeenNthCalledWith(2, {
      requestId: 'req-1',
      callId: '',
      name: 'tool',
      kind: 'studio',
      reason: expect.any(String),
    });
  });

  it('answers the held call on the socket that opened the stream', () => {
    openChatStream(baseRequest, { onToken: vi.fn(), onComplete: vi.fn(), onError: vi.fn() });
    const socket = lastSocket();
    socket.onopen!();

    expect(sendToolApproval('req-1', 'c1', true)).toBe(true);
    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({ type: 'tool_approval', requestId: 'req-1', callId: 'c1', approved: true }),
    );
  });

  it('refuses to answer when the stream is gone, rather than pretending it did', () => {
    // Nothing open for this request at all.
    expect(sendToolApproval('nobody', 'c1', true)).toBe(false);

    openChatStream(baseRequest, { onToken: vi.fn(), onComplete: vi.fn(), onError: vi.fn() });
    const socket = lastSocket();
    socket.onopen!();
    // A closing socket cannot carry the answer either.
    socket.readyState = 2;

    expect(sendToolApproval('req-1', 'c1', true)).toBe(false);
    // The chat frame went out on open; no decision was appended after it.
    expect(socket.send.mock.calls.map((call) => String(call[0])).join('')).not.toContain('tool_approval');
  });

  it('forgets the stream once the request completes or is disposed', () => {
    const dispose = openChatStream(baseRequest, { onToken: vi.fn(), onComplete: vi.fn(), onError: vi.fn() });
    lastSocket().onopen!();
    lastSocket().onmessage!({ data: JSON.stringify({ type: 'complete', content: 'done' }) });
    expect(sendToolApproval('req-1', 'c1', true)).toBe(false);

    openChatStream(baseRequest, { onToken: vi.fn(), onComplete: vi.fn(), onError: vi.fn() });
    lastSocket().onopen!();
    dispose();
    expect(sendToolApproval('req-1', 'c1', false)).toBe(false);
  });

  it('carries a skill approval and a skipped tool result', () => {
    const onApprovalRequest = vi.fn();
    const onToolCall = vi.fn();
    openChatStream(baseRequest, {
      onToken: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
      onApprovalRequest,
      onToolCall,
    });
    const socket = lastSocket();

    socket.onmessage!({
      data: JSON.stringify({
        type: 'approval_request',
        requestId: 'req-1',
        callId: 'c2',
        name: 's_mail',
        kind: 'skill',
      }),
    });
    // A held call the user (or a timeout) skipped: it reaches the trace as a skip, not a completion.
    socket.onmessage!({
      data: JSON.stringify({
        type: 'tool_result',
        requestId: 'req-1',
        callId: 'c2',
        name: 's_mail',
        status: 'skipped',
        reason: 'The call was not approved.',
      }),
    });

    expect(onApprovalRequest).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'skill', reason: expect.any(String) }),
    );
    expect(onToolCall).toHaveBeenCalledWith({
      callId: 'c2',
      name: 's_mail',
      status: 'skipped',
      reason: 'The call was not approved.',
    });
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

describe('chatService REST helpers', () => {
  installMsw();

  /** Captures the JSON body the server receives for a write. */
  function captureBody(method: 'post' | 'put', path: string) {
    const captured: { value: Record<string, unknown> | null } = { value: null };
    server.use(
      http[method](path, async ({ request }) => {
        captured.value = (await request.json()) as Record<string, unknown>;
        return apiOk(null);
      }),
    );
    return captured;
  }

  it('maps the session list down to ids', async () => {
    server.use(http.get('/api/chat/sessions', () => apiOk([{ id: 's1' }, { id: 's2' }])));

    await expect(fetchChatSessionIds()).resolves.toEqual(['s1', 's2']);
  });

  it('reads the full session records', async () => {
    const sessions = [{ id: 's1', name: 'Qwythos tests', messageCount: 2 }];
    server.use(http.get('/api/chat/sessions', () => apiOk(sessions)));

    await expect(fetchChatSessions()).resolves.toEqual(sessions);
  });

  it('updates session metadata', async () => {
    const captured = captureBody('put', '/api/chat/sessions/s1');

    await updateChatSession('s1', { name: 'Renamed' });

    expect(captured.value).toEqual({ name: 'Renamed' });
  });

  it('deletes a session', async () => {
    server.use(http.delete('/api/chat/sessions/s1', () => apiOk(true)));

    await expect(deleteChatSession('s1')).resolves.toBeUndefined();
  });

  it("reads a session's messages", async () => {
    const messages = [{ id: 'm1', role: 'user', content: 'hi' }];
    server.use(http.get('/api/chat/sessions/s1/messages', () => apiOk(messages)));

    await expect(fetchSessionMessages('s1')).resolves.toEqual(messages);
  });

  it('creates a session with server-side timestamps', async () => {
    const captured = captureBody('post', '/api/chat/sessions');

    await createChatSession('s1');

    expect(captured.value).toMatchObject({ id: 's1', name: 'New Chat', modelId: '' });
    expect(typeof captured.value!.createdAt).toBe('string');
    expect(captured.value!.updatedAt).toBe(captured.value!.createdAt);
  });

  it('serializes a Date timestamp when saving a message', async () => {
    const captured = captureBody('post', '/api/chat/sessions/s1/messages');

    await saveChatMessage('s1', {
      id: 'm1',
      role: 'user',
      content: 'hi',
      timestamp: new Date('2026-01-01T00:00:00.000Z'),
    });

    expect(captured.value).toMatchObject({ id: 'm1', content: 'hi' });
    expect(captured.value!.timestamp).toBe('2026-01-01T00:00:00.000Z');
  });

  it('passes an already-serialized timestamp through untouched', async () => {
    const captured = captureBody('post', '/api/chat/sessions/s1/messages');

    await saveChatMessage('s1', { id: 'm1', role: 'user', content: 'hi', timestamp: '2026-02-02T00:00:00.000Z' });

    expect(captured.value!.timestamp).toBe('2026-02-02T00:00:00.000Z');
  });

  it('puts a message patch', async () => {
    const captured = captureBody('put', '/api/chat/sessions/s1/messages/m1');

    await updateChatMessage('s1', 'm1', { content: 'edited', edited: true });

    expect(captured.value).toEqual({ content: 'edited', edited: true });
  });

  it('deletes a message', async () => {
    const seen: string[] = [];
    server.use(
      http.delete('/api/chat/sessions/s1/messages/m1', ({ request }) => {
        seen.push(new URL(request.url).pathname);
        return apiOk(null);
      }),
    );

    await deleteChatMessage('s1', 'm1');

    expect(seen).toEqual(['/api/chat/sessions/s1/messages/m1']);
  });

  it('searches across all sessions by default', async () => {
    let querystring = '';
    server.use(
      http.get('/api/chat/search', ({ request }) => {
        const url = new URL(request.url);
        querystring = url.pathname + url.search;
        return apiOk([]);
      }),
    );

    await searchChatMessages('hello');

    expect(querystring).toBe('/api/chat/search?q=hello&limit=50');
  });

  it('narrows the search to a session and honours the limit', async () => {
    let querystring = '';
    server.use(
      http.get('/api/chat/search', ({ request }) => {
        const url = new URL(request.url);
        querystring = url.pathname + url.search;
        return apiOk([]);
      }),
    );

    await searchChatMessages('hello', { sessionId: 's9', limit: 5 });

    expect(querystring).toBe('/api/chat/search?q=hello&sessionId=s9&limit=5');
  });

  it('creates a session record with timestamps and branch ids', async () => {
    const captured = captureBody('post', '/api/chat/sessions');

    await createChatSessionRecord({
      id: 'b1',
      name: 'Branch of s1',
      modelId: '',
      branchParentId: 's1',
      branchRootId: 's1',
    });

    expect(captured.value).toMatchObject({
      id: 'b1',
      name: 'Branch of s1',
      modelId: '',
      branchParentId: 's1',
      branchRootId: 's1',
    });
    expect(typeof captured.value!.createdAt).toBe('string');
    expect(captured.value!.updatedAt).toBe(captured.value!.createdAt);
  });

  it('keeps supplied timestamps when importing a session', async () => {
    const captured = captureBody('post', '/api/chat/sessions');

    await createChatSessionRecord({
      id: 'i1',
      name: 'Imported',
      modelId: 'gemma3',
      createdAt: '2025-05-05T00:00:00.000Z',
      updatedAt: '2025-06-06T00:00:00.000Z',
    });

    expect(captured.value!.createdAt).toBe('2025-05-05T00:00:00.000Z');
    expect(captured.value!.updatedAt).toBe('2025-06-06T00:00:00.000Z');
  });

  it('renames a session', async () => {
    const captured = captureBody('put', '/api/chat/sessions/s1');

    await renameChatSession('s1', 'Renamed');

    expect(captured.value).toEqual({ name: 'Renamed' });
  });

  it('returns a generated summary', async () => {
    server.use(http.post('/api/chat/sessions/s1/summarize', () => apiOk({ summary: 'short version' })));

    await expect(summarizeChatSession('s1')).resolves.toBe('short version');
  });

  it('returns null when the server has no summary', async () => {
    server.use(http.post('/api/chat/sessions/s1/summarize', () => apiOk({})));

    await expect(summarizeChatSession('s1')).resolves.toBeNull();
  });

  it('lists folders', async () => {
    const folders = [{ id: 'f1', name: 'Work', sessionIds: ['s1'] }];
    server.use(http.get('/api/chat/folders', () => apiOk(folders)));

    await expect(fetchChatFolders()).resolves.toEqual(folders);
  });

  it('creates a folder', async () => {
    const captured = captureBody('post', '/api/chat/folders');

    await createChatFolder({ id: 'f1', name: 'Work', sessionIds: ['s1'] });

    expect(captured.value).toEqual({ id: 'f1', name: 'Work', sessionIds: ['s1'] });
  });

  it('deletes a folder', async () => {
    const seen: string[] = [];
    server.use(
      http.delete('/api/chat/folders/f1', ({ request }) => {
        seen.push(new URL(request.url).pathname);
        return apiOk(null);
      }),
    );

    await deleteChatFolder('f1');

    expect(seen).toEqual(['/api/chat/folders/f1']);
  });

  it('surfaces the server error message', async () => {
    server.use(http.get('/api/chat/folders', () => apiFail('folders are down', 503)));

    await expect(fetchChatFolders()).rejects.toThrow('folders are down');
  });
});
