import { useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { ChatSidebar } from './ChatSidebar';
import { ChatThread } from './ChatThread';

interface TextChatTabProps {
  /** Opens the parameters drawer (thread header chip). */
  onOpenParams: () => void;
  /** Switches the panel to the History tab (the sidebar's "View all" row). */
  onOpenHistory: () => void;
  /** Switches the panel to the Templates tab (the composer's Template button). */
  onOpenTemplates: () => void;
}

/**
 * Chat tab orchestrator: the session sidebar beside the thread. Each half
 * subscribes to the stores directly; the only props are the cross-tab jumps.
 */
export function TextChatTab({ onOpenParams, onOpenHistory, onOpenTemplates }: TextChatTabProps) {
  const [chatsOpen, setChatsOpen] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Below lg the rail is an overlay: a fixed 250px column squeezed the thread to an
          unreadable width on a phone. */}
      <button
        type="button"
        onClick={() => setChatsOpen(true)}
        className="mb-2 inline-flex h-8 w-fit cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-xs font-semibold text-[var(--text-1)] lg:hidden"
      >
        <MessageSquare size={13} /> Previous chats
      </button>

      <div className="relative grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[250px_minmax(0,1fr)]">
        <div
          className={
            chatsOpen
              ? 'absolute inset-0 z-20 flex min-h-0 bg-[var(--bg-1)] lg:static lg:z-auto'
              : 'hidden min-h-0 lg:flex'
          }
        >
          <ChatSidebar
            onViewAll={() => {
              setChatsOpen(false);
              onOpenHistory();
            }}
            onNavigate={() => setChatsOpen(false)}
            onClose={() => setChatsOpen(false)}
          />
        </div>
        <ChatThread onOpenParams={onOpenParams} onOpenTemplates={onOpenTemplates} />
      </div>
    </div>
  );
}
