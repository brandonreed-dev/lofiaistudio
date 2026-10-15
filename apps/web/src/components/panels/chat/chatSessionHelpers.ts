import type { ChatMessage, ChatSession } from '@lofiaistudio/shared';

/**
 * Pure derivations for the chat sidebar and history list.
 *
 * Kept free of store/DOM side effects so they can be unit tested directly (see
 * `chatSessionHelpers.test.ts`), mirroring the `inboxHelpers.ts` convention.
 */

/** Names that mean "the user has not titled this session yet". */
const DEFAULT_SESSION_NAMES = new Set(['', 'new chat', 'untitled']);

/** Collapse whitespace and clip to a single line. */
function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * The label shown for a session. A real user-given name wins; otherwise the
 * first user message stands in (what the mock titles its rows with); failing
 * both, the short session id.
 */
export function sessionTitle(session: ChatSession, messages: ChatMessage[] = []): string {
  const name = (session.name ?? '').trim();
  if (name && !DEFAULT_SESSION_NAMES.has(name.toLowerCase())) return truncate(name, 60);
  const firstUser = messages.find((message) => message.role === 'user' && message.content.trim());
  if (firstUser) return truncate(firstUser.content, 48);
  return session.id.slice(0, 8);
}

/** One-line preview for a history row: the first user message, or a fallback. */
export function sessionPreview(session: ChatSession, messages: ChatMessage[] = []): string {
  const firstUser = messages.find((message) => message.role === 'user' && message.content.trim());
  if (firstUser) return truncate(firstUser.content, 80);
  if (session.messageCount > 0) return `${session.messageCount} message${session.messageCount === 1 ? '' : 's'}`;
  return 'Empty session';
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Newest first, by `updatedAt` with `createdAt` as the tie-break. */
export function sortSessionsByRecency(sessions: ChatSession[]): ChatSession[] {
  const stamp = (session: ChatSession) => Date.parse(session.updatedAt || session.createdAt) || 0;
  return [...sessions].sort((a, b) => stamp(b) - stamp(a));
}

export interface SessionBuckets {
  pinned: ChatSession[];
  today: ChatSession[];
  earlier: ChatSession[];
}

/**
 * Split sessions into the sidebar's Pinned / Today / Earlier groups. A pinned
 * session is lifted out of the recency buckets regardless of its timestamp.
 */
export function groupSessionsByRecency(
  sessions: ChatSession[],
  pinnedIds: string[] = [],
  now: Date = new Date(),
): SessionBuckets {
  const pinnedSet = new Set(pinnedIds);
  const pinned: ChatSession[] = [];
  const today: ChatSession[] = [];
  const earlier: ChatSession[] = [];

  for (const session of sessions) {
    if (pinnedSet.has(session.id)) {
      pinned.push(session);
      continue;
    }
    const stamp = Date.parse(session.updatedAt || session.createdAt);
    const dayDiff = Number.isNaN(stamp)
      ? Number.POSITIVE_INFINITY
      : Math.round((startOfDay(now) - startOfDay(new Date(stamp))) / 86_400_000);
    if (dayDiff <= 0) today.push(session);
    else earlier.push(session);
  }

  return { pinned, today, earlier };
}
