import type { ChatMessage, ChatMemoryConfig, TextGenerationParams } from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { getAuthToken } from '@/lib/authToken';

/**
 * Network layer for chat session persistence. Stores call these helpers
 * instead of talking to `fetch`/`api` directly (keeps stores I/O-free).
 */

export async function fetchChatSessionIds(): Promise<string[]> {
  const sessions = await api<Array<{ id: string }>>('/api/chat/sessions');
  return sessions.map((s) => s.id);
}

export async function fetchSessionMessages(sessionId: string): Promise<ChatMessage[]> {
  return api<ChatMessage[]>(`/api/chat/sessions/${sessionId}/messages`);
}

export async function createChatSession(sessionId: string): Promise<void> {
  const now = new Date().toISOString();
  await api('/api/chat/sessions', {
    method: 'POST',
    body: JSON.stringify({ id: sessionId, name: 'New Chat', modelId: '', createdAt: now, updatedAt: now }),
  });
}

export async function saveChatMessage(sessionId: string, message: ChatMessage): Promise<void> {
  await api(`/api/chat/sessions/${sessionId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      ...message,
      timestamp: message.timestamp instanceof Date ? message.timestamp.toISOString() : message.timestamp,
    }),
  });
}

export interface ChatMessageUpdates {
  content?: string;
  edited?: boolean;
  reactions?: Record<string, string[]>;
  toolCalls?: ChatMessage['toolCalls'];
  replyToId?: string | null;
}

/** Updates an existing message (edits, reactions, tool calls). */
export async function updateChatMessage(
  sessionId: string,
  messageId: string,
  updates: ChatMessageUpdates
): Promise<void> {
  await api(`/api/chat/sessions/${sessionId}/messages/${messageId}`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  });
}

/** Deletes a single message. */
export async function deleteChatMessage(sessionId: string, messageId: string): Promise<void> {
  await api(`/api/chat/sessions/${sessionId}/messages/${messageId}`, { method: 'DELETE' });
}

export interface ChatSearchResult {
  id: string;
  sessionId: string;
  role: string;
  content: string;
  timestamp: string;
}

/** Searches messages across all sessions or within one session. */
export async function searchChatMessages(
  query: string,
  options: { sessionId?: string | null; limit?: number } = {}
): Promise<ChatSearchResult[]> {
  const url = new URL('/api/chat/search', window.location.origin);
  url.searchParams.set('q', query);
  if (options.sessionId) url.searchParams.set('sessionId', options.sessionId);
  url.searchParams.set('limit', String(options.limit ?? 50));
  return api<ChatSearchResult[]>(url.pathname + url.search);
}

// ─── Session CRUD beyond the store's minimal needs ───

export interface ChatSessionRecordPayload {
  id: string;
  name: string;
  modelId: string;
  branchParentId?: string;
  branchRootId?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** Creates a chat session record (new chats, branches, JSON import). */
export async function createChatSessionRecord(payload: ChatSessionRecordPayload): Promise<void> {
  const now = new Date().toISOString();
  await api('/api/chat/sessions', {
    method: 'POST',
    body: JSON.stringify({
      id: payload.id,
      name: payload.name,
      modelId: payload.modelId,
      branchParentId: payload.branchParentId,
      branchRootId: payload.branchRootId,
      createdAt: payload.createdAt ?? now,
      updatedAt: payload.updatedAt ?? now,
    }),
  });
}

/** Renames a chat session. */
export async function renameChatSession(sessionId: string, name: string): Promise<void> {
  await api(`/api/chat/sessions/${sessionId}`, {
    method: 'PUT',
    body: JSON.stringify({ name }),
  });
}

/** Requests an LLM-generated summary for a session. */
export async function summarizeChatSession(sessionId: string): Promise<string | null> {
  const data = await api<{ summary?: string }>(`/api/chat/sessions/${sessionId}/summarize`, {
    method: 'POST',
  });
  return data.summary ?? null;
}

// ─── Folders ───

export interface ChatFolderRecord {
  id: string;
  name: string;
  sessionIds: string[];
}

export async function fetchChatFolders(): Promise<ChatFolderRecord[]> {
  return api<ChatFolderRecord[]>('/api/chat/folders');
}

export async function createChatFolder(folder: { id: string; name: string; sessionIds: string[] }): Promise<void> {
  await api('/api/chat/folders', {
    method: 'POST',
    body: JSON.stringify(folder),
  });
}

export async function deleteChatFolder(id: string): Promise<void> {
  await api(`/api/chat/folders/${id}`, { method: 'DELETE' });
}

// ─── Streaming chat over the app WebSocket ───

/** Payload sent to the `/ws` `chat` channel. */
export interface ChatStreamRequest {
  modelId: string;
  /**
   * Provider that owns `modelId` — a local runtime id (`ollama`,
   * `llama-cpp`, …) or a cloud provider id (`openai`, …). Without it the
   * server falls back to local-first resolution, which is ambiguous when the
   * same model id exists on more than one runtime.
   */
  provider?: string;
  agentId?: string;
  messages: Array<{ role: string; content: string }>;
  params: TextGenerationParams & { memory?: ChatMemoryConfig };
  systemPrompt?: string;
  requestId: string;
}

/** Callbacks delivered as the stream progresses. */
export interface ChatStreamCallbacks {
  onToken: (token: string) => void;
  onComplete: (content: string) => void;
  onError: (message: string) => void;
  /** Always invoked once the socket closes (after completion/error or transport drop). */
  onClose?: () => void;
}

/**
 * Opens a WebSocket chat session to `/ws` and streams back tokens.
 * Returns a `dispose` function the caller should invoke on unmount.
 */
export function openChatStream(
  request: ChatStreamRequest,
  callbacks: ChatStreamCallbacks
): () => void {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  // Auth-enabled servers close any /ws connection without a valid session
  // token, so the query param must ride along with the upgrade request.
  const token = getAuthToken();
  const query = token ? `?token=${encodeURIComponent(token)}` : '';
  const ws = new WebSocket(`${protocol}://${window.location.host}/ws${query}`);

  ws.onopen = () => {
    ws.send(JSON.stringify({ type: 'chat', payload: request }));
  };

  ws.onmessage = (event) => {
    const data: {
      type?: string;
      requestId?: unknown;
      token?: unknown;
      content?: unknown;
      error?: unknown;
    } = JSON.parse(event.data);

    // Ignore events for other in-flight requests on the shared socket.
    if (data.requestId !== undefined && data.requestId !== request.requestId) {
      return;
    }

    if (data.type === 'token') {
      callbacks.onToken(String(data.token ?? ''));
      return;
    }

    if (data.type === 'complete') {
      callbacks.onComplete(String(data.content ?? ''));
      ws.close();
      return;
    }

    if (data.type === 'error') {
      callbacks.onError(String(data.error ?? 'Chat request failed'));
      ws.close();
    }
  };

  ws.onerror = () => {
    callbacks.onError('Unable to connect to the local chat runtime.');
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
