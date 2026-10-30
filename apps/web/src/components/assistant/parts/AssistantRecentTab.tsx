import { useMemo } from 'react';
import { MessageSquare } from 'lucide-react';
import { relativeTime } from '@/components/ui/feedback';
import { useChatStore } from '@/stores/chatStore';
// The title rule (a stored name, else the first user message) already exists and is tested in the
// Chat panel. It moves to `lib/` when a third consumer needs it; importing it here is cheaper than a
// second copy that could disagree about what a "New Chat" is called.
import { sessionTitle } from '@/components/panels/chat/chatSessionHelpers';
import { isAssistantSession, recentConversations } from '../assistantHelpers';

/**
 * Recent conversations — the real ones.
 *
 * This lists `chatStore.sessionMeta`, i.e. the same sessions the Chat panel's History tab shows, so
 * "Recent" cannot be a second, dock-only history. Assistant threads are marked rather than hidden:
 * they *are* part of history (decision D1), and a row the user cannot find is worse than one labelled.
 */
export function AssistantRecentTab({
  currentSessionId,
  onResume,
}: {
  currentSessionId: string | null;
  onResume: (sessionId: string) => void;
}) {
  const sessionMeta = useChatStore((s) => s.sessionMeta);
  const sessions = useChatStore((s) => s.sessions);
  const rows = useMemo(() => recentConversations(sessionMeta), [sessionMeta]);

  if (rows.length === 0) {
    return <p className="px-4 py-8 text-center text-[12.5px] text-[var(--text-2)]">No conversations yet.</p>;
  }

  return (
    <ul className="flex-1 overflow-y-auto">
      {rows.map((session) => {
        const isCurrent = session.id === currentSessionId;
        return (
          <li key={session.id}>
            <button
              type="button"
              onClick={() => onResume(session.id)}
              aria-current={isCurrent ? 'true' : undefined}
              className={`flex w-full cursor-pointer items-center gap-2.5 border-b border-[var(--border-c)] px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-3)] ${
                isCurrent ? 'bg-[var(--bg-2)]' : ''
              }`}
            >
              <MessageSquare size={15} className="shrink-0 text-[var(--text-2)]" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">
                  {sessionTitle(session, sessions[session.id] ?? [])}
                </span>
                <span className="block truncate text-[11.5px] text-[var(--text-2)]">
                  {relativeTime(session.updatedAt)}
                  {' · '}
                  {session.messageCount} message{session.messageCount === 1 ? '' : 's'}
                </span>
              </span>
              {isAssistantSession(session) && (
                <span className="shrink-0 rounded-full bg-[var(--accent)]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--accent)]">
                  Assistant
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
