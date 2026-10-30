import { useEffect, useRef } from 'react';
import type { Agent, ChatMessage as ChatMessageType } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { Avatar } from '@/components/ui/avatar';
import { ChatMessage } from '@/components/chat/ChatMessage';
import { useChatStore } from '@/stores/chatStore';
import { heroVisible } from '../assistantHelpers';

/** A stable empty list: a selector that returned `[]` fresh each render would re-render for ever. */
const NO_MESSAGES: ChatMessageType[] = [];

interface AssistantThreadProps {
  sessionId: string | null;
  agent: Agent | null;
  isGenerating: boolean;
  streamingContent: string;
  onRetry: (messageId: string) => void;
  /** The ⋯ menu's toggle: the trace is recorded either way, this only hides it. */
  showToolCalls: boolean;
}

/**
 * The conversation: the hero (only while the thread is empty) and the messages.
 *
 * The message component is the Chat panel's own `ChatMessage`, deliberately: markdown, copy/download,
 * retry, the agent label and `ToolCallIndicator` all already exist there. A dock-local renderer would
 * be the second implementation `docs/refactor/05-duplication.md` keeps removing — and it would drift
 * the moment tool calls land.
 */
export function AssistantThread({
  sessionId,
  agent,
  isGenerating,
  streamingContent,
  onRetry,
  showToolCalls,
}: AssistantThreadProps) {
  const messages = useChatStore((s) => (sessionId ? (s.sessions[sessionId] ?? NO_MESSAGES) : NO_MESSAGES));
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent]);

  return (
    <div className="flex-1 overflow-y-auto px-3 py-3">
      {heroVisible(messages) && (
        <div className="px-3 pb-4 pt-6 text-center">
          {agent ? (
            <Avatar
              {...defined('imageUrl', agent.avatarImageUrl)}
              label={agent.avatar}
              colorA={agent.colorA}
              colorB={agent.colorB}
              size={52}
              borderRadius="16px"
              fontSize={22}
              color="white"
              className="mx-auto"
            />
          ) : null}
          <h2 className="mt-2 text-[16px] font-bold">{agent?.name ?? 'Assistant'}</h2>
          <p className="text-[12.5px] text-[var(--text-2)]">{agent?.role ?? 'Pick an agent to start'}</p>
          <p className="mx-auto mt-2 max-w-[300px] text-[12.5px] leading-relaxed text-[var(--text-2)]">
            {agent?.greeting ?? 'Ask anything. Replies stream from the model you have selected.'}
          </p>
        </div>
      )}

      <div className="flex flex-col gap-3">
        {messages.map((message, index) => (
          <ChatMessage
            key={message.id}
            message={message}
            isGenerating={isGenerating}
            streamingContent={streamingContent}
            isLast={index === messages.length - 1}
            onRetry={onRetry}
            showToolCalls={showToolCalls}
          />
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
}
