import { MessageSquare, Pin, Plus } from 'lucide-react';
import type { ChatSession } from '@lofiaistudio/shared';
import { useChatStore } from '@/stores/chatStore';
import { useProjectScope } from '../../shared/useProjectScope';
import { groupSessionsByRecency, sessionTitle, sortSessionsByRecency } from '../chatSessionHelpers';

interface ChatSidebarProps {
  /** Jump to the full History tab (the "View all" row). */
  onViewAll: () => void;
}

/**
 * The chat tab's left rail: a New-chat button, then the session list split into
 * Pinned / Today / Earlier. Reads the store directly; the only prop is the
 * history jump.
 *
 * The list is **scoped**: a conversation carries the project it was started in, so the rail shows the
 * ones inside the current scope. When the scope hides everything the rail says *why* — a bare "No
 * conversations yet." would read as an empty install, and that is the reading that makes someone
 * think their history is gone.
 */
export function ChatSidebar({ onViewAll }: ChatSidebarProps) {
  const sessionMeta = useChatStore((s) => s.sessionMeta);
  const sessions = useChatStore((s) => s.sessions);
  const currentSessionId = useChatStore((s) => s.currentSessionId);
  const pinnedSessionIds = useChatStore((s) => s.pinnedSessionIds);
  const setCurrentSession = useChatStore((s) => s.setCurrentSession);
  const togglePinnedSession = useChatStore((s) => s.togglePinnedSession);
  const createSession = useChatStore((s) => s.createSession);
  const { isVisible, label, effectiveScopeId } = useProjectScope();

  const everything = Object.values(sessionMeta);
  const all = sortSessionsByRecency(everything.filter((session) => isVisible(session)));
  const { pinned, today, earlier } = groupSessionsByRecency(all, pinnedSessionIds);

  const renderGroup = (label: string, list: ChatSession[]) => {
    if (list.length === 0) return null;
    return (
      <div key={label}>
        <h4 className="mx-2.5 mb-1 mt-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-3)]">
          {label}
        </h4>
        {list.map((session) => {
          const active = session.id === currentSessionId;
          const isPinned = pinnedSessionIds.includes(session.id);
          return (
            <div
              key={session.id}
              className={`group flex items-center gap-0.5 rounded-lg${active ? ' bg-[var(--accent)]/15' : ''}`}
            >
              <button
                type="button"
                onClick={() => setCurrentSession(session.id)}
                aria-current={active}
                className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-[7px] text-left text-[13px] transition-colors hover:bg-[var(--bg-3)] ${
                  active ? 'font-semibold text-[var(--accent)]' : 'text-[var(--text-1)]'
                }`}
              >
                <MessageSquare size={13} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">{sessionTitle(session, sessions[session.id])}</span>
              </button>
              <button
                type="button"
                onClick={() => togglePinnedSession(session.id)}
                title={isPinned ? 'Unpin session' : 'Pin session'}
                aria-label={isPinned ? 'Unpin session' : 'Pin session'}
                aria-pressed={isPinned}
                className={`mr-1 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-3)] group-hover:opacity-100 ${
                  isPinned ? 'text-[var(--accent)] opacity-100' : 'text-[var(--text-3)] opacity-0'
                }`}
              >
                <Pin size={11} />
              </button>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <aside
      aria-label="Chat sessions"
      className="flex min-h-0 flex-col overflow-y-auto border-r border-[var(--border-c)] p-2"
    >
      <button
        type="button"
        onClick={() => void createSession()}
        className="mx-0.5 mb-1 inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
      >
        <Plus size={14} />
        New chat
      </button>

      {renderGroup('Pinned', pinned)}
      {renderGroup('Today', today)}
      {renderGroup('Earlier', earlier)}

      {all.length === 0 && (
        <p className="px-2.5 py-3 text-center text-xs text-[var(--text-3)]">
          {effectiveScopeId
            ? `No conversations in ${label}. Conversations live in the project they were started in.`
            : 'No conversations yet.'}
        </p>
      )}

      {all.length > 0 && (
        <button
          type="button"
          onClick={onViewAll}
          className="mx-0.5 mt-3 cursor-pointer rounded-lg px-2.5 py-[7px] text-left text-[13px] text-[var(--accent)] transition-colors hover:bg-[var(--bg-3)]"
        >
          View all {all.length} →
        </button>
      )}
    </aside>
  );
}
