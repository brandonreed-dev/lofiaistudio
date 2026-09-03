import type { ChatMessage } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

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
