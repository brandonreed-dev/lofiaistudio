import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MessageSquare, X } from 'lucide-react';
import { DEFAULT_TEXT_PARAMS } from '@lofiaistudio/shared';
import type { TextGenerationParams } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { openChatStream } from '@/lib/services/chatService';
import { Avatar } from '@/components/ui/avatar';
import { Textarea } from '@/components/ui/input';

export type ChatParticipantKind = 'agent' | 'persona';

export interface ChatParticipant {
  kind: ChatParticipantKind;
  id: string;
  /** Base agent id (owns skillIds); same as id when kind === agent */
  agentId: string;
  name: string;
  role: string;
  avatar: string;
  avatarImageUrl?: string;
  colorA: string;
  colorB: string;
  model?: string;
  systemPrompt?: string;
  greeting?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

interface ChatBoxProps {
  isOpen: boolean;
  participant: ChatParticipant | null;
  params?: TextGenerationParams;
  onClose: () => void;
}

export function ChatBox({ isOpen, participant, params = DEFAULT_TEXT_PARAMS, onClose }: ChatBoxProps) {
  const navigate = useNavigate();
  const [messagesByParticipant, setMessagesByParticipant] = useState<Record<string, ChatMessage[]>>({});
  const [draft, setDraft] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [error, setError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Dispose handle for the active chat stream; cleared when the stream
  // completes/errors, the participant changes, or the component unmounts.
  const streamDisposeRef = useRef<(() => void) | null>(null);

  const participantKey = participant ? `${participant.kind}:${participant.id}` : null;
  const messages = useMemo(
    () => (participantKey ? (messagesByParticipant[participantKey] ?? []) : []),
    [messagesByParticipant, participantKey],
  );

  useEffect(() => {
    // Switching participants kills any in-flight stream for the previous one.
    streamDisposeRef.current?.();
    streamDisposeRef.current = null;
    if (!participant || !participantKey) return;
    setMessagesByParticipant((current) => {
      if (current[participantKey]?.length) return current;
      return {
        ...current,
        [participantKey]: [
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            content: participant.greeting ?? `Hi, I am ${participant.name}. How can I help?`,
          },
        ],
      };
    });
    setError(null);
    setStreamingContent('');
  }, [participant, participantKey]);

  useEffect(
    () => () => {
      streamDisposeRef.current?.();
      streamDisposeRef.current = null;
    },
    [],
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent]);

  if (!isOpen) return null;

  const send = () => {
    if (!participant || !participantKey || !draft.trim() || isGenerating) return;

    if (!participant.model) {
      setError(`${participant.name} does not have a text model configured yet.`);
      return;
    }

    const content = draft.trim();
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content,
    };
    const assistantMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: '',
    };
    const outboundMessages = [...messages, userMessage]
      .filter((message) => message.content.trim())
      .map((message) => ({
        role: message.role,
        content: message.content,
      }));

    setDraft('');
    setError(null);
    setStreamingContent('');
    setIsGenerating(true);
    setMessagesByParticipant((current) => ({
      ...current,
      [participantKey]: [...(current[participantKey] ?? []), userMessage, assistantMessage],
    }));

    // Stream the reply over the app WebSocket via the shared chat service.
    streamDisposeRef.current = openChatStream(
      {
        modelId: participant.model,
        agentId: participant.agentId,
        messages: outboundMessages,
        params,
        ...defined('systemPrompt', participant.systemPrompt),
        requestId: assistantMessage.id,
      },
      {
        onToken: (token) => setStreamingContent((current) => current + token),
        onComplete: (content) => {
          setMessagesByParticipant((current) => ({
            ...current,
            [participantKey]: (current[participantKey] ?? []).map((message) =>
              message.id === assistantMessage.id ? { ...message, content: String(content) } : message,
            ),
          }));
          setStreamingContent('');
          setIsGenerating(false);
          streamDisposeRef.current = null;
        },
        onError: (message) => {
          setError(message);
          setMessagesByParticipant((current) => ({
            ...current,
            [participantKey]: (current[participantKey] ?? []).filter((entry) => entry.id !== assistantMessage.id),
          }));
          setStreamingContent('');
          setIsGenerating(false);
          streamDisposeRef.current = null;
        },
        onClose: () => {
          setIsGenerating(false);
          setStreamingContent('');
        },
      },
    );
  };

  return (
    <div className="fixed bottom-[136px] right-[18px] z-[75] flex h-[min(560px,calc(100vh-170px))] w-[min(380px,calc(100vw-36px))] flex-col overflow-hidden rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]">
      <div className="flex items-center gap-2 border-b border-[var(--border-c)] p-2.5">
        {participant ? (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Avatar
              {...defined('imageUrl', participant.avatarImageUrl)}
              label={participant.avatar}
              colorA={participant.colorA}
              colorB={participant.colorB}
              size={32}
              borderRadius="8px"
              fontSize={13}
              color="white"
              className="shrink-0"
            />
            <div className="flex min-w-0 flex-1 flex-col leading-tight">
              <strong className="text-[13px]">{participant.name}</strong>
              <span className="truncate text-[11.5px] text-[var(--text-2)]">{participant.role}</span>
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col leading-tight">
            <strong className="text-[13px]">Chat</strong>
            <span className="truncate text-[11.5px] text-[var(--text-2)]">No participant selected</span>
          </div>
        )}
        <div className="flex gap-1">
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            title="Open in Text Panel"
            onClick={() => {
              navigate('/text');
              onClose();
            }}
          >
            <MessageSquare size={16} />
          </button>
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            onClick={onClose}
            aria-label="Close chat"
          >
            <X />
          </button>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {messages.map((message) => (
          <div
            className={`max-w-[82%] rounded-[10px] px-2.5 py-2 text-[13px] ${message.role === 'user' ? 'self-end bg-[var(--accent)] text-white' : 'self-start bg-[var(--bg-3)] text-[var(--text-1)]'}`}
            key={message.id}
          >
            {message.content || (message.role === 'assistant' && isGenerating ? streamingContent || '...' : '')}
          </div>
        ))}
        {error && (
          <div className="max-w-[90%] self-center rounded-md border border-[rgba(239,68,68,0.22)] bg-[rgba(239,68,68,0.1)] px-2.5 py-2 text-xs text-[var(--red)]">
            {error}
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="flex gap-2 border-t border-[var(--border-c)] p-2.5">
        <Textarea
          className="max-h-[90px] min-h-[38px] flex-1 resize-y rounded-md px-2.5 text-[var(--text-0)]"
          value={draft}
          disabled={!participant || isGenerating}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              send();
            }
          }}
          placeholder={participant ? `Message ${participant.name}...` : 'No chat participant selected'}
        />
        <button
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          disabled={!draft.trim() || !participant || isGenerating}
          onClick={send}
        >
          {isGenerating ? 'Sending' : 'Send'}
        </button>
      </div>
    </div>
  );
}
