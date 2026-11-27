import type { ChatMessage, ChatSession } from '@lofiaistudio/shared';

export interface TaggedMessage {
  tag: string;
  message: ChatMessage;
  sessionId: string;
  sessionName: string;
}

/**
 * Flatten every tagged message into one searchable list.
 *
 * A tag belongs to a message, but the Tags tab is conversation-first: each row has to know
 * which conversation to reopen, so the session metadata is joined here rather than looked up
 * again in the render pass. The output is stable — tag name, then newest message first.
 */
export function collectTaggedMessages(
  sessions: Record<string, ChatMessage[]>,
  sessionMeta: Record<string, ChatSession>,
): TaggedMessage[] {
  const rows: TaggedMessage[] = [];
  for (const [sessionId, messages] of Object.entries(sessions)) {
    for (const message of messages) {
      for (const tag of new Set(message.tags ?? [])) {
        rows.push({
          tag,
          message,
          sessionId,
          sessionName: sessionMeta[sessionId]?.name || 'Conversation',
        });
      }
    }
  }
  return rows.sort(
    (a, b) =>
      a.tag.localeCompare(b.tag) || new Date(b.message.timestamp).getTime() - new Date(a.message.timestamp).getTime(),
  );
}

/** Apply the tab's text search and its active tag chip. */
export function filterTaggedMessages(rows: TaggedMessage[], query: string, activeTag: string | null): TaggedMessage[] {
  const needle = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (activeTag && row.tag !== activeTag) return false;
    if (!needle) return true;
    return (
      row.tag.toLowerCase().includes(needle) ||
      row.sessionName.toLowerCase().includes(needle) ||
      row.message.content.toLowerCase().includes(needle)
    );
  });
}
