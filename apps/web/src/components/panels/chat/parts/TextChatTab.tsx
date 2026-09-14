import { useCallback, useEffect, useRef, type ChangeEvent } from 'react';
import type { Agent, ChatMessage as ChatMessageType } from '@lofiaistudio/shared';
import { ChatMessage } from '../../../chat/ChatMessage.js';
import { ChatInput } from '../../../chat/ChatInput.js';
import { MessageSquare, FileText } from 'lucide-react';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { openChatStream } from '@/lib/services/chatService';
import { buildContextString } from '../../../chat/chatHelpers.js';

/**
 * Chat tab orchestrator. Owns the composer + message actions and the
 * auto-scroll; all state comes from the stores. Zero props.
 */
export function TextChatTab() {
  const sessions = useChatStore((s) => s.sessions);
  const currentSessionId = useChatStore((s) => s.currentSessionId);
  const messages = currentSessionId ? sessions[currentSessionId] || [] : [];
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
  const updateLastMessage = useChatStore((s) => s.updateLastMessage);
  const editMessage = useChatStore((s) => s.editMessage);
  const removeLastMessage = useChatStore((s) => s.removeLastMessage);
  const addReaction = useChatStore((s) => s.addReaction);
  const removeReaction = useChatStore((s) => s.removeReaction);
  const sttModel = useChatStore((s) => s.sttModel);
  const ttsModel = useChatStore((s) => s.ttsModel);
  const selectedTextModel = useModelStore((s) => s.selectedModel.text);
  const agents = useOrchestrationStore((s) => s.agents);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sessions, streamingContent]);  const handleSubmit = useCallback(async () => {
    if (!input.trim() || isGenerating || !selectedTextModel || !currentSessionId) return;

    const contextStr = buildContextString(contextDocs);
    // Memory summaries are injected server-side; no client preamble is prepended.
    const fullPrompt = contextStr + input;

    const mentionedAgent = agents.find((a) => input.includes(`@${a.name}`));

    const userMessage: ChatMessageType = {
      id: crypto.randomUUID(),
      role: 'user',
      content: input.trim(),
      timestamp: new Date(),
      replyToId: replyToId || undefined,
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
      agentId: mentionedAgent?.id,
      agentName: mentionedAgent?.name,
      agentAvatarUrl: mentionedAgent?.avatarImageUrl,
      agentColor: mentionedAgent ? `linear-gradient(135deg, ${mentionedAgent.colorA}, ${mentionedAgent.colorB})` : undefined,
    };
    addMessage(currentSessionId, assistantMessage);

    // Apply memory window if enabled
    let chatMessages = [...messages, { ...userMessage, content: fullPrompt }];
    if (memory.enabled && memory.mode === 'window' && memory.windowSize > 0) {
      chatMessages = chatMessages.slice(-memory.windowSize);
    }

    openChatStream(
      {
        modelId: selectedTextModel,
        agentId: mentionedAgent?.id,
        messages: chatMessages.map((m) => ({ role: m.role, content: m.content })),
        params: {
          ...parameters,
          ...(memory.enabled ? { memory: { enabled: true, mode: memory.mode, windowSize: memory.windowSize, summaryFrequency: memory.summaryFrequency } } : {}),
        },
        systemPrompt: systemPrompt || (memory.enabled ? `[Memory: ${memory.mode} mode, window: ${memory.windowSize}]` : undefined),
        requestId: assistantMessage.id,
      },
      {
        onToken: (token) => appendStreamingContent(token),
        onComplete: (content) => {
          updateLastMessage(currentSessionId, content);
          setIsGenerating(false);
          clearStreamingContent();
        },
        onError: () => {
          pushToast('Chat request failed');
          removeLastMessage(currentSessionId);
          setIsGenerating(false);
          clearStreamingContent();
        },
        onClose: () => {
          setIsGenerating(false);
          clearStreamingContent();
        },
      }
    );
  }, [input, isGenerating, selectedTextModel, currentSessionId, contextDocs, agents, replyToId, messages, memory, parameters, systemPrompt, addMessage, setInput, setReplyToId, appendStreamingContent, updateLastMessage, removeLastMessage, pushToast, setIsGenerating, clearStreamingContent]);
  const handleReply = useCallback((messageId: string) => {
    setReplyToId(messageId);
  }, [setReplyToId]);

  const handleEdit = useCallback((messageId: string, newContent: string) => {
    if (currentSessionId) {
      editMessage(currentSessionId, messageId, newContent);
      setInput(newContent);
    }
  }, [currentSessionId, editMessage, setInput]);

  const handleReact = useCallback((messageId: string, emoji: string) => {
    if (currentSessionId) {
      const message = messages.find((m) => m.id === messageId);
      const hasReacted = message?.reactions?.[emoji]?.includes('self');
      if (hasReacted) {
        removeReaction(currentSessionId, messageId, emoji);
      } else {
        addReaction(currentSessionId, messageId, emoji);
      }
    }
  }, [currentSessionId, messages, addReaction, removeReaction]);

  const handleDelete = useCallback((messageId: string) => {
    if (!currentSessionId) return;
    const updatedMessages = messages.filter((m) => m.id !== messageId);
    const { sessions: current } = useChatStore.getState();
    useChatStore.setState({
      sessions: { ...current, [currentSessionId]: updatedMessages },
    });
  }, [currentSessionId, messages]);

  const handleVoiceTranscription = useCallback((text: string) => {
    const current = useChatStore.getState().input;
setInput(current ? current + ' ' + text : text);
  }, [setInput]);

  // The mention UI inserts @AgentName into the input; the mention is
  // resolved again at submit time.
  const handleAgentMention = useCallback((_agent: Agent) => {
    // no-op — kept for ChatInput's mention affordance
  }, []);

  const handleFileUpload = useCallback(async (e: ChangeEvent<HTMLInputElement>) => {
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
  }, [addContextDoc]);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Messages */}
      <div className="orch-card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <div className="orch-card-header">
          <div className="orch-card-title">
            <MessageSquare size={14} />
            {currentSessionId ? `Session ${currentSessionId.slice(0, 8)}` : 'New Chat'}
          </div>
          {currentSessionId && (
            <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
              {messages.length} message{messages.length !== 1 ? 's' : ''}
              {memory.enabled && <span style={{ marginLeft: 6, color: 'var(--accent)' }}>· Memory: {memory.mode}</span>}
            </span>
          )}
        </div>
        <div className="orch-chat-messages" style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {messages.length === 0 && (
            <div style={{ textAlign: 'center', color: 'var(--text-2)', padding: 32 }}>
              <p style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Start a conversation</p>
              <p style={{ fontSize: 13 }}>
                Send a message to begin chatting with {selectedTextModel || 'a model'}
              </p>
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
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '6px 12px', background: 'var(--bg-3)', borderRadius: 8,
              fontSize: 12, color: 'var(--text-2)',
            }}>
              <span>Replying to message...</span>
              <button
                className="orch-icon-btn"
                style={{ width: 18, height: 18, marginLeft: 'auto' }}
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
        <div className="orch-card" style={{ padding: '8px 12px' }}>
          <div className="orch-context-chips">
            {contextDocs.map((doc) => (
              <div key={doc.id} className="orch-context-chip">
                <FileText size={12} />
                <span style={{ maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{doc.name}</span>
                <button className="orch-icon-btn" style={{ width: 16, height: 16 }} onClick={() => removeContextDoc(doc.id)}>
                  <span style={{ fontSize: 10 }}>✕</span>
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
