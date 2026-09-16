import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MessageSquare, X } from 'lucide-react';
import { DEFAULT_TEXT_PARAMS } from '@lofiaistudio/shared';
import type { TextGenerationParams } from '@lofiaistudio/shared';
import { openChatStream } from '@/lib/services/chatService';
import { Avatar } from '@/components/ui/avatar';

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
    () => (participantKey ? messagesByParticipant[participantKey] ?? [] : []),
    [messagesByParticipant, participantKey]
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

  useEffect(() => () => {
    streamDisposeRef.current?.();
    streamDisposeRef.current = null;
  }, []);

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
        systemPrompt: participant.systemPrompt,
        requestId: assistantMessage.id,
      },
      {
        onToken: (token) => setStreamingContent((current) => current + token),
        onComplete: (content) => {
          setMessagesByParticipant((current) => ({
            ...current,
            [participantKey]: (current[participantKey] ?? []).map((message) =>
              message.id === assistantMessage.id ? { ...message, content: String(content) } : message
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
      }
    );
  };

  return (
    <div className="orch-chat-panel open">
      <div className="orch-chat-head">
        {participant ? (
          <div className="orch-chat-person">
            <Avatar
              imageUrl={participant.avatarImageUrl}
              label={participant.avatar}
              colorA={participant.colorA}
              colorB={participant.colorB}
              size={32}
              borderRadius="8px"
              fontSize={13}
              color="white"
              className="orch-chat-avatar"
            />
            <div className="orch-chat-meta">
              <strong>{participant.name}</strong>
              <span>{participant.role}</span>
            </div>
          </div>
        ) : (
          <div className="orch-chat-meta">
            <strong>Chat</strong>
            <span>No participant selected</span>
          </div>
        )}
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            className="orch-icon-btn"
            title="Open in Text Panel"
            onClick={() => {
              navigate('/text');
              onClose();
            }}
          >
            <MessageSquare size={16} />
          </button>
          <button className="orch-icon-btn" onClick={onClose}>
            <X />
          </button>
        </div>
      </div>

      <div className="orch-chat-body">
        {messages.map((message) => (
          <div className={`orch-chat-msg ${message.role === 'user' ? 'you' : 'them'}`} key={message.id}>
            {message.content || (message.role === 'assistant' && isGenerating ? streamingContent || '...' : '')}
          </div>
        ))}
        {error && <div className="orch-chat-error">{error}</div>}
        <div ref={messagesEndRef} />
      </div>

        <div className="orch-chat-input">
        {/* <div style={{ fontSize: 10, color: 'var(--text-3)', marginBottom: 6, padding: '0 2px' }}>
          Agent skills run via the model&apos;s tool API (Ollama). Use a tool-capable model for real Reddit/API results.
        </div> */}
        <textarea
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
        <button className="orch-btn primary" disabled={!draft.trim() || !participant || isGenerating} onClick={send}>
          {isGenerating ? 'Sending' : 'Send'}
        </button>
      </div>
    </div>
  );
}
