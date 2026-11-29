import type {
  ChatMessage,
  ChatSession,
  ChatMemoryConfig,
  ChatToolEvent,
  ChatApprovalRequest,
  ChatFileReference,
  ChatImageAttachment,
  TextGenerationParams,
} from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { openStudioSocket } from '@/lib/services/ws';

/**
 * Network layer for chat session persistence. Stores call these helpers
 * instead of talking to `fetch`/`api` directly (keeps stores I/O-free).
 */

/**
 * Lists every chat session with its metadata (name, message count, timestamps).
 * The sidebar/history read the full records; `fetchChatSessionIds` is the
 * id-only view for callers that genuinely need nothing else.
 */
export async function fetchChatSessions(): Promise<ChatSession[]> {
  return api<ChatSession[]>('/api/chat/sessions');
}

export async function fetchChatSessionIds(): Promise<string[]> {
  return (await fetchChatSessions()).map((s) => s.id);
}

/** Session metadata that the client may update (the server whitelists these). */
export interface ChatSessionUpdates {
  name?: string;
  modelId?: string;
  systemPrompt?: string;
  folderId?: string | null;
  tags?: string[];
  pinnedMessageIds?: string[];
  summary?: string;
}

/** Updates session metadata (rename, folder, tags, summary). */
export async function updateChatSession(sessionId: string, updates: ChatSessionUpdates): Promise<ChatSession> {
  return api<ChatSession>(`/api/chat/sessions/${sessionId}`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  });
}

/** Deletes a session and all of its messages. */
export async function deleteChatSession(sessionId: string): Promise<void> {
  await api(`/api/chat/sessions/${sessionId}`, { method: 'DELETE' });
}

export async function fetchSessionMessages(sessionId: string): Promise<ChatMessage[]> {
  return api<ChatMessage[]>(`/api/chat/sessions/${sessionId}/messages`);
}

/**
 * Creates a session record.
 *
 * `name` and `tags` are optional because a session is created in two places with different intent:
 * the Chat panel's "New chat" wants the default name, and the assistant dock wants a conversation it
 * can identify later (`tags: ['assistant']`). The server already accepts both fields on create
 * (`routes/api/chat.ts`), so nothing has to be written twice.
 */
