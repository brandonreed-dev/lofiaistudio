/** Minimal message shape the reaction helpers operate on. */
interface ReactableMessage {
  id: string;
  reactions?: Record<string, string[]>;
}

/** Pure: returns messages with `emoji` added by the local user to `messageId`. */
export function addReactionToMessages<M extends ReactableMessage>(
  messages: M[],
  messageId: string,
  emoji: string,
): M[] {
  return messages.map((msg) => {
    if (msg.id !== messageId) return msg;
    const reactions = { ...(msg.reactions || {}) };
    const users = [...(reactions[emoji] || [])];
    if (!users.includes('self')) users.push('self');
    reactions[emoji] = users;
    return { ...msg, reactions };
  });
}

/** Pure: returns messages with the local user's `emoji` removed from `messageId`. */
export function removeReactionFromMessages<M extends ReactableMessage>(
  messages: M[],
  messageId: string,
  emoji: string,
): M[] {
  return messages.map((msg) => {
    if (msg.id !== messageId) return msg;
    const reactions = { ...(msg.reactions || {}) };
    if (reactions[emoji]) {
      reactions[emoji] = reactions[emoji].filter((u) => u !== 'self');
      if (reactions[emoji].length === 0) delete reactions[emoji];
    }
    return { ...msg, reactions };
  });
}
