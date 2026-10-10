import { useCallback, useEffect, useMemo, useRef, type ChangeEvent } from 'react';
import { useCollection } from '@/lib/queries/collections';
import { useModels } from '@/lib/queries/models';
import type { Agent, ChatMessage as ChatMessageType } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { ChatMessage } from '../../../chat/ChatMessage';
import { ChatInput } from '../../../chat/ChatInput';
import { MessageSquare, FileText } from 'lucide-react';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { openChatStream } from '@/lib/services/chatService';
import { buildContextString } from '../../../chat/chatHelpers';

/**
 * Chat tab orchestrator. Owns the composer + message actions and the
 * auto-scroll; all state comes from the stores. Zero props.
 */
export function TextChatTab() {
  const sessions = useChatStore((s) => s.sessions);
  const currentSessionId = useChatStore((s) => s.currentSessionId);
  const messages = useMemo(
    () => (currentSessionId ? sessions[currentSessionId] || [] : []),
    [sessions, currentSessionId],
  );
  const input = useChatStore((s) => s.input);
  const setInput = useChatStore((s) => s.setInput);
  const replyToId = useChatStore((s) => s.replyToId);
  const setReplyToId = useChatStore((s) => s.setReplyToId);
  const contextDocs = useChatStore((s) => s.contextDocs);
  const addContextDoc = useChatStore((s) => s.addContextDoc);
  const removeContextDoc = useChatStore((s) => s.removeContextDoc);
  const isGenerating = useChatStore((s) => s.isGenerating);
  const setIsGenerating = useChatStore((s) => s.setIsGenerating);
  const streamingContent = useChatStore((s) => s.streamingContent);
  const appendStreamingContent = useChatStore((s) => s.appendStreamingContent);
  const clearStreamingContent = useChatStore((s) => s.clearStreamingContent);
  const memory = useChatStore((s) => s.memory);
  const parameters = useChatStore((s) => s.parameters);
  const systemPrompt = useChatStore((s) => s.systemPrompt);
  const addMessage = useChatStore((s) => s.addMessage);
  const updateMessage = useChatStore((s) => s.updateMessage);
  const editMessage = useChatStore((s) => s.editMessage);
  const removeMessage = useChatStore((s) => s.removeMessage);
  const createSession = useChatStore((s) => s.createSession);
  const addReaction = useChatStore((s) => s.addReaction);
  const removeReaction = useChatStore((s) => s.removeReaction);
  const sttModel = useChatStore((s) => s.sttModel);
  const ttsModel = useChatStore((s) => s.ttsModel);
  const selectedTextModel = useModelStore((s) => s.selectedModel.text);
  const selectedProvider = useModelStore((s) => s.selectedProvider.text);
  const { data: textModels = [] } = useModels('text');
  const { data: agents = [] } = useCollection('agents');
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  /**
   * First chat on a local runtime pays a model-load cost (seconds to minutes).
   * `model_status` events already patch `models.text[].status` in the store,
   * so a loading state here is enough to keep the wait from looking like a
   * dead stream.
   */
  const loadingModel = isGenerating
    ? textModels.find((m) => m.id === selectedTextModel && m.status === 'loading')
    : undefined;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sessions, streamingContent]);

  // Dispose any in-flight chat stream when the tab unmounts so late tokens
  // don't hit dead state and sockets don't leak.
  const streamDisposeRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      streamDisposeRef.current?.();
      streamDisposeRef.current = null;
    },
    [],
  );

  const stopGeneration = useCallback(() => {
    streamDisposeRef.current?.();
    streamDisposeRef.current = null;
    setIsGenerating(false);
    clearStreamingContent();
  }, [setIsGenerating, clearStreamingContent]);

  const handleSubmit = useCallback(() => {
    // While a stream is active the send button acts as the stop button.
    if (isGenerating) {
      stopGeneration();
      return;
    }
    if (!input.trim() || !selectedTextModel || !currentSessionId) return;

    const contextStr = buildContextString(contextDocs);
    // Memory summaries are injected server-side; no client preamble is prepended.
    const fullPrompt = contextStr + input;

    const mentionedAgent = agents.find((a) => input.includes(`@${a.name}`));

    const userMessage: ChatMessageType = {
      id: crypto.randomUUID(),
      role: 'user',
      content: input.trim(),
      timestamp: new Date(),
      ...defined('replyToId', replyToId || undefined),
    };

    addMessage(currentSessionId, userMessage);
    setInput('');
    setReplyToId(null);
    setIsGenerating(true);
    clearStreamingContent();

    const assistantMessage: ChatMessageType = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: '',
      timestamp: new Date(),
      ...defined('agentId', mentionedAgent?.id),
      ...defined('agentName', mentionedAgent?.name),
      ...defined('agentAvatarUrl', mentionedAgent?.avatarImageUrl),
      ...defined(
        'agentColor',
        mentionedAgent ? `linear-gradient(135deg, ${mentionedAgent.colorA}, ${mentionedAgent.colorB})` : undefined,
      ),
    };
    // The assistant reply is added as an *unpersisted* placeholder: the
    // finished content is saved once the stream completes (updateMessage).
    addMessage(currentSessionId, assistantMessage, { persist: false });

    // Apply memory window if enabled
    let chatMessages = [...messages, { ...userMessage, content: fullPrompt }];
    if (memory.enabled && memory.mode === 'window' && memory.windowSize > 0) {
      chatMessages = chatMessages.slice(-memory.windowSize);
    }

    streamDisposeRef.current = openChatStream(
      {
        modelId: selectedTextModel,
        // Route to the provider the user picked in the Parameters panel, so a
        // model id shared by two runtimes can't land on the wrong one.
        ...defined('provider', selectedProvider ?? undefined),
        ...defined('agentId', mentionedAgent?.id),
        messages: chatMessages.map((m) => ({ role: m.role, content: m.content })),
        params: { ...parameters },
        ...defined('systemPrompt', systemPrompt || undefined),
        requestId: assistantMessage.id,
      },
      {
        onToken: (token) => appendStreamingContent(token),
        onComplete: (content) => {
          void updateMessage(currentSessionId, assistantMessage.id, content);
          setIsGenerating(false);
          clearStreamingContent();
          streamDisposeRef.current = null;
        },
        onError: (error) => {
          // Server errors carry the real reason (e.g. "Failed to load 'x' on
          // llama.cpp: …") — surface it instead of a generic toast.
          pushToast(error || 'Chat request failed');
          removeMessage(currentSessionId, assistantMessage.id);
          setIsGenerating(false);
          clearStreamingContent();
          streamDisposeRef.current = null;
        },
        onClose: () => {
          setIsGenerating(false);
          clearStreamingContent();
        },
      },
    );
  }, [
    input,
    isGenerating,
    selectedTextModel,
    selectedProvider,
    currentSessionId,
    contextDocs,
    agents,
    replyToId,
    messages,
    memory,
    parameters,
    systemPrompt,
    addMessage,
    setInput,
    setReplyToId,
    appendStreamingContent,
    updateMessage,
    removeMessage,
    pushToast,
    setIsGenerating,
    clearStreamingContent,
    stopGeneration,
  ]);
  const handleReply = useCallback(
    (messageId: string) => {
      setReplyToId(messageId);
    },
    [setReplyToId],
  );

  const handleEdit = useCallback(
    (messageId: string, newContent: string) => {
      // Editing rewrites the message in place (persisted by the store);
      // the composer is left untouched.
      if (currentSessionId) {
        editMessage(currentSessionId, messageId, newContent);
      }
    },
    [currentSessionId, editMessage],
  );

  const handleReact = useCallback(
    (messageId: string, emoji: string) => {
      if (currentSessionId) {
        const message = messages.find((m) => m.id === messageId);
        const hasReacted = message?.reactions?.[emoji]?.includes('self');
        if (hasReacted) {
          removeReaction(currentSessionId, messageId, emoji);
        } else {
          addReaction(currentSessionId, messageId, emoji);
        }
      }
    },
    [currentSessionId, messages, addReaction, removeReaction],
  );

  const handleDelete = useCallback(
    (messageId: string) => {
      // Persisted by the store (best-effort server delete).
      if (!currentSessionId) return;
      removeMessage(currentSessionId, messageId);
    },
    [currentSessionId, removeMessage],
  );

  // `/clear` starts a fresh session (the previous one and its messages stay
  // on the server, exactly like the "New Chat" header action).
  const handleClearConversation = useCallback(() => {
    void createSession();
    setInput('');
  }, [createSession, setInput]);

  // Voice transcripts are appended to the composer inside ChatInput (the
  // component that owns the input value); appending here as well used to
  // duplicate every transcription. This callback is kept only so the
  // VoiceInput affordance stays enabled.
  const handleVoiceTranscription = useCallback(() => {}, []);

  // The mention UI inserts @AgentName into the input; the mention is
  // resolved again at submit time.
  const handleAgentMention = useCallback((_agent: Agent) => {
    // no-op — kept for ChatInput's mention affordance
  }, []);

  const handleFileUpload = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files) return;

      for (const file of Array.from(files)) {
        const extension = file.name.split('.').pop()?.toLowerCase();
        if (extension === 'txt' || extension === 'md') {
          const content = await file.text();
          addContextDoc({ id: crypto.randomUUID(), name: file.name, content, type: extension as 'txt' | 'md' });
        } else if (extension === 'pdf') {
          addContextDoc({
            id: crypto.randomUUID(),
            name: file.name,
            content: `[PDF file: ${file.name} - Content extraction requires server-side processing]`,
            type: 'pdf',
          });
        }
      }

      if (e.target) e.target.value = '';
    },
    [addContextDoc],
  );
  return (
    <div className="flex flex-col gap-3.5">
      {/* Messages */}
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors flex flex-1 flex-col">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
            <MessageSquare size={14} />
            {currentSessionId ? `Session ${currentSessionId.slice(0, 8)}` : 'New Chat'}
          </div>
          {currentSessionId && (
            <span className="text-xs text-[var(--text-2)]">
              {messages.length} message{messages.length !== 1 ? 's' : ''}
              {memory.enabled && <span className="ml-1.5 text-[var(--accent)]">· Memory: {memory.mode}</span>}
            </span>
          )}
        </div>
        {/* Model load progress: first generation on a local runtime waits for
            the weights; show it explicitly so the stream doesn't look dead. */}
        {loadingModel && (
          <div className="border-b border-[var(--border-c)] bg-[var(--bg-2)] px-4 py-1.5 text-xs text-[var(--text-2)]">
            Loading {loadingModel.name}… first load can take a minute or more.
          </div>
        )}
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
          {messages.length === 0 && (
            <div className="p-8 text-center text-[var(--text-2)]">
              <p className="mb-1 text-[15px] font-semibold">Start a conversation</p>
              <p className="text-[13px]">Send a message to begin chatting with {selectedTextModel || 'a model'}</p>
            </div>
          )}

          {messages.map((message: ChatMessageType, idx: number) => (
            <ChatMessage
              key={message.id}
              message={message}
              isGenerating={isGenerating}
              streamingContent={streamingContent}
              isLast={idx === messages.length - 1}
              onReply={handleReply}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onReact={handleReact}
              ttsModelId={ttsModel}
            />
          ))}

          {replyToId && (
            <div className="flex items-center gap-2 rounded-lg bg-[var(--bg-3)] px-3 py-1.5 text-xs text-[var(--text-2)]">
              <span>Replying to message...</span>
              <button
                className="relative flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] ml-auto"
                onClick={() => setReplyToId(null)}
              >
                ✕
              </button>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Context Documents Display */}
      {contextDocs.length > 0 && (
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors px-3 py-2">
          <div className="flex flex-wrap gap-1.5">
            {contextDocs.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-[3px] text-xs transition-colors"
              >
                <FileText size={12} />
                <span className="max-w-[100px] truncate">{doc.name}</span>
                <button
                  className="relative flex h-4 w-4 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
                  onClick={() => removeContextDoc(doc.id)}
                >
                  <span className="text-[10px]">✕</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Chat Input */}
      <ChatInput
        value={input}
        onChange={setInput}
        onSubmit={handleSubmit}
        onClearConversation={handleClearConversation}
        onFileUpload={(files: FileList) => {
          const event = { target: { files } } as unknown as ChangeEvent<HTMLInputElement>;
          handleFileUpload(event);
        }}
        onVoiceTranscription={handleVoiceTranscription}
        isGenerating={isGenerating}
        placeholder="Type a message... (@ to mention an agent)"
        agents={agents}
        onAgentMention={handleAgentMention}
        sttModelId={sttModel}
      />
    </div>
  );
}
