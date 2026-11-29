import { Download, FileText, MessageSquare, Plus, Radio, Search, Sparkles, Tag, Users } from 'lucide-react';
import { SubTab } from '@/components/ui/field';
import { useChatStore } from '@/stores/chatStore';
import { useChannels } from '@/lib/queries/channels';
import { ProjectScopeSelect } from '../../shared/ProjectScopeSelect';
import { useProjectScope } from '../../shared/useProjectScope';
import type { ChatPanelTab } from '../types';

interface ChatHeaderProps {
  tab: ChatPanelTab;
  onTab: (tab: ChatPanelTab) => void;
  onNewChat: () => void;
  onSearch: () => void;
  onExport: () => void;
  /** Export is only offered once the open session has messages. */
  canExport: boolean;
}

/**
 * The panel's top bar: the title, the segmented tab strip with live counts, and
 * the search / export / new-chat actions. Reads the counts from the stores so
 * the root stays a thin orchestrator.
 */
export function ChatHeader({ tab, onTab, onNewChat, onSearch, onExport, canExport }: ChatHeaderProps) {
  const sessionMeta = useChatStore((s) => s.sessionMeta);
  const { isVisible } = useProjectScope();
  // The History count is the **scoped** count: a badge that outnumbers the rows below it is the one
  // thing a scope filter must never do.
  const sessionCount = Object.values(sessionMeta).filter((session) => isVisible(session)).length;
  const templateCount = useChatStore((s) => s.templates.length);
  const promptCount = useChatStore((s) => s.promptTemplates.length);
  const sessions = useChatStore((s) => s.sessions);
  const tagCount = new Set(
    Object.values(sessions).flatMap((messages) => messages.flatMap((message) => message.tags ?? [])),
  ).size;
  // The tab polls; the header only needs the count, so it reads the cache.
  const { data: channels = [] } = useChannels({ poll: false });
  const channelCount = channels.length;

  const onChatTab = tab === 'chat';

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h1 className="text-[22px] font-bold tracking-[-0.015em]">Chat</h1>
        <span className="flex-1" />
        <ProjectScopeSelect id="chat-scope" />
        <div className="flex shrink-0 items-center gap-2">
          {onChatTab && (
            <button
              type="button"
              onClick={onSearch}
              title="Search conversations (Cmd+K)"
              aria-label="Search conversations"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            >
              <Search size={14} />
            </button>
          )}
          {onChatTab && canExport && (
            <button
              type="button"
              onClick={onExport}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            >
              <Download size={14} />
              Export
            </button>
          )}
          <button
            type="button"
            onClick={onNewChat}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          >
            <Plus size={14} />
            New chat
          </button>
        </div>
      </div>

      <div className="mb-4 flex gap-0.5 overflow-x-auto border-b border-[var(--border-c)]">
        <SubTab active={tab === 'chat'} onClick={() => onTab('chat')}>
          <MessageSquare size={13} />
          Chat
        </SubTab>
        <SubTab active={tab === 'group'} onClick={() => onTab('group')}>
          <Users size={13} />
          Group
        </SubTab>
        <SubTab active={tab === 'history'} onClick={() => onTab('history')}>
          History <span className="text-[11px] text-[var(--text-3)]">{sessionCount}</span>
        </SubTab>
        <SubTab active={tab === 'templates'} onClick={() => onTab('templates')}>
          <FileText size={13} />
          Templates <span className="text-[11px] text-[var(--text-3)]">{templateCount}</span>
        </SubTab>
        <SubTab active={tab === 'prompts'} onClick={() => onTab('prompts')}>
          <Sparkles size={13} />
          Prompts <span className="text-[11px] text-[var(--text-3)]">{promptCount}</span>
        </SubTab>
        <SubTab active={tab === 'tags'} onClick={() => onTab('tags')}>
          <Tag size={13} />
          Tags <span className="text-[11px] text-[var(--text-3)]">{tagCount}</span>
        </SubTab>
        <SubTab active={tab === 'channels'} onClick={() => onTab('channels')}>
          <Radio size={13} />
          Channels <span className="text-[11px] text-[var(--text-3)]">{channelCount}</span>
        </SubTab>
      </div>
    </>
  );
}