export async function createChatSession(
  sessionId: string,
  options: { name?: string; tags?: string[]; projectId?: string } = {},
): Promise<void> {
  const now = new Date().toISOString();
  await api('/api/chat/sessions', {
    method: 'POST',
    body: JSON.stringify({
      id: sessionId,
      name: options.name ?? 'New Chat',
      modelId: '',
      ...defined('tags', options.tags),
      // The project the conversation belongs to, so History can be scoped like every other list.
      ...defined('projectId', options.projectId),
      createdAt: now,
      updatedAt: now,
    }),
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
  tags?: string[];
  toolCalls?: ChatMessage['toolCalls'];
  replyToId?: string | null;
}

/** Updates an existing message (edits, reactions, tool calls). */
export async function updateChatMessage(
  sessionId: string,
  messageId: string,
  updates: ChatMessageUpdates,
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
  options: { sessionId?: string | null; limit?: number } = {},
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
  /** The project the session belongs to (a branch copies its parent's). */
  projectId?: string;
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
      ...defined('projectId', payload.projectId),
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
  /**
   * The chat session this turn belongs to.
   *
   * Recorded on the agent run the server opens for the turn, which is what lets the Agents panel and
   * the transcript name the same conversation. The web never sent it before the assistant sprint, so
   * a web chat's run had no session to point at.
   */
  sessionId?: string;
  messages: Array<{ role: string; content: string }>;
  params: TextGenerationParams & { memory?: ChatMemoryConfig };
  systemPrompt?: string;
  /** Files to read for this turn without attaching their contents to the transcript. */
  references?: ChatFileReference[];
  /** Ask for a plan only; the server does not run tools while this is set. */
  planMode?: boolean;
  /** Ask the model to use the structured `choices` block when it needs a decision. */
  allowChoices?: boolean;
  /** Indexed vector collections to retrieve from for this turn. */
  ragCollectionIds?: string[];
  /** Images attached for this turn (base64 data URLs), never stored on the message. */
  images?: ChatImageAttachment[];
  requestId: string;
}

/** Callbacks delivered as the stream progresses. */
export interface ChatStreamCallbacks {
  onToken: (token: string) => void;
  onComplete: (content: string) => void;
  onError: (message: string) => void;
  /**
   * A tool call started or finished.
   *
   * Only an agent whose runtime can answer a tool round produces these (`asToolCapable`), so their
   * absence is meaningful: a runtime without the capability answers without tools rather than
   * emitting an empty trace.
   */
  onToolCall?: (event: ChatToolEvent) => void;
  /**
   * A write is being held for a human decision.
   *
   * The run has stopped and will not continue until `sendToolApproval` answers this request — the server
   * skips the call on a timeout, a closed socket or a Stop, so an unanswered card is never a write.
   */
  onApprovalRequest?: (request: ChatApprovalRequest) => void;
  /** Always invoked once the socket closes (after completion/error or transport drop). */
  onClose?: () => void;
}

/**
 * Opens a WebSocket chat session to `/ws` and streams back tokens.
 * Returns a `dispose` function the caller should invoke on unmount.
 */
export function openChatStream(request: ChatStreamRequest, callbacks: ChatStreamCallbacks): () => void {
  const handle = openStudioSocket({
    frame: { type: 'chat', payload: request },
    errorMessage: 'Unable to connect to the local chat runtime.',
    // Kept so an approval can be answered: the card outlives the request that opened the socket, and
    // the answer has to travel on that same socket (the server answers it per request).
    onOpen: (socket) => liveStreams.set(request.requestId, socket),

    onMessage: (frame) => {
      const data = frame as {
        type?: string;
        requestId?: unknown;
        token?: unknown;
        content?: unknown;
        error?: unknown;
        callId?: unknown;
        name?: unknown;
        kind?: unknown;
        reason?: unknown;
        status?: unknown;
        durationMs?: unknown;
      };

      // Ignore events for other in-flight requests on the shared socket.
      if (data.requestId !== undefined && data.requestId !== request.requestId) {
        return;
      }

      if (data.type === 'token') {
        callbacks.onToken(String(data.token ?? ''));
        return;
      }

      // A call the Studio will not run alone. Until it is answered nothing happens, so the card is the
      // only way forward and the callback is always given one.
      if (data.type === 'approval_request') {
        callbacks.onApprovalRequest?.({
          requestId: String(data.requestId ?? request.requestId),
          callId: String(data.callId ?? ''),
          name: String(data.name ?? 'tool'),
          kind:
            data.kind === 'workflow' || data.kind === 'skill' || data.kind === 'craft' || data.kind === 'mcp'
              ? data.kind
              : 'studio',
          reason: String(data.reason ?? 'This call changes something, so it needs your approval.'),
        });
        return;
      }

      // A tool call's two frames. `status` is only meaningful on the result frame; a `tool_call`
      // frame is by definition the start.
      if (data.type === 'tool_call' || data.type === 'tool_result') {
        const started = data.type === 'tool_call';
        callbacks.onToolCall?.({
          callId: String(data.callId ?? ''),
          name: String(data.name ?? 'tool'),
          status: started
            ? 'started'
            : data.status === 'failed'
              ? 'failed'
              : data.status === 'skipped'
                ? 'skipped'
                : 'completed',
          ...(typeof data.durationMs === 'number' ? { durationMs: data.durationMs } : {}),
          ...(typeof data.error === 'string' ? { error: data.error } : {}),
          ...(typeof data.reason === 'string' ? { reason: data.reason } : {}),
        });
        return;
      }

      if (data.type === 'complete') {
        callbacks.onComplete(String(data.content ?? ''));
        liveStreams.delete(request.requestId);
        handle.dispose();
        return;
      }

      if (data.type === 'error') {
        callbacks.onError(String(data.error ?? 'Chat request failed'));
        liveStreams.delete(request.requestId);
        handle.dispose();
      }
    },

    onError: callbacks.onError,
    ...defined('onClose', callbacks.onClose),
  });

  return () => {
    // A stopped or unmounted stream can no longer answer a held call; the server skips it.
    liveStreams.delete(request.requestId);
    handle.dispose();
  };
}

/**
 * Sockets with a chat request in flight, by request id.
 *
 * An approval is answered **after** the frame that opened the stream, so the answer needs the socket the
 * request is running on — and that socket belongs to the request, not to the card. Returns `false` when
 * there is no open stream: the UI then says the call was skipped instead of pretending it answered.
 */
const liveStreams = new Map<string, WebSocket>();

/** Answer a held tool call. `false` means the stream is gone, so nothing was sent. */
export function sendToolApproval(requestId: string, callId: string, approved: boolean): boolean {
  const socket = liveStreams.get(requestId);
  // 1 === OPEN; a socket that is closing cannot carry the answer either.
  if (!socket || socket.readyState !== 1) {
    liveStreams.delete(requestId);
    return false;
  }
  socket.send(JSON.stringify({ type: 'tool_approval', requestId, callId, approved }));
  return true;
}
