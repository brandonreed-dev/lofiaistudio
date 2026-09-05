import type { Agent } from '@lofiaistudio/shared';

/**
 * Filters the agent list for the `@mention` popover. When the query is empty
 * the full list is returned (mirrors the previous inline `getFilteredAgents`).
 */
export function filterAgents(agents: Agent[], query: string): Agent[] {
  if (!query) return agents;
  const q = query.toLowerCase();
  return agents.filter(
    (a) =>
      a.name.toLowerCase().includes(q) ||
      a.role.toLowerCase().includes(q) ||
      a.model.toLowerCase().includes(q)
  );
}

export interface MentionState {
  query: string;
}

/**
 * Given the current input value and the cursor position, decide whether the
 * user is mid-`@mention`. Returns `{ query }` (the text typed after the last
 * uncompleted `@`) when a mention is active, or `null` otherwise.
 *
 * A mention is cancelled as soon as a space follows the `@` (e.g. typing `@ `
 * produces no popover), matching the previous inline lastIndexOf logic.
 */
export function parseMention(value: string, cursorPos: number): MentionState | null {
  const beforeCursor = value.slice(0, cursorPos);
  const atMatch = beforeCursor.lastIndexOf('@');
  if (atMatch < 0) return null;
  const segment = beforeCursor.slice(atMatch); // includes the '@' up to the cursor
  if (segment.includes(' ')) return null;
  return { query: beforeCursor.slice(atMatch + 1) };
}
