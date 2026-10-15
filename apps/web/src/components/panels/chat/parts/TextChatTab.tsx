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
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[250px_minmax(0,1fr)]">
      <ChatSidebar onViewAll={onOpenHistory} />
      <ChatThread onOpenParams={onOpenParams} onOpenTemplates={onOpenTemplates} />
    </div>
  );
}
